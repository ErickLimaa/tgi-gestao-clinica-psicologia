"""Regras de negócio da configuração de atendimento e da grade de horários.

- Leitura: qualquer usuário autenticado (D-E4-4).
- Escrita: o próprio psicólogo, ou quem tem acesso administrativo (V6).
- O alvo precisa existir e ter perfil psicólogo, mesmo que esteja inativo.
- A configuração nasce junto com o psicólogo (D-E4-2). O PUT também cria,
  para os psicólogos anteriores a esta etapa, que ficaram sem configuração.
- Dois blocos do mesmo dia não podem se sobrepor. Blocos encostados são
  aceitos (D-E4-1).
- O bloco de horário é excluído de verdade (D-E4-3).
- Toda escrita grava auditoria na mesma transação.

Este serviço usa o RepositorioUsuario, e não o ServicoUsuario, porque é o
ServicoUsuario que chama este serviço ao criar um psicólogo. Assim a
dependência anda num sentido só e não há import circular.
"""

from __future__ import annotations

from app.base.repositorio import Linha
from app.base.servico import ServicoBase, UsuarioLogado
from app.erros import AcessoNegado, Conflito, NaoEncontrado, RegraViolada
from app.modulos.configuracao.repositorio import (
    RepositorioConfiguracaoAtendimento,
    RepositorioHorarioAtendimento,
)
from app.modulos.configuracao.schemas import (
    ConfiguracaoSubstituir,
    HorarioAlterar,
    HorarioCriar,
)
from app.modulos.usuarios.repositorio import RepositorioUsuario

ENTIDADE_CONFIGURACAO = "configuracao_atendimento"
ENTIDADE_HORARIO = "horario_atendimento"

# Valores com que a configuração nasce (D-E4-2)
CONFIGURACAO_INICIAL = {
    "duracao_sessao_minutos": 60,
    "antecedencia_cancelamento_horas": 3,
    "cobra_cancelamento_tardio": True,
    "cobra_falta": True,
}

MENSAGEM_CONFIGURACAO_SIMULTANEA = (
    "A configuração de atendimento foi alterada por outra pessoa enquanto você editava. "
    "Carregue os dados de novo e repita a alteração."
)

MENSAGEM_HORARIO_SIMULTANEO = (
    "Este bloco de horário foi alterado por outra pessoa enquanto você editava. "
    "Carregue a grade de novo e repita a alteração."
)


def _se_sobrepoem(inicio_a, fim_a, inicio_b, fim_b) -> bool:
    """Intervalos [inicio, fim): encostar no fim do outro não é sobreposição."""
    return inicio_a < fim_b and inicio_b < fim_a


def _hora(valor) -> str:
    return valor.strftime("%H:%M")


class ServicoConfiguracao(ServicoBase):
    def __init__(self, conexao, usuario_logado=None, ip=None, origem="interface") -> None:
        super().__init__(conexao, usuario_logado, ip, origem)
        self.usuarios = RepositorioUsuario(conexao)
        self.configuracoes = RepositorioConfiguracaoAtendimento(conexao)
        self.horarios = RepositorioHorarioAtendimento(conexao)

    # ------------------------------------------------------------------
    # Configuração de atendimento
    # ------------------------------------------------------------------

    def obter_configuracao(self, psicologo_id: str) -> Linha:
        self.exigir_autenticacao()
        self._carregar_psicologo(psicologo_id)
        configuracao = self.configuracoes.buscar_por_psicologo(psicologo_id)
        if configuracao is None:
            raise NaoEncontrado("Este psicólogo ainda não tem configuração de atendimento.")
        return configuracao

    def substituir_configuracao(self, psicologo_id: str, dados: ConfiguracaoSubstituir) -> Linha:
        self._exigir_escrita(psicologo_id)
        self._carregar_psicologo(psicologo_id)

        valores = dados.model_dump(exclude={"atualizado_em"})
        atual = self.configuracoes.buscar_por_psicologo(psicologo_id)

        if atual is None:
            # Psicólogo anterior à Etapa 4: o PUT cria a configuração. Duas
            # criações simultâneas são barradas pelo UNIQUE do banco (409).
            criada = self.configuracoes.inserir(psicologo_id, **valores)
            self.registrar_auditoria("criar", ENTIDADE_CONFIGURACAO, str(criada["id"]))
            return criada

        if dados.atualizado_em is None:
            raise Conflito(
                "Este psicólogo já tem configuração de atendimento. "
                "Carregue os dados de novo e repita a alteração."
            )

        alterada = self.configuracoes.substituir(str(atual["id"]), dados.atualizado_em, **valores)
        if alterada is None:
            raise Conflito(MENSAGEM_CONFIGURACAO_SIMULTANEA)

        self.registrar_auditoria("editar", ENTIDADE_CONFIGURACAO, str(alterada["id"]))
        return alterada

    def garantir_configuracao(self, psicologo_id: str, *, usuario_id: str | None = None) -> None:
        """Cria a configuração com os valores iniciais, se ainda não existir.

        Chamado pelo ServicoUsuario, na mesma transação, ao criar um psicólogo
        ou ao passar alguém para esse perfil. A permissão já foi conferida lá.
        O usuario_id só é informado pelo comando do primeiro usuário, em que
        o autor na auditoria é o próprio usuário criado.
        """
        if self.configuracoes.buscar_por_psicologo(psicologo_id) is not None:
            return
        criada = self.configuracoes.inserir(psicologo_id, **CONFIGURACAO_INICIAL)
        self.registrar_auditoria(
            "criar", ENTIDADE_CONFIGURACAO, str(criada["id"]), usuario_id=usuario_id
        )

    # ------------------------------------------------------------------
    # Grade de horários
    # ------------------------------------------------------------------

    def listar_horarios(self, psicologo_id: str) -> list[Linha]:
        self.exigir_autenticacao()
        self._carregar_psicologo(psicologo_id)
        return self.horarios.listar_por_psicologo(psicologo_id)

    def criar_horario(self, psicologo_id: str, dados: HorarioCriar) -> Linha:
        self._exigir_escrita(psicologo_id)
        self._carregar_psicologo(psicologo_id, bloquear=True)

        self._recusar_sobreposicao(psicologo_id, dados.dia_semana, dados.hora_inicio, dados.hora_fim)
        criado = self.horarios.inserir(
            psicologo_id,
            dia_semana=dados.dia_semana,
            hora_inicio=dados.hora_inicio,
            hora_fim=dados.hora_fim,
        )
        self.registrar_auditoria("criar", ENTIDADE_HORARIO, str(criado["id"]))
        return criado

    def alterar_horario(self, horario_id: str, dados: HorarioAlterar) -> Linha:
        self.exigir_autenticacao()
        atual = self._buscar_horario_ou_404(horario_id)
        psicologo_id = str(atual["psicologo_id"])
        self._exigir_escrita(psicologo_id)
        self._carregar_psicologo(psicologo_id, bloquear=True)

        if atual["atualizado_em"] != dados.atualizado_em:
            raise Conflito(MENSAGEM_HORARIO_SIMULTANEO)

        enviados = dados.model_fields_set
        novo = {
            campo: getattr(dados, campo) if campo in enviados else atual[campo]
            for campo in ("dia_semana", "hora_inicio", "hora_fim")
        }
        if novo["hora_fim"] <= novo["hora_inicio"]:
            raise RegraViolada("A hora final deve ser depois da hora inicial.")

        self._recusar_sobreposicao(
            psicologo_id, novo["dia_semana"], novo["hora_inicio"], novo["hora_fim"],
            ignorar_id=horario_id,
        )
        alterado = self.horarios.atualizar(horario_id, dados.atualizado_em, **novo)
        if alterado is None:
            raise Conflito(MENSAGEM_HORARIO_SIMULTANEO)

        self.registrar_auditoria("editar", ENTIDADE_HORARIO, str(alterado["id"]))
        return alterado

    def excluir_horario(self, horario_id: str) -> None:
        self.exigir_autenticacao()
        atual = self._buscar_horario_ou_404(horario_id)
        psicologo_id = str(atual["psicologo_id"])
        self._exigir_escrita(psicologo_id)
        self._carregar_psicologo(psicologo_id)

        if self.horarios.excluir(horario_id) == 0:
            raise NaoEncontrado("Bloco de horário não encontrado.")
        self.registrar_auditoria("excluir", ENTIDADE_HORARIO, horario_id)

    # ------------------------------------------------------------------
    # Apoio
    # ------------------------------------------------------------------

    def _exigir_escrita(self, psicologo_id: str) -> UsuarioLogado:
        """V6: o próprio psicólogo ou quem tem acesso administrativo."""
        usuario = self.exigir_autenticacao()
        if usuario.acesso_administrativo:
            return usuario
        if usuario.e_psicologo and usuario.id == str(psicologo_id):
            return usuario
        raise AcessoNegado(
            "Você só pode alterar a própria configuração e os próprios horários de atendimento."
        )

    def _carregar_psicologo(self, psicologo_id: str, *, bloquear: bool = False) -> Linha:
        """Confere que o usuário existe e é psicólogo. Não exige que esteja ativo.

        Com bloquear=True, a linha do psicólogo em usuario fica bloqueada até
        o fim da transação. É esse bloqueio que protege a checagem de
        sobreposição: o FOR UPDATE em horario_atendimento só alcança linhas
        que já existem, então não protege um dia ainda vazio nem a mudança de
        um bloco para outro dia. Bloqueando o psicólogo, as escritas na grade
        dele acontecem uma de cada vez.
        """
        if bloquear:
            usuario = self.usuarios.buscar_por_id_para_atualizar(psicologo_id)
        else:
            usuario = self.usuarios.buscar_por_id(psicologo_id)
        if usuario is None:
            raise NaoEncontrado("Usuário não encontrado.")
        if usuario["perfil"] != "psicologo":
            raise RegraViolada(
                "Configuração e horários de atendimento só existem para usuários com perfil psicólogo."
            )
        return usuario

    def _buscar_horario_ou_404(self, horario_id: str) -> Linha:
        horario = self.horarios.buscar_por_id(horario_id)
        if horario is None:
            raise NaoEncontrado("Bloco de horário não encontrado.")
        return horario

    def _recusar_sobreposicao(
        self, psicologo_id: str, dia_semana: int, hora_inicio, hora_fim, *, ignorar_id=None
    ) -> None:
        """Lê os blocos do dia com FOR UPDATE e recusa se houver interseção."""
        for bloco in self.horarios.blocos_do_dia_para_atualizar(psicologo_id, dia_semana):
            if ignorar_id is not None and str(bloco["id"]) == str(ignorar_id):
                continue
            if _se_sobrepoem(hora_inicio, hora_fim, bloco["hora_inicio"], bloco["hora_fim"]):
                raise Conflito(
                    "Este horário se sobrepõe a outro bloco de atendimento do mesmo dia, "
                    f"das {_hora(bloco['hora_inicio'])} às {_hora(bloco['hora_fim'])}."
                )
