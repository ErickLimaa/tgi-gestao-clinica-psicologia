"""Regras de negócio da agenda.

- Leitura: qualquer usuário autenticado. Horário e nome do paciente são dados
  cadastrais, não clínicos (D-E5-2).
- Escrita: a secretária, o administrador e o psicólogo com acesso
  administrativo mexem na agenda de qualquer psicólogo, inclusive trocando o
  psicólogo do agendamento (D-E6-5 e D-E6-7). O psicólogo sem acesso
  administrativo mexe só na própria agenda.
- Marcar realizado, falta e cancelamento pelo paciente é decisão clínica,
  exclusiva do psicólogo do atendimento, com ou sem acesso administrativo
  (V2). Acesso administrativo dá poder administrativo, nunca clínico.
- O agendamento precisa caber inteiro num bloco da grade do psicólogo, no
  horário local (D-E6-1), e não pode começar no passado (D-E6-4).
- A sobreposição é garantida pelo EXCLUDE do banco. Só a série recorrente
  checa antes, para listar todas as datas com problema (D-E6-2).
- Toda escrita grava auditoria na mesma transação.
- Realizado cria a cobrança (D-E8-1). Falta e cancelamento pelo paciente criam
  a cobrança quando o psicólogo decide cobrar; sem cobrança, a decisão é
  definitiva (V1). Status, cobrança e as duas auditorias ficam na mesma
  transação: se a cobrança falhar, o status não muda.

Este serviço usa os repositórios de pacientes, usuários, configuração,
prontuário e cobrança, nunca os serviços desses módulos. Um módulo importa o
repositório de outro, e assim não há import circular. A regra do valor da
cobrança vem de financeiro/regras.py, a mesma usada pelo financeiro.
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from uuid import uuid4

from app import config as modulo_config
from app.base.repositorio import Linha
from app.base.servico import ServicoBase, UsuarioLogado
from app.erros import AcessoNegado, Conflito, NaoEncontrado, RegraViolada
from app.modulos.agenda.horarios_livres import intervalos_livres
from app.modulos.agenda.recorrencia import colisoes_entre_si, gerar_ocorrencias
from app.modulos.agenda.repositorio import RepositorioAgendamento
from app.modulos.agenda.schemas import (
    MENSAGEM_FIM_ANTES_DO_INICIO,
    AgendamentoAlterar,
    AgendamentoCriar,
    SerieCriar,
)
from app.modulos.clinico.repositorio import RepositorioProntuario
from app.modulos.configuracao.repositorio import (
    RepositorioConfiguracaoAtendimento,
    RepositorioHorarioAtendimento,
)
from app.modulos.financeiro.regras import valor_da_cobranca
from app.modulos.financeiro.repositorio import RepositorioCobranca
from app.modulos.pacientes.repositorio import RepositorioPaciente
from app.modulos.usuarios.repositorio import RepositorioUsuario
from app.tempo import no_fuso_da_clinica

ENTIDADE = "agendamento"

STATUS_FINAIS = ("realizado", "falta", "cancelado")

DIAS_DA_SEMANA = {
    1: "segunda-feira",
    2: "terça-feira",
    3: "quarta-feira",
    4: "quinta-feira",
    5: "sexta-feira",
    6: "sábado",
    7: "domingo",
}

DESCRICAO_STATUS_FINAL = {
    "realizado": "realizado",
    "falta": "marcado como falta",
    "cancelado": "cancelado",
}

MENSAGEM_SIMULTANEO = (
    "Este agendamento foi alterado por outra pessoa enquanto você editava. "
    "Carregue os dados de novo e repita a alteração."
)

MOTIVO_PASSADO = "A data já passou."
MOTIVO_OCUPADO = "Horário já ocupado na agenda do psicólogo."
MOTIVO_COLIDE_NA_SERIE = "Horário se sobrepõe a outra data da própria série."


def agora() -> datetime:
    return datetime.now(timezone.utc)


def _descrever_periodo(inicio: datetime, fim: datetime) -> str:
    """Ex.: segunda-feira, 12/10/2026, das 09:00 às 10:00, no horário da clínica."""
    fuso = modulo_config.config.fuso
    inicio_local, fim_local = inicio.astimezone(fuso), fim.astimezone(fuso)
    return (
        f"{DIAS_DA_SEMANA[inicio_local.isoweekday()]}, {inicio_local:%d/%m/%Y}, "
        f"das {inicio_local:%H:%M} às {fim_local:%H:%M}"
    )


def motivo_fora_da_grade(blocos: list[Linha], inicio: datetime, fim: datetime) -> str | None:
    """Confere se o período cabe inteiro num único bloco da grade (D-E6-1).

    A comparação é no horário local da clínica. Devolve o motivo da recusa,
    ou None se o período cabe.
    """
    fuso = modulo_config.config.fuso
    inicio_local, fim_local = inicio.astimezone(fuso), fim.astimezone(fuso)
    if inicio_local.date() != fim_local.date():
        return "O atendimento precisa começar e terminar no mesmo dia."

    dia = inicio_local.isoweekday()
    for bloco in blocos:
        if (
            bloco["dia_semana"] == dia
            and bloco["hora_inicio"] <= inicio_local.time()
            and bloco["hora_fim"] >= fim_local.time()
        ):
            return None
    return (
        "Fora da grade de atendimento do psicólogo: "
        f"{_descrever_periodo(inicio, fim)}."
    )


def _se_sobrepoem(inicio_a, fim_a, inicio_b, fim_b) -> bool:
    """Intervalos [inicio, fim): encostar no fim do outro não é sobreposição."""
    return inicio_a < fim_b and inicio_b < fim_a


def _mais_minutos(inicio: datetime, minutos: int) -> datetime:
    """Soma em tempo absoluto: uma sessão de 60 minutos dura 60 minutos, com qualquer fuso."""
    return inicio.astimezone(timezone.utc) + timedelta(minutes=minutos)


class ServicoAgenda(ServicoBase):
    def __init__(self, conexao, usuario_logado=None, ip=None, origem="interface") -> None:
        super().__init__(conexao, usuario_logado, ip, origem)
        self.agendamentos = RepositorioAgendamento(conexao)
        self.pacientes = RepositorioPaciente(conexao)
        self.usuarios = RepositorioUsuario(conexao)
        self.configuracoes = RepositorioConfiguracaoAtendimento(conexao)
        self.horarios = RepositorioHorarioAtendimento(conexao)
        self.prontuarios = RepositorioProntuario(conexao)
        self.cobrancas = RepositorioCobranca(conexao)

    # ------------------------------------------------------------------
    # Leitura
    # ------------------------------------------------------------------

    def listar(
        self,
        *,
        psicologo_id: str | None = None,
        paciente_id: str | None = None,
        status: str | None = None,
        de: datetime | None = None,
        ate: datetime | None = None,
        sem_sessao: bool = False,
    ) -> list[Linha]:
        """Período semiaberto: inicio >= de e inicio < ate (D-E6-8).

        O sessao_id e o filtro sem_sessao valem só para os agendamentos do
        psicólogo logado (F4); para os outros perfis, sessao_id é sempre nulo, e
        sem_sessao não traz nada.
        """
        usuario = self.exigir_autenticacao()
        return self.agendamentos.listar(
            psicologo_id=psicologo_id,
            paciente_id=paciente_id,
            status=status,
            de=no_fuso_da_clinica(de),
            ate=no_fuso_da_clinica(ate),
            psicologo_logado_id=usuario.id if usuario.e_psicologo else None,
            sem_sessao=sem_sessao,
        )

    def obter(self, agendamento_id: str) -> Linha:
        self.exigir_autenticacao()
        return self._buscar_ou_404(agendamento_id)

    def horarios_livres(self, psicologo_id: str, dia: date) -> list[dict]:
        """Intervalos livres do psicólogo no dia, no fuso da clínica (F3.1).

        As mesmas leituras e o mesmo cálculo da função horarios_livres da IA:
        a grade, menos os agendamentos não cancelados (a falta ocupa), menos o
        que já passou. Leitura para qualquer usuário logado, como a grade
        (D-E4-4). Nenhum dado de paciente sai daqui.
        """
        self.exigir_autenticacao()
        psicologo = self.usuarios.buscar_por_id(psicologo_id)
        if psicologo is None:
            raise NaoEncontrado("Usuário não encontrado.")
        if psicologo["perfil"] != "psicologo":
            raise RegraViolada("Horários livres só existem para usuários com perfil psicólogo.")

        fuso = modulo_config.config.fuso
        # O dia inteiro no fuso da clínica, em intervalo semiaberto (D-E6-8)
        de = datetime.combine(dia, time(0), tzinfo=fuso)
        ate = datetime.combine(dia + timedelta(days=1), time(0), tzinfo=fuso)
        ocupados = [
            (linha["inicio"], linha["fim"])
            for linha in self.agendamentos.ocupados_no_periodo(psicologo_id, de, ate)
        ]
        livres = intervalos_livres(
            self.horarios.listar_por_psicologo(psicologo_id), ocupados, dia, dia, agora(), fuso
        )
        return [
            {"inicio": inicio.astimezone(fuso), "fim": fim.astimezone(fuso)} for inicio, fim in livres
        ]

    # ------------------------------------------------------------------
    # Criação
    # ------------------------------------------------------------------

    def criar(self, dados: AgendamentoCriar) -> Linha:
        psicologo_id, paciente_id = str(dados.psicologo_id), str(dados.paciente_id)
        self._exigir_escrita_na_agenda(psicologo_id)
        self._bloquear_paciente_ativo(paciente_id)
        self._bloquear_psicologo_ativo(psicologo_id)

        fim = dados.fim or self._fim_pela_configuracao(psicologo_id, dados.inicio)
        self._recusar_passado(dados.inicio)
        self._recusar_fora_da_grade(psicologo_id, dados.inicio, fim)

        # Sem checagem prévia de sobreposição: o EXCLUDE do banco recusa, e o
        # erro é traduzido em 409.
        criado = self.agendamentos.inserir(
            paciente_id=paciente_id,
            psicologo_id=psicologo_id,
            inicio=dados.inicio,
            fim=fim,
            modalidade=dados.modalidade,
        )
        self.registrar_auditoria("criar", ENTIDADE, str(criado["id"]))
        return criado

    def criar_serie(self, dados: SerieCriar) -> list[Linha]:
        """Série semanal ou quinzenal, tudo ou nada (V12 e D-E6-2)."""
        psicologo_id, paciente_id = str(dados.psicologo_id), str(dados.paciente_id)
        self._exigir_escrita_na_agenda(psicologo_id)
        self._bloquear_paciente_ativo(paciente_id)
        self._bloquear_psicologo_ativo(psicologo_id)

        fim = dados.fim or self._fim_pela_configuracao(psicologo_id, dados.inicio)
        ocorrencias = gerar_ocorrencias(
            dados.inicio, fim, dados.frequencia, dados.data_final, modulo_config.config.fuso
        )
        if not ocorrencias:
            raise RegraViolada(
                "A data final deve ser igual ou posterior à data do primeiro atendimento."
            )

        problemas = self._problemas_da_serie(psicologo_id, ocorrencias)
        if problemas:
            quantidade = (
                "1 data tem problema" if len(problemas) == 1
                else f"{len(problemas)} datas têm problema"
            )
            raise RegraViolada(
                f"A série não foi criada: {quantidade}. Nenhum agendamento foi gravado.",
                extras={"ocorrencias": problemas},
            )

        # O EXCLUDE continua sendo a garantia final. Se, apesar da checagem,
        # um INSERT falhar por corrida, o erro é traduzido e a transação
        # inteira é desfeita, sem deixar a série pela metade.
        grupo = str(uuid4())
        criados = []
        for inicio, fim_ocorrencia in ocorrencias:
            criado = self.agendamentos.inserir(
                paciente_id=paciente_id,
                psicologo_id=psicologo_id,
                inicio=inicio,
                fim=fim_ocorrencia,
                modalidade=dados.modalidade,
                grupo_recorrencia_id=grupo,
            )
            self.registrar_auditoria("criar", ENTIDADE, str(criado["id"]))
            criados.append(criado)
        return criados

    # ------------------------------------------------------------------
    # Edição
    # ------------------------------------------------------------------

    def alterar(self, agendamento_id: str, dados: AgendamentoAlterar) -> tuple[Linha, str]:
        """Devolve o agendamento alterado e o psicólogo que ele tinha antes.

        O psicólogo anterior serve à sincronização com o Google: numa troca, o
        evento sai da agenda dele, e o modelo não guarda em qual agenda está.
        """
        self.exigir_autenticacao()
        atual = self._buscar_ou_404(agendamento_id)
        self._exigir_escrita_na_agenda(str(atual["psicologo_id"]))
        self._recusar_estado_final(atual)
        if atual["atualizado_em"] != dados.atualizado_em:
            raise Conflito(MENSAGEM_SIMULTANEO)

        enviados = dados.model_fields_set
        novo = {
            campo: getattr(dados, campo) if campo in enviados else atual[campo]
            for campo in ("paciente_id", "psicologo_id", "inicio", "fim", "modalidade")
        }
        novo["paciente_id"] = str(novo["paciente_id"])
        novo["psicologo_id"] = str(novo["psicologo_id"])
        if "inicio" in enviados and "fim" not in enviados:
            # Remarcação: o fim acompanha o início, mantendo a duração atual
            novo["fim"] = novo["inicio"] + (atual["fim"] - atual["inicio"])
        if novo["fim"] <= novo["inicio"]:
            raise RegraViolada(MENSAGEM_FIM_ANTES_DO_INICIO)

        troca_psicologo = novo["psicologo_id"] != str(atual["psicologo_id"])
        troca_paciente = novo["paciente_id"] != str(atual["paciente_id"])
        muda_horario = novo["inicio"] != atual["inicio"] or novo["fim"] != atual["fim"]

        if troca_psicologo and not self._gere_qualquer_agenda():
            raise AcessoNegado(
                "Só a secretária, o administrador ou quem tem acesso administrativo "
                "pode trocar o psicólogo de um agendamento."
            )

        # Os mesmos bloqueios da criação. O paciente é conferido também quando
        # só o horário muda: um agendamento passado em aberto de um paciente já
        # desativado não pode ser remarcado para o futuro.
        if troca_paciente or muda_horario:
            self._bloquear_paciente_ativo(novo["paciente_id"])
        if troca_psicologo or muda_horario:
            self._bloquear_psicologo_ativo(novo["psicologo_id"])
            if novo["inicio"] != atual["inicio"]:
                self._recusar_passado(novo["inicio"])
            self._recusar_fora_da_grade(novo["psicologo_id"], novo["inicio"], novo["fim"])

        # A sobreposição, de novo, fica com o EXCLUDE do banco
        alterado = self.agendamentos.atualizar(agendamento_id, dados.atualizado_em, **novo)
        if alterado is None:
            raise Conflito(MENSAGEM_SIMULTANEO)
        self.registrar_auditoria("editar", ENTIDADE, agendamento_id)
        return alterado, str(atual["psicologo_id"])

    # ------------------------------------------------------------------
    # Transições de status (V8)
    # ------------------------------------------------------------------

    def confirmar(self, agendamento_id: str) -> Linha:
        self.exigir_autenticacao()
        atual = self._bloquear_ou_404(agendamento_id)
        self._exigir_escrita_na_agenda(str(atual["psicologo_id"]))
        self._recusar_estado_final(atual)
        if atual["status"] == "confirmado":
            raise Conflito("Este agendamento já está confirmado.")
        return self._mudar_status(agendamento_id, "confirmado")

    def cancelar(
        self,
        agendamento_id: str,
        origem: str,
        *,
        cobrar: bool | None = None,
        valor: Decimal | None = None,
        data_vencimento: date | None = None,
    ) -> Linha:
        """Pelo paciente, com a decisão de cobrança (V1). Pelo profissional, nunca cobra.

        O schema já garante que `cobrar` vem só, e sempre, no cancelamento pelo paciente.
        """
        self.exigir_autenticacao()
        atual = self._bloquear_ou_404(agendamento_id)
        if origem == "paciente":
            self._exigir_psicologo_do_atendimento(atual)
        else:
            self._exigir_escrita_na_agenda(str(atual["psicologo_id"]))
        self._recusar_estado_final(atual)
        valor_cobrado = self._valor_cobrado(atual, valor) if cobrar else None

        cancelado = self.agendamentos.cancelar(agendamento_id, origem)
        if cancelado is None:
            raise Conflito(MENSAGEM_SIMULTANEO)
        self.registrar_auditoria("editar", ENTIDADE, agendamento_id)
        return self._com_cobranca(cancelado, valor_cobrado, data_vencimento)

    def marcar_realizado(
        self,
        agendamento_id: str,
        *,
        valor: Decimal | None = None,
        data_vencimento: date | None = None,
    ) -> Linha:
        self.exigir_autenticacao()
        atual = self._bloquear_ou_404(agendamento_id)
        self._exigir_psicologo_do_atendimento(atual)
        self._recusar_estado_final(atual)
        self._recusar_antes_do_inicio(atual, "realizado")
        # V4. FOR SHARE: conflita com o FOR UPDATE do encerramento do prontuário.
        # Se o encerramento chegou antes, esta leitura espera e vê "encerrado";
        # um atendimento nunca é marcado realizado depois do encerramento.
        # Sem prontuário, não há o que bloquear, e a marcação é permitida.
        prontuario = self.prontuarios.buscar_por_paciente_compartilhado(str(atual["paciente_id"]))
        if prontuario is not None and prontuario["situacao"] == "encerrado":
            raise RegraViolada(
                "O prontuário deste paciente está encerrado. "
                "Não é possível marcar o atendimento como realizado."
            )
        # D-E8-1: o atendimento realizado sempre gera cobrança
        valor_cobrado = self._valor_cobrado(atual, valor)
        realizado = self._mudar_status(agendamento_id, "realizado")
        return self._com_cobranca(realizado, valor_cobrado, data_vencimento)

    def marcar_falta(
        self,
        agendamento_id: str,
        *,
        cobrar: bool,
        valor: Decimal | None = None,
        data_vencimento: date | None = None,
    ) -> Linha:
        """Com cobrar falso, nenhuma cobrança é criada, nem depois (V1)."""
        self.exigir_autenticacao()
        atual = self._bloquear_ou_404(agendamento_id)
        self._exigir_psicologo_do_atendimento(atual)
        self._recusar_estado_final(atual)
        self._recusar_antes_do_inicio(atual, "falta")
        valor_cobrado = self._valor_cobrado(atual, valor) if cobrar else None
        com_falta = self._mudar_status(agendamento_id, "falta")
        return self._com_cobranca(com_falta, valor_cobrado, data_vencimento)

    # ------------------------------------------------------------------
    # Permissões
    # ------------------------------------------------------------------

    def _gere_qualquer_agenda(self) -> bool:
        """Secretária, administrador ou quem tem acesso administrativo (D-E6-5 e D-E6-7)."""
        usuario = self.exigir_autenticacao()
        return usuario.perfil in ("secretaria", "administrador") or usuario.acesso_administrativo

    def _exigir_escrita_na_agenda(self, psicologo_id: str) -> UsuarioLogado:
        """Criar, editar, confirmar e cancelar pelo profissional."""
        usuario = self.exigir_autenticacao()
        if self._gere_qualquer_agenda():
            return usuario
        if usuario.e_psicologo and usuario.id == str(psicologo_id):
            return usuario
        raise AcessoNegado("Você só pode mexer na sua própria agenda.")

    def _exigir_psicologo_do_atendimento(self, agendamento: Linha) -> UsuarioLogado:
        """Decisões clínicas (V2): o acesso administrativo não vale aqui."""
        usuario = self.exigir_autenticacao()
        if usuario.e_psicologo and usuario.id == str(agendamento["psicologo_id"]):
            return usuario
        raise AcessoNegado(
            "Só o psicólogo do atendimento pode marcar realizado, falta "
            "ou cancelamento pelo paciente."
        )

    # ------------------------------------------------------------------
    # Apoio
    # ------------------------------------------------------------------

    def _buscar_ou_404(self, agendamento_id: str) -> Linha:
        agendamento = self.agendamentos.buscar_por_id(agendamento_id)
        if agendamento is None:
            raise NaoEncontrado("Agendamento não encontrado.")
        return agendamento

    def _bloquear_ou_404(self, agendamento_id: str) -> Linha:
        """Lê o agendamento e bloqueia a linha até o fim da transação."""
        agendamento = self.agendamentos.buscar_por_id_para_atualizar(agendamento_id)
        if agendamento is None:
            raise NaoEncontrado("Agendamento não encontrado.")
        return agendamento

    def _bloquear_paciente_ativo(self, paciente_id: str) -> Linha:
        """Lê o paciente com FOR SHARE e exige que esteja ativo.

        A desativação bloqueia o paciente com FOR UPDATE, que conflita com o
        FOR SHARE: ou este agendamento espera a desativação terminar e então
        vê o paciente inativo, ou a desativação espera este agendamento e
        depois o conta. Várias criações para o mesmo paciente não se bloqueiam.
        """
        paciente = self.pacientes.buscar_por_id_compartilhado(paciente_id)
        if paciente is None:
            raise NaoEncontrado("Paciente não encontrado.")
        if not paciente["ativo"]:
            raise RegraViolada("Este paciente está inativo. Reative o cadastro antes de agendar.")
        return paciente

    def _bloquear_psicologo_ativo(self, psicologo_id: str) -> Linha:
        """Lê o psicólogo com FOR SHARE e exige perfil psicólogo e cadastro ativo.

        As escritas na grade (Etapa 4) bloqueiam a linha do psicólogo com FOR
        UPDATE. Com o FOR SHARE aqui, a grade não muda no meio da checagem.
        """
        psicologo = self.usuarios.buscar_por_id_compartilhado(psicologo_id)
        if psicologo is None:
            raise NaoEncontrado("Psicólogo não encontrado.")
        if psicologo["perfil"] != "psicologo":
            raise RegraViolada("O usuário escolhido não tem perfil de psicólogo.")
        if not psicologo["ativo"]:
            raise RegraViolada("Este psicólogo está inativo e não pode receber agendamentos.")
        return psicologo

    def _fim_pela_configuracao(self, psicologo_id: str, inicio: datetime) -> datetime:
        configuracao = self.configuracoes.buscar_por_psicologo(psicologo_id)
        if configuracao is None:
            raise RegraViolada(
                "Este psicólogo ainda não tem configuração de atendimento. "
                "Informe o horário de término ou cadastre a configuração."
            )
        return _mais_minutos(inicio, configuracao["duracao_sessao_minutos"])

    def _recusar_passado(self, inicio: datetime) -> None:
        """D-E6-4: não se cria nem se remarca para um início no passado."""
        if inicio < agora():
            raise RegraViolada("Não é possível agendar para um horário que já passou.")

    def _recusar_antes_do_inicio(self, agendamento: Linha, marcacao: str) -> None:
        """D-E6-4: realizado e falta só depois do horário de início."""
        if agora() < agendamento["inicio"]:
            raise RegraViolada(
                f"Só é possível marcar {marcacao} depois do horário de início do atendimento."
            )

    def _recusar_fora_da_grade(self, psicologo_id: str, inicio: datetime, fim: datetime) -> None:
        motivo = motivo_fora_da_grade(self.horarios.listar_por_psicologo(psicologo_id), inicio, fim)
        if motivo is not None:
            raise RegraViolada(motivo)

    def _recusar_estado_final(self, agendamento: Linha) -> None:
        """V8: realizado, falta e cancelado são finais."""
        status = agendamento["status"]
        if status in STATUS_FINAIS:
            raise Conflito(
                f"Este agendamento já foi {DESCRICAO_STATUS_FINAL[status]} "
                "e não pode mais ser alterado."
            )

    def _valor_cobrado(self, agendamento: Linha, informado: Decimal | None) -> Decimal:
        """O valor informado, senão o acordado do paciente, senão 422 (D-E8-1).

        Conferido antes de mudar o status, para recusar sem gravar nada.
        """
        paciente = self.pacientes.buscar_por_id(str(agendamento["paciente_id"]))
        return valor_da_cobranca(informado, paciente["valor_sessao_acordado"])

    def _com_cobranca(
        self, agendamento: Linha, valor: Decimal | None, data_vencimento: date | None
    ) -> Linha:
        """Cria a cobrança na mesma transação da transição, quando há valor a cobrar.

        Se a gravação falhar (por exemplo, o agendamento já tem cobrança), o
        erro desfaz a transação inteira, e o status não muda. A auditoria da
        cobrança é a segunda linha da transição, depois do editar do agendamento.
        """
        if valor is None:
            return agendamento
        cobranca = self.cobrancas.inserir(
            agendamento_id=str(agendamento["id"]), valor=valor, data_vencimento=data_vencimento
        )
        self.registrar_auditoria("criar", "cobranca", str(cobranca["id"]))
        return {**agendamento, "cobranca_id": cobranca["id"]}

    def _mudar_status(self, agendamento_id: str, status: str) -> Linha:
        alterado = self.agendamentos.alterar_status(agendamento_id, status)
        if alterado is None:
            raise Conflito(MENSAGEM_SIMULTANEO)
        self.registrar_auditoria("editar", ENTIDADE, agendamento_id)
        return alterado

    def _problemas_da_serie(self, psicologo_id: str, ocorrencias) -> list[dict]:
        """Cada data com problema e o motivo, para a resposta da série recusada.

        Única checagem prévia de sobreposição do sistema: sem ela, o EXCLUDE
        recusaria na primeira colisão, e não daria para listar todas.
        """
        blocos = self.horarios.listar_por_psicologo(psicologo_id)
        ocupados = self.agendamentos.ocupados_no_periodo(
            psicologo_id, ocorrencias[0][0], ocorrencias[-1][1]
        )
        colidem_na_serie = colisoes_entre_si(ocorrencias)
        momento = agora()

        problemas = []
        for indice, (inicio, fim) in enumerate(ocorrencias):
            motivos = []
            if inicio < momento:
                motivos.append(MOTIVO_PASSADO)
            fora_da_grade = motivo_fora_da_grade(blocos, inicio, fim)
            if fora_da_grade is not None:
                motivos.append(fora_da_grade)
            if any(_se_sobrepoem(inicio, fim, o["inicio"], o["fim"]) for o in ocupados):
                motivos.append(MOTIVO_OCUPADO)
            if indice in colidem_na_serie:
                motivos.append(MOTIVO_COLIDE_NA_SERIE)
            if motivos:
                problemas.append({"inicio": inicio, "motivo": " ".join(motivos)})
        return problemas
