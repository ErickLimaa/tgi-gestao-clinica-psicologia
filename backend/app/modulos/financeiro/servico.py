"""Regras de negócio do financeiro: cobranças, pagamentos e sugestão de cobrança.

Acesso (D-E8-2, V7):
- Secretária: vê todas as cobranças; registra, corrige e exclui pagamentos;
  altera a data de vencimento. Não decide cobrança: não altera valor nem
  cancela cobrança.
- Psicólogo: vê só as cobranças dos próprios atendimentos e é o único que
  decide sobre elas (valor e cancelamento). Também mexe nos pagamentos delas.
- Administrador sem CRP: nenhum acesso (403). O acesso administrativo não
  amplia o acesso financeiro: o psicólogo com a flag acessa como psicólogo.

A cobrança nasce só pelas transições da agenda, no ServicoAgenda. Aqui não há
criação manual.

Bloqueios: registrar pagamento, excluir pagamento, alterar valor e cancelar
leem a cobrança com FOR UPDATE antes de conferir qualquer coisa. A linha da
cobrança é o ponto de encontro desses quatro caminhos: o segundo a chegar
espera o primeiro terminar e então confere com a soma já atualizada.

Este serviço usa os repositórios de agendamento, paciente e configuração,
nunca os serviços desses módulos.
"""

from __future__ import annotations

from datetime import datetime, timezone

from app.base.repositorio import Linha
from app.base.servico import ServicoBase, UsuarioLogado
from app.erros import AcessoNegado, Conflito, NaoEncontrado, RegraViolada
from app.modulos.agenda.repositorio import RepositorioAgendamento
from app.modulos.configuracao.repositorio import RepositorioConfiguracaoAtendimento
from app.modulos.financeiro.regras import em_reais, sugerir_cobranca
from app.modulos.financeiro.repositorio import RepositorioCobranca, RepositorioPagamento
from app.modulos.financeiro.schemas import CobrancaAlterar, PagamentoAlterar, PagamentoCriar
from app.modulos.pacientes.repositorio import RepositorioPaciente
from app.tempo import hoje, no_fuso_da_clinica

ENTIDADE_COBRANCA = "cobranca"
ENTIDADE_PAGAMENTO = "pagamento"

STATUS_EM_ABERTO = ("agendado", "confirmado")

MENSAGEM_SEM_ACESSO = "Seu perfil não tem acesso ao financeiro."
MENSAGEM_SO_PROPRIAS = "Você só tem acesso às cobranças dos seus próprios atendimentos."
MENSAGEM_SO_PSICOLOGO_DECIDE = "Só o psicólogo do atendimento pode decidir sobre a cobrança."
MENSAGEM_COBRANCA_SIMULTANEA = (
    "Esta cobrança foi alterada por outra pessoa enquanto você editava. "
    "Carregue os dados de novo e repita a alteração."
)
MENSAGEM_PAGAMENTO_SIMULTANEO = (
    "Este pagamento foi alterado por outra pessoa enquanto você editava. "
    "Carregue os dados de novo e repita a alteração."
)


def agora() -> datetime:
    return datetime.now(timezone.utc)


def _cobranca(linha: Linha) -> dict:
    """Linha do SQL completo no formato da resposta, com paciente e psicólogo aninhados."""
    resposta = {
        chave: valor
        for chave, valor in linha.items()
        if chave
        not in ("paciente_id", "paciente_nome", "paciente_nome_social", "psicologo_id", "psicologo_nome")
    }
    resposta["paciente"] = {
        "id": linha["paciente_id"],
        "nome": linha["paciente_nome"],
        # Nome social, para o nome em destaque da DF2-4 (F5)
        "nome_social": linha["paciente_nome_social"],
    }
    resposta["psicologo"] = {"id": linha["psicologo_id"], "nome": linha["psicologo_nome"]}
    return resposta


class ServicoFinanceiro(ServicoBase):
    def __init__(self, conexao, usuario_logado=None, ip=None, origem="interface") -> None:
        super().__init__(conexao, usuario_logado, ip, origem)
        self.cobrancas = RepositorioCobranca(conexao)
        self.pagamentos = RepositorioPagamento(conexao)
        self.agendamentos = RepositorioAgendamento(conexao)
        self.pacientes = RepositorioPaciente(conexao)
        self.configuracoes = RepositorioConfiguracaoAtendimento(conexao)

    # ------------------------------------------------------------------
    # Sugestão de cobrança (D-E8-3)
    # ------------------------------------------------------------------

    def sugerir(self, agendamento_id: str) -> dict:
        """Só o psicólogo do agendamento, e só em aberto. Não grava auditoria."""
        usuario = self.exigir_autenticacao()
        if not usuario.e_psicologo:
            raise AcessoNegado("Só o psicólogo do atendimento consulta a sugestão de cobrança.")
        agendamento = self.agendamentos.buscar_por_id(agendamento_id)
        if agendamento is None:
            raise NaoEncontrado("Agendamento não encontrado.")
        if str(agendamento["psicologo_id"]) != usuario.id:
            raise AcessoNegado("Só o psicólogo do atendimento consulta a sugestão de cobrança.")
        if agendamento["status"] not in STATUS_EM_ABERTO:
            raise Conflito(
                "A sugestão de cobrança só existe para atendimento agendado ou confirmado."
            )

        paciente = self.pacientes.buscar_por_id(str(agendamento["paciente_id"]))
        configuracao = self.configuracoes.buscar_por_psicologo(usuario.id)
        return sugerir_cobranca(
            configuracao, agendamento["inicio"], agora(), paciente["valor_sessao_acordado"]
        )

    # ------------------------------------------------------------------
    # Leitura
    # ------------------------------------------------------------------

    def listar(
        self,
        *,
        paciente_id: str | None = None,
        psicologo_id: str | None = None,
        situacao: str | None = None,
        vencidas: bool | None = None,
        de: datetime | None = None,
        ate: datetime | None = None,
    ) -> list[dict]:
        """Ordem pela data do atendimento. O psicólogo vê sempre só as próprias."""
        usuario = self._exigir_acesso()
        if usuario.e_psicologo:
            psicologo_id = usuario.id
        linhas = self.cobrancas.listar(
            paciente_id=paciente_id,
            psicologo_id=psicologo_id,
            situacao=situacao,
            vencidas_ate=hoje() if vencidas else None,
            de=no_fuso_da_clinica(de),
            ate=no_fuso_da_clinica(ate),
        )
        return [_cobranca(linha) for linha in linhas]

    def obter(self, cobranca_id: str) -> dict:
        self._exigir_acesso()
        linha = self.cobrancas.detalhar(cobranca_id)
        if linha is None:
            raise NaoEncontrado("Cobrança não encontrada.")
        self._exigir_acesso_ao_atendimento(str(linha["psicologo_id"]))
        return self._detalhe(linha)

    # ------------------------------------------------------------------
    # Cobrança
    # ------------------------------------------------------------------

    def alterar(self, cobranca_id: str, dados: CobrancaAlterar) -> dict:
        self._exigir_acesso()
        enviados = dados.model_fields_set
        # FOR UPDATE: o mesmo bloqueio do pagamento. Um valor reduzido nunca
        # fica abaixo de um pagamento gravado ao mesmo tempo: quem chega
        # depois espera e confere com a soma já atualizada.
        atual = self._bloquear_ou_404(cobranca_id)
        self._exigir_acesso_ao_atendimento(str(atual["psicologo_id"]))
        if "valor" in enviados:
            self._exigir_psicologo_do_atendimento(str(atual["psicologo_id"]))
        self._recusar_cancelada(atual, "Esta cobrança foi cancelada e não pode mais ser alterada.")

        valor = dados.valor if "valor" in enviados else atual["valor"]
        if "valor" in enviados:
            total_pago = self.pagamentos.total_pago(cobranca_id)
            if valor < total_pago:
                mensagem = (
                    "O valor da cobrança não pode ficar abaixo do total já pago, "
                    f"de {em_reais(total_pago)}."
                )
                raise RegraViolada(mensagem, {"erros": [{"campo": "valor", "mensagem": mensagem}]})

        alterada = self.cobrancas.alterar(
            cobranca_id,
            dados.atualizado_em,
            valor=valor,
            data_vencimento=(
                dados.data_vencimento if "data_vencimento" in enviados else atual["data_vencimento"]
            ),
        )
        if alterada is None:
            raise Conflito(MENSAGEM_COBRANCA_SIMULTANEA)
        self.registrar_auditoria("editar", ENTIDADE_COBRANCA, cobranca_id)
        return self._detalhe_por_id(cobranca_id)

    def cancelar(self, cobranca_id: str, motivo: str) -> dict:
        """Definitivo: não há reativação, e o agendamento não recebe outra cobrança."""
        self._exigir_acesso()
        # FOR UPDATE: um pagamento gravado ao mesmo tempo espera o cancelamento
        # terminar e depois vê a cobrança cancelada; ou o cancelamento espera o
        # pagamento e depois o encontra. Nunca termina cancelada e com pagamento.
        atual = self._bloquear_ou_404(cobranca_id)
        self._exigir_acesso_ao_atendimento(str(atual["psicologo_id"]))
        self._exigir_psicologo_do_atendimento(str(atual["psicologo_id"]))
        self._recusar_cancelada(atual, "Esta cobrança já foi cancelada.")
        if self.pagamentos.total_pago(cobranca_id) > 0:
            raise Conflito(
                "Esta cobrança tem pagamentos e não pode ser cancelada. "
                "Para corrigir o valor, altere a cobrança."
            )

        if self.cobrancas.cancelar(cobranca_id, motivo) is None:
            raise Conflito("Esta cobrança já foi cancelada.")
        self.registrar_auditoria("editar", ENTIDADE_COBRANCA, cobranca_id)
        return self._detalhe_por_id(cobranca_id)

    # ------------------------------------------------------------------
    # Pagamento
    # ------------------------------------------------------------------

    def registrar_pagamento(self, cobranca_id: str, dados: PagamentoCriar) -> Linha:
        usuario = self._exigir_acesso()
        # FOR UPDATE (R3): dois pagamentos ao mesmo tempo não passam do valor.
        # O segundo espera o primeiro terminar e soma com ele já gravado.
        atual = self._bloquear_ou_404(cobranca_id)
        self._exigir_acesso_ao_atendimento(str(atual["psicologo_id"]))
        self._recusar_cancelada(atual, "Esta cobrança foi cancelada e não recebe pagamentos.")

        saldo = atual["valor"] - self.pagamentos.total_pago(cobranca_id)
        if dados.valor > saldo:
            mensagem = (
                "O pagamento passa do valor da cobrança. "
                f"O saldo restante é de {em_reais(saldo)}."
            )
            raise RegraViolada(mensagem, {"erros": [{"campo": "valor", "mensagem": mensagem}]})

        pagamento = self.pagamentos.inserir(
            cobranca_id=cobranca_id,
            valor=dados.valor,
            data_pagamento=dados.data_pagamento,
            forma_pagamento=dados.forma_pagamento,
            registrado_por=usuario.id,
        )
        self.registrar_auditoria("criar", ENTIDADE_PAGAMENTO, str(pagamento["id"]))
        return pagamento

    def alterar_pagamento(self, pagamento_id: str, dados: PagamentoAlterar) -> Linha:
        """Só data e forma (V3). Não mexe em dinheiro, então não bloqueia a cobrança."""
        self._exigir_acesso()
        atual = self._pagamento_ou_404(pagamento_id)
        self._exigir_acesso_ao_atendimento(str(atual["psicologo_id"]))

        enviados = dados.model_fields_set
        alterado = self.pagamentos.alterar(
            pagamento_id,
            dados.atualizado_em,
            data_pagamento=(
                dados.data_pagamento if "data_pagamento" in enviados else atual["data_pagamento"]
            ),
            forma_pagamento=(
                dados.forma_pagamento if "forma_pagamento" in enviados else atual["forma_pagamento"]
            ),
        )
        if alterado is None:
            raise Conflito(MENSAGEM_PAGAMENTO_SIMULTANEO)
        self.registrar_auditoria("editar", ENTIDADE_PAGAMENTO, pagamento_id)
        return alterado

    def excluir_pagamento(self, pagamento_id: str) -> None:
        """Exclusão real (V3). O log guarda o id, mas não o valor apagado."""
        self._exigir_acesso()
        pagamento = self._pagamento_ou_404(pagamento_id)
        # FOR UPDATE na cobrança: a exclusão entra na mesma fila dos pagamentos,
        # da alteração de valor e do cancelamento, que conferem a soma.
        cobranca = self._bloquear_ou_404(str(pagamento["cobranca_id"]))
        self._exigir_acesso_ao_atendimento(str(cobranca["psicologo_id"]))
        if self.pagamentos.excluir(pagamento_id) == 0:
            raise NaoEncontrado("Pagamento não encontrado.")
        self.registrar_auditoria("excluir", ENTIDADE_PAGAMENTO, pagamento_id)

    # ------------------------------------------------------------------
    # Permissões
    # ------------------------------------------------------------------

    def _exigir_acesso(self) -> UsuarioLogado:
        """Secretária e psicólogo. O administrador sem CRP não acessa (D-E8-2)."""
        usuario = self.exigir_autenticacao()
        if usuario.perfil not in ("secretaria", "psicologo"):
            raise AcessoNegado(MENSAGEM_SEM_ACESSO)
        return usuario

    def _exigir_acesso_ao_atendimento(self, psicologo_id: str) -> None:
        """A secretária acessa qualquer cobrança; o psicólogo, só as dos próprios atendimentos."""
        usuario = self._exigir_acesso()
        if usuario.e_psicologo and usuario.id != psicologo_id:
            raise AcessoNegado(MENSAGEM_SO_PROPRIAS)

    def _exigir_psicologo_do_atendimento(self, psicologo_id: str) -> None:
        """Decidir sobre a cobrança (valor e cancelamento) é só do psicólogo (V7)."""
        usuario = self._exigir_acesso()
        if not (usuario.e_psicologo and usuario.id == psicologo_id):
            raise AcessoNegado(MENSAGEM_SO_PSICOLOGO_DECIDE)

    # ------------------------------------------------------------------
    # Apoio
    # ------------------------------------------------------------------

    def _bloquear_ou_404(self, cobranca_id: str) -> Linha:
        cobranca = self.cobrancas.buscar_para_atualizar(cobranca_id)
        if cobranca is None:
            raise NaoEncontrado("Cobrança não encontrada.")
        return cobranca

    def _pagamento_ou_404(self, pagamento_id: str) -> Linha:
        pagamento = self.pagamentos.buscar_por_id(pagamento_id)
        if pagamento is None:
            raise NaoEncontrado("Pagamento não encontrado.")
        return pagamento

    def _recusar_cancelada(self, cobranca: Linha, mensagem: str) -> None:
        if cobranca["cancelada"]:
            raise Conflito(mensagem)

    def _detalhe(self, linha: Linha) -> dict:
        pagamentos = self.pagamentos.listar_da_cobranca(str(linha["id"]))
        return {**_cobranca(linha), "pagamentos": pagamentos}

    def _detalhe_por_id(self, cobranca_id: str) -> dict:
        return self._detalhe(self.cobrancas.detalhar(cobranca_id))
