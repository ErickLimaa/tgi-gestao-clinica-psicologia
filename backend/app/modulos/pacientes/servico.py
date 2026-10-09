"""Regras de negócio de pacientes e responsáveis legais.

- Leitura e escrita liberadas para qualquer usuário autenticado (D-E5-2).
  São dados cadastrais: o acesso clínico é outro assunto, da Etapa 7.
- Menor de 18 anos precisa de responsável legal desde o cadastro, e nunca
  fica sem nenhum (D-E5-1).
- Paciente nunca é excluído: existem desativar e reativar. Não se desativa
  paciente com agendamento futuro em aberto (D-E5-3).
- Responsável é excluído de verdade, com auditoria.
- Atendimentos por mês (F8, DF8-13): os últimos 12 meses, contados pelo status
  do agendamento, sem dado clínico. A secretária vê todos os atendimentos do
  paciente; o psicólogo, só os dele com o paciente, como no financeiro
  (D-E8-2); o administrador recebe 403. É a única rota de pacientes fechada ao
  administrador: as outras seguem a D-E5-2.
- Toda alteração usa controle otimista por atualizado_em e grava auditoria
  na mesma transação.

Nas operações que dependem de contar responsáveis ou agendamentos, a linha do
paciente é bloqueada com FOR UPDATE antes da contagem. Assim duas requisições
simultâneas não passam juntas pela mesma checagem, por exemplo excluindo os
dois últimos responsáveis de um menor.

Os agendamentos são contados pelo RepositorioAgendamento. Um módulo importa o
repositório de outro, nunca o serviço, e assim não há import circular.
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta

from app import config as modulo_config

from app.base.repositorio import Linha
from app.base.servico import ServicoBase
from app.erros import AcessoNegado, Conflito, NaoEncontrado, RegraViolada
from app.modulos.agenda.repositorio import RepositorioAgendamento
from app.modulos.pacientes.repositorio import (
    CAMPOS_PACIENTE,
    CAMPOS_RESPONSAVEL,
    RepositorioPaciente,
    RepositorioResponsavelLegal,
)
from app.modulos.pacientes.schemas import (
    MENSAGEM_CONTATO_EMERGENCIA,
    PacienteAlterar,
    PacienteCriar,
    ResponsavelAlterar,
    ResponsavelCriar,
    contato_emergencia_coerente,
    hoje,
)

ENTIDADE_PACIENTE = "paciente"
ENTIDADE_RESPONSAVEL = "responsavel_legal"

MAIORIDADE = 18

# Atendimentos por mês (F8, DF8-13)
QUANTIDADE_DE_MESES = 12
MENSAGEM_ATENDIMENTOS_SO_SECRETARIA_E_PSICOLOGO = (
    "Os atendimentos por mês são vistos só pela secretária e pelo psicólogo."
)

MENSAGEM_MENOR_SEM_RESPONSAVEL = (
    "Paciente menor de 18 anos precisa de pelo menos um responsável legal no cadastro."
)

MENSAGEM_PACIENTE_SIMULTANEO = (
    "Este paciente foi alterado por outra pessoa enquanto você editava. "
    "Carregue os dados de novo e repita a alteração."
)

MENSAGEM_RESPONSAVEL_SIMULTANEO = (
    "Este responsável foi alterado por outra pessoa enquanto você editava. "
    "Carregue os dados de novo e repita a alteração."
)


def idade_em(data_nascimento: date, referencia: date) -> int:
    """Anos completos na data de referência."""
    fez_aniversario = (referencia.month, referencia.day) >= (
        data_nascimento.month,
        data_nascimento.day,
    )
    return referencia.year - data_nascimento.year - (0 if fez_aniversario else 1)


def e_menor_de_idade(data_nascimento: date) -> bool:
    return idade_em(data_nascimento, hoje()) < MAIORIDADE


class ServicoPaciente(ServicoBase):
    def __init__(self, conexao, usuario_logado=None, ip=None, origem="interface") -> None:
        super().__init__(conexao, usuario_logado, ip, origem)
        self.pacientes = RepositorioPaciente(conexao)
        self.responsaveis = RepositorioResponsavelLegal(conexao)
        self.agendamentos = RepositorioAgendamento(conexao)

    # ------------------------------------------------------------------
    # Paciente
    # ------------------------------------------------------------------

    def listar(self, *, ativo: bool | None = None, busca: str | None = None) -> list[Linha]:
        """Busca por início do texto: só dígitos procura CPF, o resto procura nome."""
        self.exigir_autenticacao()
        nome = cpf = None
        if busca is not None and busca.strip():
            sem_separadores = busca.strip().translate(str.maketrans("", "", ".- "))
            if sem_separadores.isascii() and sem_separadores.isdigit():
                cpf = sem_separadores
            else:
                nome = busca.strip()
        return self.pacientes.listar(ativo=ativo, nome=nome, cpf=cpf)

    def obter(self, paciente_id: str) -> Linha:
        self.exigir_autenticacao()
        paciente = self._buscar_paciente_ou_404(paciente_id)
        return {**paciente, "responsaveis": self.responsaveis.listar_por_paciente(paciente_id)}

    def atendimentos_por_mes(self, paciente_id: str) -> list[dict]:
        """Os últimos 12 meses, do mais recente para o mais antigo, incluindo o atual."""
        usuario = self.exigir_autenticacao()
        if usuario.perfil == "administrador":
            raise AcessoNegado(MENSAGEM_ATENDIMENTOS_SO_SECRETARIA_E_PSICOLOGO)
        self._buscar_paciente_ou_404(paciente_id)

        cfg = modulo_config.config
        meses = _ultimos_meses(hoje(), QUANTIDADE_DE_MESES)
        de = datetime.combine(meses[-1], time(0), tzinfo=cfg.fuso)
        proximo = (meses[0] + timedelta(days=32)).replace(day=1)
        ate = datetime.combine(proximo, time(0), tzinfo=cfg.fuso)
        psicologo_id = usuario.id if usuario.perfil == "psicologo" else None

        contagem = {
            f"{mes:%Y-%m}": {"realizados": 0, "faltas": 0, "cancelados": 0} for mes in meses
        }
        campo = {"realizado": "realizados", "falta": "faltas", "cancelado": "cancelados"}
        for linha in self.agendamentos.contar_por_mes_do_paciente(
            paciente_id, psicologo_id, de, ate, cfg.fuso_horario
        ):
            if linha["mes"] in contagem:
                contagem[linha["mes"]][campo[linha["status"]]] += linha["total"]
        return [{"mes": mes, **valores} for mes, valores in contagem.items()]

    def criar(self, dados: PacienteCriar) -> Linha:
        self.exigir_autenticacao()
        if e_menor_de_idade(dados.data_nascimento) and not dados.responsaveis:
            raise RegraViolada(MENSAGEM_MENOR_SEM_RESPONSAVEL)

        paciente = self.pacientes.inserir(dados.model_dump(include=set(CAMPOS_PACIENTE)))
        paciente_id = str(paciente["id"])
        self.registrar_auditoria("criar", ENTIDADE_PACIENTE, paciente_id)

        responsaveis = [
            self._inserir_responsavel(paciente_id, responsavel)
            for responsavel in dados.responsaveis
        ]
        return {**paciente, "responsaveis": responsaveis}

    def alterar(self, paciente_id: str, dados: PacienteAlterar) -> Linha:
        self.exigir_autenticacao()
        atual = self._bloquear_paciente_ou_404(paciente_id)
        if atual["atualizado_em"] != dados.atualizado_em:
            raise Conflito(MENSAGEM_PACIENTE_SIMULTANEO)

        enviados = dados.model_fields_set
        novo = {
            campo: getattr(dados, campo) if campo in enviados else atual[campo]
            for campo in CAMPOS_PACIENTE
        }

        if not contato_emergencia_coerente(
            novo["contato_emergencia_nome"], novo["contato_emergencia_telefone"]
        ):
            raise RegraViolada(MENSAGEM_CONTATO_EMERGENCIA)

        if (
            "data_nascimento" in enviados
            and e_menor_de_idade(novo["data_nascimento"])
            and self.responsaveis.contar_por_paciente(paciente_id) == 0
        ):
            raise RegraViolada(
                "Com essa data de nascimento o paciente fica menor de 18 anos, e ele não "
                "tem responsável legal. Cadastre um responsável antes de alterar a data."
            )

        alterado = self.pacientes.atualizar(paciente_id, dados.atualizado_em, novo)
        if alterado is None:
            raise Conflito(MENSAGEM_PACIENTE_SIMULTANEO)

        self.registrar_auditoria("editar", ENTIDADE_PACIENTE, paciente_id)
        return alterado

    def desativar(self, paciente_id: str) -> Linha:
        self.exigir_autenticacao()
        atual = self._bloquear_paciente_ou_404(paciente_id)
        if not atual["ativo"]:
            raise Conflito("Este paciente já está inativo.")

        abertos = self.agendamentos.contar_agendamentos_futuros_em_aberto(paciente_id)
        if abertos == 1:
            raise Conflito(
                "Este paciente tem 1 agendamento futuro em aberto. "
                "Cancele ou remarque esse atendimento antes de desativar o paciente."
            )
        if abertos > 1:
            raise Conflito(
                f"Este paciente tem {abertos} agendamentos futuros em aberto. "
                "Cancele ou remarque esses atendimentos antes de desativar o paciente."
            )

        alterado = self.pacientes.desativar(paciente_id, atual["atualizado_em"])
        if alterado is None:
            raise Conflito(MENSAGEM_PACIENTE_SIMULTANEO)
        self.registrar_auditoria("editar", ENTIDADE_PACIENTE, paciente_id)
        return alterado

    def reativar(self, paciente_id: str) -> Linha:
        self.exigir_autenticacao()
        atual = self._bloquear_paciente_ou_404(paciente_id)
        if atual["ativo"]:
            raise Conflito("Este paciente já está ativo.")

        alterado = self.pacientes.reativar(paciente_id, atual["atualizado_em"])
        if alterado is None:
            raise Conflito(MENSAGEM_PACIENTE_SIMULTANEO)
        self.registrar_auditoria("editar", ENTIDADE_PACIENTE, paciente_id)
        return alterado

    # ------------------------------------------------------------------
    # Responsável legal
    # ------------------------------------------------------------------

    def listar_responsaveis(self, paciente_id: str) -> list[Linha]:
        self.exigir_autenticacao()
        self._buscar_paciente_ou_404(paciente_id)
        return self.responsaveis.listar_por_paciente(paciente_id)

    def criar_responsavel(self, paciente_id: str, dados: ResponsavelCriar) -> Linha:
        self.exigir_autenticacao()
        self._buscar_paciente_ou_404(paciente_id)
        return self._inserir_responsavel(paciente_id, dados)

    def alterar_responsavel(self, responsavel_id: str, dados: ResponsavelAlterar) -> Linha:
        self.exigir_autenticacao()
        atual = self._buscar_responsavel_ou_404(responsavel_id)
        if atual["atualizado_em"] != dados.atualizado_em:
            raise Conflito(MENSAGEM_RESPONSAVEL_SIMULTANEO)

        enviados = dados.model_fields_set
        novo = {
            campo: getattr(dados, campo) if campo in enviados else atual[campo]
            for campo in CAMPOS_RESPONSAVEL
        }
        alterado = self.responsaveis.atualizar(responsavel_id, dados.atualizado_em, novo)
        if alterado is None:
            raise Conflito(MENSAGEM_RESPONSAVEL_SIMULTANEO)

        self.registrar_auditoria("editar", ENTIDADE_RESPONSAVEL, responsavel_id)
        return alterado

    def excluir_responsavel(self, responsavel_id: str) -> None:
        self.exigir_autenticacao()
        responsavel = self._buscar_responsavel_ou_404(responsavel_id)
        paciente_id = str(responsavel["paciente_id"])
        # O bloqueio vem antes da contagem: é ele que impede duas exclusões
        # simultâneas de deixarem um menor sem nenhum responsável.
        paciente = self._bloquear_paciente_ou_404(paciente_id)

        if (
            e_menor_de_idade(paciente["data_nascimento"])
            and self.responsaveis.contar_por_paciente(paciente_id) <= 1
        ):
            raise Conflito(
                "Este é o único responsável legal de um paciente menor de 18 anos. "
                "Cadastre outro responsável antes de excluir este."
            )

        if self.responsaveis.excluir(responsavel_id) == 0:
            raise NaoEncontrado("Responsável legal não encontrado.")
        self.registrar_auditoria("excluir", ENTIDADE_RESPONSAVEL, responsavel_id)

    # ------------------------------------------------------------------
    # Apoio
    # ------------------------------------------------------------------

    def _buscar_paciente_ou_404(self, paciente_id: str) -> Linha:
        paciente = self.pacientes.buscar_por_id(paciente_id)
        if paciente is None:
            raise NaoEncontrado("Paciente não encontrado.")
        return paciente

    def _bloquear_paciente_ou_404(self, paciente_id: str) -> Linha:
        """Lê o paciente e bloqueia a linha até o fim da transação."""
        paciente = self.pacientes.buscar_por_id_para_atualizar(paciente_id)
        if paciente is None:
            raise NaoEncontrado("Paciente não encontrado.")
        return paciente

    def _buscar_responsavel_ou_404(self, responsavel_id: str) -> Linha:
        responsavel = self.responsaveis.buscar_por_id(responsavel_id)
        if responsavel is None:
            raise NaoEncontrado("Responsável legal não encontrado.")
        return responsavel

    def _inserir_responsavel(self, paciente_id: str, dados: ResponsavelCriar) -> Linha:
        criado = self.responsaveis.inserir(paciente_id, dados.model_dump())
        self.registrar_auditoria("criar", ENTIDADE_RESPONSAVEL, str(criado["id"]))
        return criado


def _ultimos_meses(dia: date, quantidade: int) -> list[date]:
    """O primeiro dia de cada mês, do mês de `dia` para trás."""
    meses = [dia.replace(day=1)]
    while len(meses) < quantidade:
        meses.append((meses[-1] - timedelta(days=1)).replace(day=1))
    return meses
