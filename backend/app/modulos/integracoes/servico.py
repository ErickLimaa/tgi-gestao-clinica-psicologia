"""Regras da integração com o Google Calendar.

- Tudo é do próprio psicólogo: conectar, ver o estado, sincronizar e
  desconectar. Nem a secretária, nem o administrador, nem outro psicólogo com
  acesso administrativo mexem na conta Google de alguém.
- A sincronização é só de ida, do sistema para o Google, numa agenda dedicada
  criada pelo sistema (D-E10-2). O evento não leva dado do paciente.
- Regra 5: nenhuma chamada ao Google com transação aberta. Toda leitura no
  banco termina com efetivar() antes da chamada, e cada gravação depois dela é
  uma transação curta e separada.
- Se o Google falha, o agendamento continua valendo: a sincronização fica
  pendente e pode ser reenviada.

Este serviço usa o RepositorioAgendamento e o RepositorioUsuario, nunca os
serviços desses módulos. Quem junta a agenda e a sincronização é o router da
agenda, com um commit entre as duas (D-E10-6).
"""

from __future__ import annotations

from dataclasses import dataclass
from urllib.parse import urlencode

from app import config as modulo_config
from app.base.repositorio import Linha
from app.base.servico import ServicoBase, UsuarioLogado
from app.erros import (
    AcessoNegado,
    Conflito,
    ErroNegocio,
    NaoAutenticado,
    RegraViolada,
    ServicoIndisponivel,
)
from app.modulos.agenda.repositorio import RepositorioAgendamento
from app.modulos.integracoes.google import (
    ClienteGoogle,
    FalhaGoogle,
    NaoExisteNoGoogle,
    TokenRevogado,
)
from app.modulos.integracoes.repositorio import RepositorioIntegracaoGoogle
from app.modulos.usuarios.repositorio import RepositorioUsuario
from app.seguranca.cripto import ErroCriptografia, cifrar, decifrar
from app.seguranca.token import MENSAGEM_STATE_INVALIDO, criar_state, ler_state

ENTIDADE = "integracao_google"

STATUS_EM_ABERTO = ("agendado", "confirmado")

MENSAGEM_NAO_CONFIGURADO = "A integração com o Google não está configurada neste servidor."
MENSAGEM_SEM_CHAVE = (
    "A chave de criptografia do servidor não está configurada. "
    "Não é possível guardar o acesso ao Google com segurança."
)
MOTIVO_SEM_INTEGRACAO = "O psicólogo não conectou o Google."
MOTIVO_MUDOU_DURANTE_O_ENVIO = (
    "O agendamento mudou durante o envio ao Google. Use a sincronização para reenviar."
)


def _situacao(situacao: str, motivo: str | None = None) -> dict:
    """Valor do campo google das respostas da agenda (D-E10-7)."""
    return {"situacao": situacao, "motivo": motivo}


# Retorno do callback para a tela (F6). Os motivos são códigos fixos, que a
# tela traduz: nenhum texto vindo do Google ou do erro vai para o endereço.
CAMINHO_DE_RETORNO = "/configuracoes"

_MOTIVOS_POR_ERRO = (
    (NaoAutenticado, "invalido"),  # state ausente, adulterado, vencido ou usuário inativo
    (AcessoNegado, "sem_permissao"),  # state de quem não é psicólogo
    (RegraViolada, "recusado"),  # sem code: a pessoa recusou no Google
    (ServicoIndisponivel, "indisponivel"),  # o Google falhou
    (Conflito, "conflito"),  # outra conexão ao mesmo tempo
)


def _motivo_do_retorno(erro: ErroNegocio) -> str:
    for tipo, motivo in _MOTIVOS_POR_ERRO:
        if isinstance(erro, tipo):
            return motivo
    return "indisponivel"


def endereco_de_retorno(resultado: dict) -> str:
    """Endereço da tela de configurações, com o resultado no fragmento.

    O fragmento (#) não é enviado pelo navegador ao servidor do frontend, então
    não vai para os logs de acesso. Leva só o resultado, os números do envio
    ou o código do motivo.
    """
    if resultado["resultado"] == "conectado":
        campos = {
            "google": "conectado",
            "enviados": resultado["enviados"],
            "falhas": resultado["falhas"],
        }
    else:
        campos = {"google": "erro", "motivo": resultado["motivo"]}
    return f"{modulo_config.config.frontend_url}{CAMINHO_DE_RETORNO}#{urlencode(campos)}"


@dataclass
class _Conta:
    """A integração de um psicólogo e o access token, obtido uma vez por requisição."""

    integracao: Linha
    access_token: str | None = None
    falha: FalhaGoogle | None = None


class ServicoIntegracaoGoogle(ServicoBase):
    def __init__(
        self, conexao, usuario_logado=None, ip=None, origem="interface", *,
        google: ClienteGoogle | None = None,
    ) -> None:
        super().__init__(conexao, usuario_logado, ip, origem)
        self.google = google
        self.integracoes = RepositorioIntegracaoGoogle(conexao)
        self.agendamentos = RepositorioAgendamento(conexao)
        self.usuarios = RepositorioUsuario(conexao)

    # ------------------------------------------------------------------
    # Rotas da integração
    # ------------------------------------------------------------------

    def estado(self) -> dict:
        usuario = self._exigir_psicologo()
        self._exigir_configurado()
        integracao = self.integracoes.buscar_por_usuario(usuario.id)
        conectada = bool(integracao and integracao["ativa"])
        pendentes = len(self.agendamentos.pendentes_do_psicologo(usuario.id)) if conectada else 0
        return {
            "conectada": conectada,
            "conectada_em": integracao["conectada_em"] if conectada else None,
            "pendentes": pendentes,
        }

    def url_de_autorizacao(self) -> dict:
        usuario = self._exigir_psicologo()
        self._exigir_configurado()
        return {"url": self.google.url_de_autorizacao(criar_state(usuario.id))}

    def concluir_conexao(self, codigo: str | None, state: str | None) -> dict:
        """Callback do Google. A identidade vem do state, não do token de login."""
        self._exigir_configurado()
        usuario = self._usuario_do_state(state)
        if not codigo:
            raise RegraViolada(
                "O Google não enviou a autorização. Comece a conexão com o Google de novo."
            )
        atual = self.integracoes.buscar_por_usuario(usuario.id)
        self.efetivar()  # nenhuma transação aberta durante as chamadas ao Google

        # 1 a 3: token, e agenda reaproveitada ou criada
        try:
            refresh_token, access_token = self.google.trocar_codigo(codigo)
            agenda_nova = True
            calendar_id = None
            if atual is not None and self.google.agenda_existe(
                access_token, atual["google_calendar_id"]
            ):
                calendar_id, agenda_nova = atual["google_calendar_id"], False
            if calendar_id is None:
                calendar_id = self.google.criar_agenda(access_token)
        except FalhaGoogle as erro:
            raise ServicoIndisponivel(erro.mensagem) from erro

        # 4: transação curta com a integração e a auditoria
        token_cifrado = self._cifrar(refresh_token)
        if atual is None:
            integracao = self.integracoes.inserir(usuario.id, calendar_id, token_cifrado)
            self.registrar_auditoria("criar", ENTIDADE, str(integracao["id"]))
        else:
            integracao = self.integracoes.reconectar(
                str(atual["id"]), atual["atualizado_em"], calendar_id, token_cifrado
            )
            if integracao is None:
                raise Conflito(
                    "A integração com o Google foi alterada ao mesmo tempo por outra "
                    "requisição. Comece a conexão de novo."
                )
            if agenda_nova:
                # A agenda antiga foi apagada no Google: os eventos sumiram com ela
                self.agendamentos.limpar_sincronizacao_do_psicologo(usuario.id)
            self.registrar_auditoria("editar", ENTIDADE, str(integracao["id"]))
        futuros = self.agendamentos.futuros_em_aberto_do_psicologo(usuario.id)
        self.efetivar()

        # 5: envia os agendamentos futuros em aberto (D-E10-4)
        conta = _Conta(integracao, access_token=access_token)
        enviados, falhas = self._enviar_lote(futuros, conta)
        return {"conectada": True, "enviados": enviados, "falhas": falhas}

    def retorno_da_conexao(self, codigo: str | None, state: str | None) -> dict:
        """Conclui a conexão e devolve o resultado para o endereço de retorno (F6).

        Quem chega ao callback é o navegador, que volta para a tela de
        configurações. Por isso nenhum erro vira resposta JSON: cada um vira um
        código fixo, que a tela traduz. O texto do erro, o code, o state e o
        error do Google nunca saem daqui.

        Como o erro é capturado, a dependência da conexão faria commit no fim
        da requisição. O rollback desfaz o que estiver pela metade.
        """
        try:
            self._exigir_configurado()
        except ServicoIndisponivel:
            return {"resultado": "erro", "motivo": "nao_configurado"}

        try:
            concluida = self.concluir_conexao(codigo, state)
        except ErroNegocio as erro:
            self.conexao.rollback()
            return {"resultado": "erro", "motivo": _motivo_do_retorno(erro)}

        return {
            "resultado": "conectado",
            "enviados": concluida["enviados"],
            "falhas": concluida["falhas"],
        }

    def sincronizar_pendentes(self) -> dict:
        usuario = self._exigir_psicologo()
        self._exigir_configurado()
        integracao = self.integracoes.buscar_por_usuario(usuario.id)
        if integracao is None or not integracao["ativa"]:
            raise Conflito("Conecte o Google antes de sincronizar.")
        pendentes = self.agendamentos.pendentes_do_psicologo(usuario.id)
        self.efetivar()

        conta = _Conta(integracao)
        try:
            self._access_token(conta)
        except FalhaGoogle as erro:
            raise ServicoIndisponivel(erro.mensagem) from erro
        enviados, falhas = self._enviar_lote(pendentes, conta)
        return {"enviados": enviados, "falhas": falhas}

    def desconectar(self) -> dict:
        """Revoga no Google e desativa. Os eventos já criados ficam na agenda do psicólogo."""
        usuario = self._exigir_psicologo()
        self._exigir_configurado()
        atual = self.integracoes.buscar_por_usuario(usuario.id)
        if atual is None or not atual["ativa"]:
            raise Conflito("O Google não está conectado.")
        self.efetivar()

        revogado, motivo = True, None
        try:
            self.google.revogar(self._decifrar(atual))
        except (FalhaGoogle, ErroCriptografia) as erro:
            # A integração é desativada mesmo assim
            revogado = False
            motivo = getattr(erro, "mensagem", None) or str(erro)

        if self.integracoes.desativar(str(atual["id"]), atual["atualizado_em"]) is None:
            raise Conflito(
                "A integração com o Google foi alterada ao mesmo tempo por outra requisição. "
                "Tente de novo."
            )
        self.registrar_auditoria("editar", ENTIDADE, str(atual["id"]))
        return {"conectada": False, "revogado_no_google": revogado, "motivo": motivo}

    # ------------------------------------------------------------------
    # Chamado pelo router da agenda, depois do commit
    # ------------------------------------------------------------------

    def sincronizar_agendamentos(
        self, agendamento_ids: list[str], *, psicologo_anterior_id: str | None = None
    ) -> dict[str, dict]:
        """Envia ao Google cada agendamento, já efetivado no banco.

        Devolve o campo google de cada um. Nunca levanta erro por causa do
        Google: o agendamento vale mesmo que o envio falhe. Com
        psicologo_anterior_id, houve troca de psicólogo, e o evento sai da
        agenda do anterior antes de entrar na do novo.
        """
        if not modulo_config.config.google_configurado or self.google is None:
            return {i: _situacao("sem_integracao", MENSAGEM_NAO_CONFIGURADO)
                    for i in agendamento_ids}

        agendamentos = [self.agendamentos.buscar_por_id(i) for i in agendamento_ids]
        contas: dict[str, _Conta | None] = {}
        for psicologo_id in {str(a["psicologo_id"]) for a in agendamentos} | (
            {psicologo_anterior_id} if psicologo_anterior_id else set()
        ):
            contas[psicologo_id] = self._conta_ativa(psicologo_id)
        self.efetivar()  # nenhuma transação aberta durante as chamadas ao Google

        anterior = contas.get(psicologo_anterior_id) if psicologo_anterior_id else None
        return {
            str(a["id"]): self._enviar(
                a, contas[str(a["psicologo_id"])],
                trocou_de_psicologo=psicologo_anterior_id is not None, conta_anterior=anterior,
            )
            for a in agendamentos
        }

    # ------------------------------------------------------------------
    # Envio
    # ------------------------------------------------------------------

    def _enviar_lote(self, agendamentos: list[Linha], conta: _Conta) -> tuple[int, int]:
        enviados = falhas = 0
        for agendamento in agendamentos:
            if self._enviar(agendamento, conta)["situacao"] == "sincronizado":
                enviados += 1
            else:
                falhas += 1
        return enviados, falhas

    def _enviar(
        self, agendamento: Linha, conta: _Conta | None, *, trocou_de_psicologo: bool = False,
        conta_anterior: _Conta | None = None,
    ) -> dict:
        """Leva um agendamento ao Google e grava o resultado numa transação curta."""
        event_id = agendamento["google_event_id"]
        try:
            if trocou_de_psicologo and event_id:
                # O evento está na agenda do psicólogo anterior
                if conta_anterior is not None:
                    self.google.excluir_evento(
                        self._access_token(conta_anterior),
                        conta_anterior.integracao["google_calendar_id"], event_id,
                    )
                event_id = None

            if conta is None:
                if trocou_de_psicologo and agendamento["google_event_id"]:
                    self._marcar(agendamento, None)
                return _situacao("sem_integracao", MOTIVO_SEM_INTEGRACAO)

            access_token = self._access_token(conta)
            calendar_id = conta.integracao["google_calendar_id"]
            status = agendamento["status"]
            if status == "cancelado":
                if event_id is None and not agendamento["google_event_id"]:
                    return _situacao("sincronizado")
                if event_id:
                    self.google.excluir_evento(access_token, calendar_id, event_id)
                novo_event_id = None
            elif status in STATUS_EM_ABERTO:
                novo_event_id = self._criar_ou_alterar(
                    access_token, calendar_id, event_id, agendamento
                )
            else:
                # Realizado e falta não mudam nada no Google
                return _situacao("sincronizado")
        except FalhaGoogle as erro:
            return _situacao("falhou", erro.mensagem)

        return self._marcar(agendamento, novo_event_id)

    def _criar_ou_alterar(
        self, access_token: str, calendar_id: str, event_id: str | None, agendamento: Linha
    ) -> str:
        argumentos = (agendamento["inicio"], agendamento["fim"], agendamento["modalidade"])
        if event_id:
            try:
                self.google.alterar_evento(access_token, calendar_id, event_id, *argumentos)
                return event_id
            except NaoExisteNoGoogle:
                pass  # apagado no Google: cria de novo
        return self.google.criar_evento(access_token, calendar_id, *argumentos)

    def _marcar(self, agendamento: Linha, event_id: str | None) -> dict:
        """Transação curta e separada, depois do envio (D-E10-9)."""
        marcado = self.agendamentos.marcar_sincronizado(
            str(agendamento["id"]), agendamento["atualizado_em"], event_id
        )
        self.efetivar()
        if marcado is None:
            return _situacao("falhou", MOTIVO_MUDOU_DURANTE_O_ENVIO)
        return _situacao("sincronizado")

    # ------------------------------------------------------------------
    # Acesso ao Google
    # ------------------------------------------------------------------

    def _conta_ativa(self, psicologo_id: str) -> _Conta | None:
        integracao = self.integracoes.buscar_por_usuario(psicologo_id)
        if integracao is None or not integracao["ativa"]:
            return None
        return _Conta(integracao)

    def _access_token(self, conta: _Conta) -> str:
        """Um access token novo por requisição, a partir do refresh token."""
        if conta.access_token:
            return conta.access_token
        if conta.falha:
            raise conta.falha
        try:
            conta.access_token = self.google.renovar(self._decifrar(conta.integracao))
        except ErroCriptografia as erro:
            conta.falha = FalhaGoogle(MENSAGEM_SEM_CHAVE)
            raise conta.falha from erro
        except TokenRevogado as erro:
            self._desativar_por_revogacao(conta.integracao)
            conta.falha = erro
            raise
        except FalhaGoogle as erro:
            conta.falha = erro
            raise
        return conta.access_token

    def _desativar_por_revogacao(self, integracao: Linha) -> None:
        """O psicólogo revogou o acesso no Google: a integração para, até ele reconectar."""
        if self.integracoes.desativar(str(integracao["id"]), integracao["atualizado_em"]):
            self.registrar_auditoria("editar", ENTIDADE, str(integracao["id"]))
        self.efetivar()

    def _cifrar(self, refresh_token: str) -> bytes:
        try:
            return cifrar(refresh_token.encode("utf-8"))
        except ErroCriptografia as erro:
            raise ServicoIndisponivel(MENSAGEM_SEM_CHAVE) from erro

    @staticmethod
    def _decifrar(integracao: Linha) -> str:
        return decifrar(integracao["refresh_token_cifrado"]).decode("utf-8")

    # ------------------------------------------------------------------
    # Permissões e configuração
    # ------------------------------------------------------------------

    def _exigir_psicologo(self) -> UsuarioLogado:
        usuario = self.exigir_autenticacao()
        if not usuario.e_psicologo:
            raise AcessoNegado(
                "A integração com o Google é do próprio psicólogo: só ele pode usá-la."
            )
        return usuario

    def _exigir_configurado(self) -> None:
        cfg = modulo_config.config
        if not cfg.google_configurado or self.google is None:
            raise ServicoIndisponivel(MENSAGEM_NAO_CONFIGURADO)
        if not cfg.chaves_criptografia:
            raise ServicoIndisponivel(MENSAGEM_SEM_CHAVE)

    def _usuario_do_state(self, state: str | None) -> UsuarioLogado:
        """Quem chega ao callback é o navegador, sem login: a identidade vem do state."""
        usuario_id = ler_state(state)
        usuario = self.usuarios.buscar_por_id(usuario_id)
        if usuario is None or not usuario["ativo"]:
            raise NaoAutenticado(MENSAGEM_STATE_INVALIDO)
        self.usuario = UsuarioLogado(
            id=str(usuario["id"]),
            perfil=usuario["perfil"],
            acesso_administrativo=usuario["acesso_administrativo"],
            crp=usuario["crp"],
        )
        return self._exigir_psicologo()
