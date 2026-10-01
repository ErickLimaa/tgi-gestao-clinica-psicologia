"""Regras do prontuário, da sessão, do adendo e do encerramento.

- Só o psicólogo responsável pelo prontuário acessa o conteúdo clínico, para
  ler ou escrever (D-E7-2). Secretária e administrador recebem 403 em tudo, e
  acesso administrativo não dá acesso clínico (D-E6-7).
- O prontuário nasce na primeira sessão (D-E7-1). Não há rota para abri-lo.
- Todo texto clínico é cifrado aqui, antes de ir ao repositório, e decifrado
  só na resposta ao responsável. Ele nunca vai para log, mensagem de erro ou
  auditoria.
- Ler conteúdo clínico grava "visualizar" na mesma transação (D-E7-3). Se a
  gravação falhar, a leitura falha junto: com a conexão em scope="function"
  (D-E10-5), o commit acontece antes de a resposta ser enviada.
- O encerramento pode ser desfeito por reabertura, e o adendo é aceito com o
  prontuário encerrado (D-E7-4).

Este serviço usa o RepositorioAgendamento e o RepositorioPaciente, nunca os
serviços desses módulos.
"""

from __future__ import annotations

from app import config as modulo_config
from app.base.repositorio import Linha
from app.base.servico import ServicoBase, UsuarioLogado
from app.erros import (
    AcessoNegado,
    Conflito,
    NaoEncontrado,
    RegraViolada,
    ServicoIndisponivel,
)
from app.modulos.agenda.repositorio import RepositorioAgendamento
from app.modulos.clinico.repositorio import (
    RepositorioProntuario,
    RepositorioProntuarioEncerramento,
    RepositorioSessao,
    RepositorioSessaoAdendo,
)
from app.modulos.clinico.schemas import (
    AdendoCriar,
    EncerramentoCriar,
    ProntuarioAlterar,
    SessaoAlterar,
    SessaoCriar,
    SessaoFinalizar,
)
from app.modulos.pacientes.repositorio import RepositorioPaciente
from app.seguranca import cripto
from app.tempo import hoje

ENTIDADE_PRONTUARIO = "prontuario"
ENTIDADE_ENCERRAMENTO = "prontuario_encerramento"
ENTIDADE_SESSAO = "sessao"
ENTIDADE_ADENDO = "sessao_adendo"

MENSAGEM_SEM_CHAVE = (
    "A chave de criptografia do servidor não está configurada. "
    "O conteúdo clínico não pode ser acessado."
)
MENSAGEM_SO_RESPONSAVEL = (
    "Só o psicólogo responsável pelo prontuário tem acesso ao conteúdo clínico."
)
MENSAGEM_PRONTUARIO_SIMULTANEO = (
    "Este prontuário foi alterado enquanto você editava. "
    "Carregue os dados de novo e repita a alteração."
)
MENSAGEM_SESSAO_SIMULTANEA = (
    "Esta sessão foi alterada enquanto você editava. "
    "Carregue os dados de novo e repita a alteração."
)
MENSAGEM_SESSAO_FINALIZADA = (
    "Esta sessão já foi finalizada e não pode ser alterada. Registre a correção como adendo."
)


def _cifrar(texto: str | None) -> bytes | None:
    return None if texto is None else cripto.cifrar(texto.encode("utf-8"))


def _decifrar(cifrado: bytes | None) -> str | None:
    """Falha com ErroCriptografia, que o main.py transforma em 500 genérico."""
    return None if cifrado is None else cripto.decifrar(bytes(cifrado)).decode("utf-8")


class ServicoClinico(ServicoBase):
    def __init__(self, conexao, usuario_logado=None, ip=None, origem="interface") -> None:
        super().__init__(conexao, usuario_logado, ip, origem)
        self.prontuarios = RepositorioProntuario(conexao)
        self.encerramentos = RepositorioProntuarioEncerramento(conexao)
        self.sessoes = RepositorioSessao(conexao)
        self.adendos = RepositorioSessaoAdendo(conexao)
        self.agendamentos = RepositorioAgendamento(conexao)
        self.pacientes = RepositorioPaciente(conexao)

    # ------------------------------------------------------------------
    # Prontuário
    # ------------------------------------------------------------------

    def listar_prontuarios(self) -> list[Linha]:
        """Prontuários do psicólogo logado, sem conteúdo clínico e sem auditoria."""
        usuario = self._exigir_acesso_clinico()
        return self.prontuarios.listar_do_psicologo(usuario.id)

    def ler_prontuario_do_paciente(self, paciente_id: str) -> dict:
        self._exigir_acesso_clinico()
        prontuario = self.prontuarios.buscar_por_paciente(paciente_id)
        if prontuario is None:
            if self.pacientes.buscar_por_id(paciente_id) is None:
                raise NaoEncontrado("Paciente não encontrado.")
            raise NaoEncontrado("Este paciente ainda não tem prontuário.")
        self._exigir_responsavel(prontuario)
        detalhe = self._prontuario_completo(prontuario)
        # D-E7-3: a leitura do conteúdo fica registrada, na mesma transação
        self.registrar_auditoria("visualizar", ENTIDADE_PRONTUARIO, str(prontuario["id"]))
        return detalhe

    def alterar_prontuario(self, prontuario_id: str, dados: ProntuarioAlterar) -> dict:
        self._exigir_acesso_clinico()
        atual = self._buscar_prontuario_ou_404(prontuario_id)
        self._exigir_responsavel(atual)
        if atual["situacao"] == "encerrado":
            raise Conflito("Este prontuário está encerrado. Reabra o prontuário para alterá-lo.")
        if atual["atualizado_em"] != dados.atualizado_em:
            raise Conflito(MENSAGEM_PRONTUARIO_SIMULTANEO)

        enviados = dados.model_fields_set
        novo = {
            campo: _cifrar(getattr(dados, campo)) if campo in enviados else atual[campo]
            for campo in ("demanda_inicial", "objetivos_trabalho")
        }
        alterado = self.prontuarios.atualizar_textos(prontuario_id, dados.atualizado_em, **novo)
        if alterado is None:
            raise Conflito(MENSAGEM_PRONTUARIO_SIMULTANEO)
        self.registrar_auditoria("editar", ENTIDADE_PRONTUARIO, prontuario_id)
        return self._prontuario_completo(alterado)

    def encerrar(self, prontuario_id: str, dados: EncerramentoCriar) -> dict:
        usuario = self._exigir_acesso_clinico()
        # FOR UPDATE: com o prontuário bloqueado, nenhuma sessão nasce e nenhum
        # atendimento é marcado realizado enquanto o encerramento confere a V5.
        atual = self._bloquear_prontuario_ou_404(prontuario_id)
        self._exigir_responsavel(atual)
        if atual["situacao"] == "encerrado":
            raise Conflito("Este prontuário já está encerrado.")

        data = dados.data_encerramento or hoje()
        if data > hoje():
            raise RegraViolada("A data de encerramento não pode estar no futuro.")
        if data < atual["data_abertura"]:
            raise RegraViolada(
                "A data de encerramento não pode ser anterior à abertura do prontuário, "
                f"em {atual['data_abertura']:%d/%m/%Y}."
            )

        # V5: não se encerra com sessão em rascunho
        rascunhos = self.sessoes.contar_rascunhos_do_paciente(str(atual["paciente_id"]))
        if rascunhos:
            quantidade = (
                "1 sessão em rascunho" if rascunhos == 1 else f"{rascunhos} sessões em rascunho"
            )
            raise Conflito(
                f"Este prontuário tem {quantidade}. "
                "Finalize ou exclua os rascunhos antes de encerrar."
            )

        encerramento = self.encerramentos.inserir(
            prontuario_id, data_encerramento=data, motivo=dados.motivo,
            observacoes=_cifrar(dados.observacoes), registrado_por=usuario.id,
        )
        self.registrar_auditoria("criar", ENTIDADE_ENCERRAMENTO, str(encerramento["id"]))
        encerrado = self.prontuarios.mudar_situacao(prontuario_id, "em_acompanhamento", "encerrado")
        if encerrado is None:
            raise Conflito(MENSAGEM_PRONTUARIO_SIMULTANEO)
        self.registrar_auditoria("editar", ENTIDADE_PRONTUARIO, prontuario_id)
        return self._prontuario_completo(encerrado)

    def reabrir(self, prontuario_id: str) -> dict:
        self._exigir_acesso_clinico()
        # FOR UPDATE, pelo mesmo motivo do encerramento
        atual = self._bloquear_prontuario_ou_404(prontuario_id)
        self._exigir_responsavel(atual)
        if atual["situacao"] != "encerrado":
            raise Conflito("Este prontuário não está encerrado.")
        # O histórico de encerramentos não é tocado: a tabela só aceita inclusão
        reaberto = self.prontuarios.mudar_situacao(prontuario_id, "encerrado", "em_acompanhamento")
        if reaberto is None:
            raise Conflito(MENSAGEM_PRONTUARIO_SIMULTANEO)
        self.registrar_auditoria("editar", ENTIDADE_PRONTUARIO, prontuario_id)
        return self._prontuario_completo(reaberto)

    # ------------------------------------------------------------------
    # Sessão
    # ------------------------------------------------------------------

    def criar_sessao(self, dados: SessaoCriar) -> dict:
        usuario = self._exigir_acesso_clinico()
        agendamento = self.agendamentos.buscar_por_id(str(dados.agendamento_id))
        if agendamento is None:
            raise NaoEncontrado("Agendamento não encontrado.")
        if str(agendamento["psicologo_id"]) != usuario.id:
            raise AcessoNegado("Só o psicólogo do atendimento registra a sessão dele.")
        if agendamento["status"] != "realizado":
            raise RegraViolada(
                "Só é possível registrar a sessão de um atendimento marcado como realizado."
            )
        # Paciente inativo não impede: o atendimento já aconteceu.
        paciente_id = str(agendamento["paciente_id"])

        # D-E7-1: a primeira sessão cria o prontuário. O ON CONFLICT faz a
        # segunda de duas primeiras sessões simultâneas reaproveitar o
        # prontuário da outra, em vez de receber erro.
        data_abertura = agendamento["inicio"].astimezone(modulo_config.config.fuso).date()
        criado = self.prontuarios.criar_se_nao_existe(paciente_id, usuario.id, data_abertura)
        if criado is not None:
            self.registrar_auditoria("criar", ENTIDADE_PRONTUARIO, str(criado["id"]))

        # FOR SHARE: conflita com o FOR UPDATE do encerramento. Se ele chegou
        # antes, esta leitura espera e vê o prontuário encerrado; se chegou
        # depois, é ele que espera e então conta este rascunho (V5).
        prontuario = self.prontuarios.buscar_por_paciente_compartilhado(paciente_id)
        if str(prontuario["psicologo_responsavel_id"]) != usuario.id:
            raise RegraViolada(
                "O prontuário deste paciente está sob a responsabilidade de outro "
                "profissional. Não é possível registrar a sessão."
            )
        if prontuario["situacao"] == "encerrado":
            raise RegraViolada(
                "O prontuário deste paciente está encerrado. "
                "Reabra o prontuário para registrar uma nova sessão."
            )
        if self.sessoes.buscar_por_agendamento(str(agendamento["id"])) is not None:
            raise Conflito("Este atendimento já tem sessão registrada.")

        sessao = self.sessoes.inserir(
            str(agendamento["id"]),
            anotacoes_topicos=_cifrar(dados.anotacoes_topicos),
            registro_evolucao=_cifrar(dados.registro_evolucao),
        )
        self.registrar_auditoria("criar", ENTIDADE_SESSAO, str(sessao["id"]))
        return self._sessao_completa(sessao)

    def ler_sessao(self, sessao_id: str) -> dict:
        self._exigir_acesso_clinico()
        sessao = self._buscar_sessao_do_responsavel(sessao_id)
        detalhe = self._sessao_completa(sessao)
        # D-E7-3: a leitura do conteúdo fica registrada, na mesma transação
        self.registrar_auditoria("visualizar", ENTIDADE_SESSAO, sessao_id)
        return detalhe

    def alterar_sessao(self, sessao_id: str, dados: SessaoAlterar) -> dict:
        self._exigir_acesso_clinico()
        atual = self._buscar_sessao_do_responsavel(sessao_id)
        if atual["situacao_registro"] == "finalizado":
            raise Conflito(MENSAGEM_SESSAO_FINALIZADA)
        if atual["atualizado_em"] != dados.atualizado_em:
            raise Conflito(MENSAGEM_SESSAO_SIMULTANEA)

        enviados = dados.model_fields_set
        novo = {
            campo: _cifrar(getattr(dados, campo)) if campo in enviados else atual[campo]
            for campo in ("anotacoes_topicos", "registro_evolucao")
        }
        alterada = self.sessoes.atualizar_textos(sessao_id, dados.atualizado_em, **novo)
        if alterada is None:
            raise Conflito(MENSAGEM_SESSAO_SIMULTANEA)
        self.registrar_auditoria("editar", ENTIDADE_SESSAO, sessao_id)
        return self._sessao_completa(alterada)

    def finalizar_sessao(self, sessao_id: str, dados: SessaoFinalizar) -> dict:
        usuario = self._exigir_acesso_clinico()
        atual = self._buscar_sessao_do_responsavel(sessao_id)
        if atual["situacao_registro"] == "finalizado":
            raise Conflito("Esta sessão já está finalizada.")
        if atual["atualizado_em"] != dados.atualizado_em:
            raise Conflito(MENSAGEM_SESSAO_SIMULTANEA)
        if atual["registro_evolucao"] is None:
            raise RegraViolada("Preencha o registro de evolução antes de finalizar a sessão.")

        finalizada = self.sessoes.finalizar(sessao_id, dados.atualizado_em, usuario.id)
        if finalizada is None:
            raise Conflito(MENSAGEM_SESSAO_SIMULTANEA)
        self.registrar_auditoria("editar", ENTIDADE_SESSAO, sessao_id)
        return self._sessao_completa(finalizada)

    def excluir_sessao(self, sessao_id: str) -> None:
        """Só o rascunho é excluído, de verdade. O prontuário continua existindo."""
        self._exigir_acesso_clinico()
        atual = self._buscar_sessao_do_responsavel(sessao_id)
        if atual["situacao_registro"] == "finalizado":
            raise Conflito("Sessão finalizada não pode ser excluída.")
        if self.sessoes.excluir(sessao_id) == 0:
            raise Conflito(MENSAGEM_SESSAO_SIMULTANEA)
        self.registrar_auditoria("excluir", ENTIDADE_SESSAO, sessao_id)

    # ------------------------------------------------------------------
    # Adendo
    # ------------------------------------------------------------------

    def criar_adendo(self, sessao_id: str, dados: AdendoCriar) -> dict:
        """Aceito mesmo com o prontuário encerrado (D-E7-4): corrige um registro antigo."""
        usuario = self._exigir_acesso_clinico()
        sessao = self._buscar_sessao_do_responsavel(sessao_id)
        if sessao["situacao_registro"] != "finalizado":
            raise Conflito(
                "Esta sessão ainda está em rascunho. Corrija o próprio rascunho, "
                "sem adendo."
            )
        adendo = self.adendos.inserir(sessao_id, _cifrar(dados.texto), usuario.id)
        self.registrar_auditoria("criar", ENTIDADE_ADENDO, str(adendo["id"]))
        return {**adendo, "texto": dados.texto}

    # ------------------------------------------------------------------
    # Acesso
    # ------------------------------------------------------------------

    def _exigir_acesso_clinico(self) -> UsuarioLogado:
        """Perfil psicólogo e chave de criptografia configurada.

        Ser o responsável por um prontuário específico é conferido depois, em
        _exigir_responsavel, quando o prontuário já foi lido.
        """
        usuario = self.exigir_autenticacao()
        if not usuario.e_psicologo:
            raise AcessoNegado(MENSAGEM_SO_RESPONSAVEL)
        if not modulo_config.config.chaves_criptografia:
            raise ServicoIndisponivel(MENSAGEM_SEM_CHAVE)
        return usuario

    def _exigir_responsavel(self, prontuario: Linha) -> None:
        """D-E7-2: só o responsável, com ou sem acesso administrativo."""
        if str(prontuario["psicologo_responsavel_id"]) != self.usuario.id:
            raise AcessoNegado(MENSAGEM_SO_RESPONSAVEL)

    # ------------------------------------------------------------------
    # Apoio
    # ------------------------------------------------------------------

    def _buscar_prontuario_ou_404(self, prontuario_id: str) -> Linha:
        prontuario = self.prontuarios.buscar_por_id(prontuario_id)
        if prontuario is None:
            raise NaoEncontrado("Prontuário não encontrado.")
        return prontuario

    def _bloquear_prontuario_ou_404(self, prontuario_id: str) -> Linha:
        prontuario = self.prontuarios.buscar_por_id_para_atualizar(prontuario_id)
        if prontuario is None:
            raise NaoEncontrado("Prontuário não encontrado.")
        return prontuario

    def _buscar_sessao_do_responsavel(self, sessao_id: str) -> Linha:
        """A sessão e a conferência de acesso: sessão, agendamento, paciente, prontuário."""
        sessao = self.sessoes.buscar_por_id(sessao_id)
        if sessao is None:
            raise NaoEncontrado("Sessão não encontrada.")
        agendamento = self.agendamentos.buscar_por_id(str(sessao["agendamento_id"]))
        prontuario = self.prontuarios.buscar_por_paciente(str(agendamento["paciente_id"]))
        if prontuario is None:
            raise AcessoNegado(MENSAGEM_SO_RESPONSAVEL)
        self._exigir_responsavel(prontuario)
        return sessao

    def _prontuario_completo(self, prontuario: Linha) -> dict:
        prontuario_id = str(prontuario["id"])
        return {
            **prontuario,
            "demanda_inicial": _decifrar(prontuario["demanda_inicial"]),
            "objetivos_trabalho": _decifrar(prontuario["objetivos_trabalho"]),
            "encerramentos": [
                {**encerramento, "observacoes": _decifrar(encerramento["observacoes"])}
                for encerramento in self.encerramentos.listar_por_prontuario(prontuario_id)
            ],
            "sessoes": self.sessoes.listar_do_paciente(str(prontuario["paciente_id"])),
        }

    def _sessao_completa(self, sessao: Linha) -> dict:
        return {
            **sessao,
            "anotacoes_topicos": _decifrar(sessao["anotacoes_topicos"]),
            "registro_evolucao": _decifrar(sessao["registro_evolucao"]),
            "adendos": [
                {**adendo, "texto": _decifrar(adendo["texto"])}
                for adendo in self.adendos.listar_por_sessao(str(sessao["id"]))
            ],
        }
