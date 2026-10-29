"""Regras do assistente de IA para gestão (Etapa 11).

- Só o psicólogo usa (V11), inclusive o que tem acesso administrativo.
  Secretária e administrador recebem 403. Cada função lê só os dados do
  próprio psicólogo.
- A IA conversa; quem calcula é o backend. O modelo recebe só a pergunta, com
  os pacientes como marcadores (@P1), e o resultado agregado da função.
- Nenhuma chamada ao Groq acontece com transação aberta (regra 5): cada etapa
  que lê ou grava no banco termina com efetivar() antes da chamada seguinte.
- Nada da conversa é guardado: interacao_ia só tem metadados, a auditoria só
  tem quem, o quê e quando, e nada vai para o log da aplicação.
- No máximo uma função por pergunta. Sem função, a resposta é a fixa, e a
  interação fica fora_escopo: o texto livre do modelo nunca é devolvido.
- A aprovação de uma sugestão passa pelo ServicoAgenda, mas quem o chama é o
  router (D-E10-6): este serviço não importa o serviço da agenda. Aqui ficam a
  conferência da proposta, antes da ação, e a decisão, depois dela, as duas na
  mesma transação da ação.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime

from app import config as modulo_config
from app.base.repositorio import Linha
from app.base.servico import ServicoBase, UsuarioLogado
from app.erros import AcessoNegado, Conflito, NaoEncontrado, RegraViolada, ServicoIndisponivel
from app.modulos.agenda.repositorio import RepositorioAgendamento
from app.modulos.configuracao.repositorio import RepositorioHorarioAtendimento
from app.modulos.financeiro.repositorio import RepositorioCobranca
from app.modulos.ia.funcoes import (
    AVISO_SEM_FILTRO_DE_PACIENTE,
    DESCRICAO_DAS_FUNCOES,
    FUNCOES_COM_FILTRO_DE_PACIENTE,
    Contexto,
    executar,
    instrucao_de_sistema,
)
from app.modulos.ia.groq import (
    MENSAGEM_RESPOSTA_INVALIDA,
    ClienteIa,
    FalhaIa,
    RespostaModelo,
    mensagem_da_chamada,
    mensagem_do_resultado,
)
from app.modulos.ia.nomes import cita_nome_sem_mencao
from app.modulos.ia.repositorio import RepositorioInteracaoIa
from app.modulos.ia.resposta import (
    LIMITE_TOKENS_SEGUNDA_CHAMADA,
    TEXTO_CONFIRA_O_QUADRO,
    limpar,
    motivo_da_troca,
)
from app.modulos.ia.schemas import AprovacaoAgendamento, AprovacaoCancelamento, PerguntaCriar
from app.modulos.pacientes.repositorio import RepositorioPaciente
from app.seguranca.token import MENSAGEM_PROPOSTA_INVALIDA, criar_proposta, ler_proposta
from app.tempo import hoje

ENTIDADE = "interacao_ia"

log = logging.getLogger(__name__)

# Sem função, o texto do modelo é descartado e vai esta frase fixa. A segunda
# parte orienta quem pediu um agendamento sem citar o paciente (teste real, 0.21.2).
RESPOSTA_FORA_DE_ESCOPO = (
    "Só consigo ajudar com perguntas sobre agenda e finanças. Para agendar ou cancelar, "
    "cite o paciente com @ e informe o dia e o horário."
)

MENSAGEM_NAO_CONFIGURADO = "O assistente de IA não está configurado neste servidor."
MENSAGEM_SO_PSICOLOGO = "Só o psicólogo pode usar o assistente de IA."
MENSAGEM_PACIENTE_MENCIONADO = "Um dos pacientes mencionados não foi encontrado."
MENSAGEM_NOME_SEM_MENCAO = "Use @ para citar o paciente. A pergunta não foi enviada ao serviço de IA."
MENSAGEM_SUGESTAO_NAO_ENCONTRADA = "Sugestão não encontrada."
MENSAGEM_SUGESTAO_DE_OUTRO = "Só quem pediu a sugestão pode aprová-la ou descartá-la."
MENSAGEM_NAO_PENDENTE = "Esta sugestão não está mais pendente."
# Código do 409 da sugestão já decidida (F7): a tela tira os botões. O 409 sem
# código, como o horário ocupado, mantém a sugestão pendente.
CODIGO_SUGESTAO_DECIDIDA = "sugestao_decidida"
MENSAGEM_TIPO_DIFERENTE = "A aprovação não corresponde ao tipo da sugestão."


@dataclass
class _Tokens:
    """Soma o usage das chamadas feitas, mesmo quando a interação termina em erro."""

    entrada: int | None = None
    saida: int | None = None

    def somar(self, resposta: RespostaModelo) -> None:
        if resposta.tokens_entrada is not None:
            self.entrada = (self.entrada or 0) + resposta.tokens_entrada
        if resposta.tokens_saida is not None:
            self.saida = (self.saida or 0) + resposta.tokens_saida


class ServicoAssistente(ServicoBase):
    def __init__(
        self, conexao, usuario_logado=None, ip=None, origem="interface", *,
        ia: ClienteIa | None = None,
    ) -> None:
        super().__init__(conexao, usuario_logado, ip, origem)
        self.ia = ia
        self.interacoes = RepositorioInteracaoIa(conexao)
        self.pacientes = RepositorioPaciente(conexao)
        self.agendamentos = RepositorioAgendamento(conexao)
        self.cobrancas = RepositorioCobranca(conexao)
        self.horarios = RepositorioHorarioAtendimento(conexao)

    # ------------------------------------------------------------------
    # Pergunta
    # ------------------------------------------------------------------

    def perguntar(self, dados: PerguntaCriar) -> dict:
        usuario = self._exigir_psicologo()
        self._exigir_configurado()

        # 1. Validação, numa transação curta. O solicitado_em é o momento em
        # que a pergunta chegou, no relógio do banco.
        solicitado_em = self.interacoes.agora()
        mencoes = {marcador: str(paciente_id) for marcador, paciente_id in dados.mencoes.items()}
        for paciente_id in mencoes.values():
            if self.pacientes.buscar_por_id(paciente_id) is None:
                raise RegraViolada(MENSAGEM_PACIENTE_MENCIONADO)
        # DF8-9: nome de paciente digitado sem @ não vai ao modelo. A recusa vem
        # antes de qualquer gravação e de qualquer chamada ao Groq, e o nome achado
        # não vai para o log.
        nomes = [
            nome
            for linha in self.pacientes.listar_nomes()
            for nome in (linha["nome_completo"], linha["nome_social"])
        ]
        if cita_nome_sem_mencao(dados.texto, nomes):
            raise RegraViolada(
                MENSAGEM_NOME_SEM_MENCAO,
                {"erros": [{"campo": "texto", "mensagem": MENSAGEM_NOME_SEM_MENCAO}]},
            )
        self.efetivar()

        tokens = _Tokens()
        try:
            return self._conversar(usuario, dados.texto, mencoes, solicitado_em, tokens)
        except FalhaIa as falha:
            # O erro fica registrado mesmo com a resposta 503: efetivar() antes
            # de levantar, senão o rollback da requisição apagaria a linha.
            self._registrar(
                usuario, solicitado_em, tipo_uso="consulta_gestao", resultado="erro",
                funcao_chamada=None, tokens=tokens,
            )
            self.efetivar()
            raise ServicoIndisponivel(falha.mensagem) from falha

    def _conversar(
        self,
        usuario: UsuarioLogado,
        texto: str,
        mencoes: dict[str, str],
        solicitado_em: datetime,
        tokens: _Tokens,
    ) -> dict:
        cfg = modulo_config.config
        mensagens = [
            {"role": "system", "content": instrucao_de_sistema(hoje(), cfg.fuso_horario)},
            {"role": "user", "content": texto},
        ]

        # 2. Primeira chamada, sem transação aberta
        primeira = self.ia.conversar(mensagens, DESCRICAO_DAS_FUNCOES, pode_chamar_funcao=True)
        tokens.somar(primeira)
        if not primeira.chamadas:
            interacao = self._registrar(
                usuario, solicitado_em, tipo_uso="consulta_gestao", resultado="fora_escopo",
                funcao_chamada=None, tokens=tokens,
            )
            return _resposta(interacao, RESPOSTA_FORA_DE_ESCOPO, funcao=None)
        if len(primeira.chamadas) > 1:
            raise FalhaIa(MENSAGEM_RESPOSTA_INVALIDA)

        # 3. A função, numa leitura curta, e a segunda chamada, de novo sem
        # transação aberta
        chamada = primeira.chamadas[0]
        resultado = executar(chamada.nome, chamada.argumentos, Contexto(
            psicologo_id=usuario.id,
            mencoes=mencoes,
            agora=self.interacoes.agora(),
            fuso=cfg.fuso,
            agendamentos=self.agendamentos,
            cobrancas=self.cobrancas,
            horarios=self.horarios,
            pacientes=self.pacientes,
        ))
        self.efetivar()

        # Sem paciente informado ou identificado, o texto é fixo, do backend: o
        # modelo não é chamado de novo, e nada é sugerido (0.22.0).
        if resultado.texto_fixo is not None:
            interacao = self._registrar(
                usuario, solicitado_em, tipo_uso="consulta_gestao", resultado="respondido",
                funcao_chamada=chamada.nome, tokens=tokens,
            )
            return _resposta(
                interacao, resultado.texto_fixo, resultado.para_tela, funcao=chamada.nome
            )

        mensagens += [
            mensagem_da_chamada(chamada, primeira.texto),
            mensagem_do_resultado(chamada, resultado.para_modelo),
        ]
        segunda = self.ia.conversar(
            mensagens, DESCRICAO_DAS_FUNCOES, pode_chamar_funcao=False,
            limite_tokens=LIMITE_TOKENS_SEGUNDA_CHAMADA,
        )
        tokens.somar(segunda)
        if segunda.chamadas:
            raise FalhaIa(MENSAGEM_RESPOSTA_INVALIDA)
        # O texto do modelo não é confiável (0.25.0): limpo e, se não servir,
        # trocado pelo texto fixo. O log recebe só o motivo, nunca o texto.
        texto_final = limpar(segunda.texto)
        motivo = motivo_da_troca(texto_final, segunda.finish_reason)
        if motivo is not None:
            log.warning("Resposta do assistente trocada pelo texto fixo: motivo=%s", motivo)
            texto_final = TEXTO_CONFIRA_O_QUADRO

        # 4. Registro e auditoria, numa transação curta (o commit da requisição)
        sugerida = resultado.proposta_token is not None
        interacao = self._registrar(
            usuario, solicitado_em,
            tipo_uso="sugestao_agenda" if sugerida else "consulta_gestao",
            resultado="pendente" if sugerida else "respondido",
            funcao_chamada=chamada.nome, tokens=tokens,
        )
        sugestao = None
        if sugerida:
            token, expira_em = criar_proposta(
                usuario.id, str(interacao["id"]), resultado.proposta_token
            )
            sugestao = {
                "tipo": resultado.proposta_token["tipo"],
                "proposta": resultado.proposta_tela,
                "token": token,
                "expira_em": expira_em,
            }
        # Com menção na pergunta e a função chamada sem o parâmetro paciente (o
        # modelo esqueceu), o aviso vai só para a tela: o resultado é de todos os
        # atendimentos, e não do paciente citado.
        aviso = (
            AVISO_SEM_FILTRO_DE_PACIENTE
            if mencoes
            and chamada.nome in FUNCOES_COM_FILTRO_DE_PACIENTE
            and not resultado.com_paciente
            else None
        )
        return _resposta(
            interacao, texto_final, resultado.para_tela, sugestao,
            funcao=chamada.nome, aviso=aviso,
        )

    def _registrar(
        self,
        usuario: UsuarioLogado,
        solicitado_em: datetime,
        *,
        tipo_uso: str,
        resultado: str,
        funcao_chamada: str | None,
        tokens: _Tokens,
    ) -> Linha:
        interacao = self.interacoes.inserir(
            usuario_id=usuario.id,
            tipo_uso=tipo_uso,
            funcao_chamada=funcao_chamada,
            modelo=modulo_config.config.ia_modelo,
            solicitado_em=solicitado_em,
            resultado=resultado,
            tokens_entrada=tokens.entrada,
            tokens_saida=tokens.saida,
        )
        self.registrar_auditoria("criar", ENTIDADE, str(interacao["id"]))
        return interacao

    # ------------------------------------------------------------------
    # Aprovação e descarte
    # ------------------------------------------------------------------

    def conferir_aprovacao(
        self, interacao_id: str, dados: AprovacaoAgendamento | AprovacaoCancelamento
    ) -> str:
        """Bloqueia a sugestão, confere o token e devolve aprovado ou aprovado_com_edicao.

        Chamado pelo router antes da ação na agenda, na mesma transação. O
        FOR UPDATE faz a segunda de duas aprovações simultâneas esperar e
        depois ver a sugestão já decidida.
        """
        usuario = self._exigir_psicologo()
        self._exigir_configurado()
        self._bloquear_pendente_do_autor(interacao_id, usuario)

        conteudo = ler_proposta(dados.token)
        if conteudo["usuario_id"] != usuario.id or conteudo["interacao_id"] != interacao_id:
            raise RegraViolada(MENSAGEM_PROPOSTA_INVALIDA)
        proposta = conteudo["proposta"]
        if proposta.get("tipo") != dados.tipo:
            raise RegraViolada(MENSAGEM_TIPO_DIFERENTE)
        return "aprovado" if _igual_a_proposta(proposta, dados) else "aprovado_com_edicao"

    def registrar_decisao(self, interacao_id: str, resultado: str) -> Linha:
        """Grava a decisão e a auditoria. Na aprovação, depois da ação na agenda."""
        decidida = self.interacoes.registrar_decisao(interacao_id, resultado)
        if decidida is None:
            raise Conflito(MENSAGEM_NAO_PENDENTE, extras={"codigo": CODIGO_SUGESTAO_DECIDIDA})
        self.registrar_auditoria("editar", ENTIDADE, interacao_id, origem="interface")
        return decidida

    def descartar(self, interacao_id: str) -> Linha:
        """Só o autor, só pendente. Vale também com o token vencido."""
        usuario = self._exigir_psicologo()
        self._exigir_configurado()
        self._bloquear_pendente_do_autor(interacao_id, usuario)
        return self.registrar_decisao(interacao_id, "descartado")

    def _bloquear_pendente_do_autor(self, interacao_id: str, usuario: UsuarioLogado) -> Linha:
        interacao = self.interacoes.buscar_para_atualizar(interacao_id)
        if interacao is None or interacao["tipo_uso"] != "sugestao_agenda":
            raise NaoEncontrado(MENSAGEM_SUGESTAO_NAO_ENCONTRADA)
        if str(interacao["usuario_id"]) != usuario.id:
            raise AcessoNegado(MENSAGEM_SUGESTAO_DE_OUTRO)
        if interacao["resultado"] != "pendente":
            raise Conflito(MENSAGEM_NAO_PENDENTE, extras={"codigo": CODIGO_SUGESTAO_DECIDIDA})
        return interacao

    # ------------------------------------------------------------------
    # Permissões e configuração
    # ------------------------------------------------------------------

    def _exigir_psicologo(self) -> UsuarioLogado:
        """V11: só o perfil psicólogo. Acesso administrativo não muda nada aqui."""
        usuario = self.exigir_autenticacao()
        if not usuario.e_psicologo:
            raise AcessoNegado(MENSAGEM_SO_PSICOLOGO)
        return usuario

    def _exigir_configurado(self) -> None:
        if not modulo_config.config.ia_configurada:
            raise ServicoIndisponivel(MENSAGEM_NAO_CONFIGURADO)


def _igual_a_proposta(
    proposta: dict, dados: AprovacaoAgendamento | AprovacaoCancelamento
) -> bool:
    """Compara o que o psicólogo enviou com a proposta original do token.

    No cancelamento, só o agendamento conta: origem e cobrança são decisão
    humana, nunca parte da proposta.
    """
    if dados.tipo == "cancelamento":
        return proposta.get("agendamento_id") == str(dados.agendamento_id)
    try:
        inicio_proposto = datetime.fromisoformat(proposta["inicio"])
    except (KeyError, TypeError, ValueError) as erro:
        raise RegraViolada(MENSAGEM_PROPOSTA_INVALIDA) from erro
    return (
        proposta.get("paciente_id") == str(dados.paciente_id)
        and inicio_proposto == dados.inicio
        and proposta.get("modalidade") == dados.modalidade
        and dados.fim is None
    )


def _resposta(
    interacao: Linha,
    texto: str,
    dados: dict | None = None,
    sugestao: dict | None = None,
    *,
    funcao: str | None,
    aviso: str | None = None,
) -> dict:
    """A função vai na resposta (F7) para a tela escolher como mostrar os dados.
    É o mesmo valor gravado em funcao_chamada. O aviso também é só para a tela."""
    return {
        "interacao_id": interacao["id"],
        "resultado": interacao["resultado"],
        "funcao": funcao,
        "aviso": aviso,
        "texto": texto,
        "dados": dados,
        "sugestao": sugestao,
    }
