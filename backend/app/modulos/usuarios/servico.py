"""Regras de negócio dos usuários.

- Gestão de usuários exige acesso administrativo.
- A lista de psicólogos ativos, só com id e nome, serve a qualquer usuário
  logado, para a secretária escolher a agenda (DF3-7).
- Psicólogo exige CRP, e os demais perfis não podem ter CRP.
- Perfil administrador exige acesso administrativo. Todo psicólogo também tem
  acesso administrativo (F6, migração 003): o backend grava true ao criar ou
  mudar alguém para psicólogo.
- Só o perfil administrador cria usuários desse perfil, dá esse perfil a alguém
  e edita, desativa, reativa ou redefine a senha de um administrador (F6). Os demais,
  mesmo com acesso administrativo, recebem 403.
- Ninguém é excluído: existe desativar e reativar.
- Ninguém desativa a si mesmo nem remove o próprio acesso administrativo,
  para o sistema não ficar sem administrador.
- Senha provisória (DF6-3): a senha definida pelo administrador, na criação
  ou na redefinição, é provisória, e a pessoa precisa trocá-la antes de usar
  o sistema. A troca da própria senha a torna definitiva. Enquanto a senha for
  provisória, a troca não pede a senha atual: o login recém-feito já a
  comprovou. Fora disso, a senha atual é obrigatória. O administrador não
  redefine a própria senha por esse caminho: usa a troca da própria senha.
- Toda alteração usa controle otimista por atualizado_em e grava auditoria
  na mesma transação.
- Todo psicólogo tem configuração de atendimento (D-E4-2): ela é criada junto
  com o usuário, ou quando alguém passa a ter esse perfil, e nunca é apagada.
"""

from __future__ import annotations

from app.base.repositorio import Linha
from app.base.servico import ServicoBase
from app.erros import AcessoNegado, Conflito, NaoAutenticado, NaoEncontrado, RegraViolada
from app.modulos.configuracao.servico import ServicoConfiguracao
from app.modulos.usuarios.repositorio import RepositorioUsuario
from app.modulos.usuarios.schemas import UsuarioAlterar, UsuarioCriar
from app.seguranca import senha

ENTIDADE = "usuario"

MENSAGEM_EDICAO_SIMULTANEA = (
    "Este usuário foi alterado por outra pessoa enquanto você editava. "
    "Carregue os dados de novo e repita a alteração."
)

MENSAGEM_SENHA_IGUAL_A_PROVISORIA = "A nova senha precisa ser diferente da senha provisória."
MENSAGEM_REDEFINIR_PROPRIA_SENHA = "Para trocar a própria senha, use Minha conta."
MENSAGEM_INFORME_SENHA_ATUAL = "Informe a senha atual."
MENSAGEM_SO_ADMINISTRADOR_ALTERA = "Só o perfil administrador pode alterar um usuário administrador."
MENSAGEM_SO_ADMINISTRADOR_CRIA = "Só o perfil administrador pode criar um usuário administrador."
MENSAGEM_SO_ADMINISTRADOR_PROMOVE = "Só o perfil administrador pode dar o perfil administrador a alguém."

PERFIL_ADMINISTRADOR = "administrador"


class ServicoUsuario(ServicoBase):
    def __init__(self, conexao, usuario_logado=None, ip=None, origem="interface") -> None:
        super().__init__(conexao, usuario_logado, ip, origem)
        self.repositorio = RepositorioUsuario(conexao)

    # ------------------------------------------------------------------
    # Próprio usuário
    # ------------------------------------------------------------------

    def obter_proprio(self) -> Linha:
        usuario = self.exigir_autenticacao()
        return self._buscar_ou_404(usuario.id)

    def trocar_propria_senha(self, senha_atual: str | None, senha_nova: str) -> None:
        usuario = self.exigir_autenticacao()
        registro = self.repositorio.buscar_com_hash_para_atualizar(usuario.id)
        if registro is None:
            raise NaoEncontrado("Usuário não encontrado.")

        if registro["senha_provisoria"]:
            # Primeiro acesso (DF6-3): o login recém-feito já comprovou a senha
            # provisória, e a senha atual não é pedida. A nova precisa ser de
            # fato nova, conferida contra o hash atual.
            mesma, _ = senha.conferir(registro["senha_hash"], senha_nova)
            if mesma:
                raise RegraViolada(MENSAGEM_SENHA_IGUAL_A_PROVISORIA)
        else:
            if not senha_atual:
                raise RegraViolada(
                    MENSAGEM_INFORME_SENHA_ATUAL,
                    {"erros": [{"campo": "senha_atual", "mensagem": MENSAGEM_INFORME_SENHA_ATUAL}]},
                )
            confere, _ = senha.conferir(registro["senha_hash"], senha_atual)
            if not confere:
                raise NaoAutenticado("A senha atual está incorreta.")

        # A pessoa escolheu a própria senha: deixa de ser provisória (DF6-3).
        self._gravar_senha(registro, senha_nova, senha_provisoria=False)

    def listar_psicologos(self) -> list[Linha]:
        """Psicólogos ativos, só com id e nome (DF3-7)."""
        self.exigir_autenticacao()
        return self.repositorio.listar_psicologos_ativos()

    # ------------------------------------------------------------------
    # Gestão (acesso administrativo)
    # ------------------------------------------------------------------

    def listar(self, ativo: bool | None = None, perfil: str | None = None) -> list[Linha]:
        self.exigir_acesso_administrativo()
        return self.repositorio.listar(ativo=ativo, perfil=perfil)

    def obter(self, usuario_id: str) -> Linha:
        self.exigir_acesso_administrativo()
        return self._buscar_ou_404(usuario_id)

    def criar(self, dados: UsuarioCriar) -> Linha:
        logado = self.exigir_acesso_administrativo()
        if dados.perfil == PERFIL_ADMINISTRADOR and logado.perfil != PERFIL_ADMINISTRADOR:
            raise AcessoNegado(MENSAGEM_SO_ADMINISTRADOR_CRIA)
        # Senha escolhida pelo administrador: a pessoa troca no primeiro acesso.
        return self._inserir(
            dados, acesso_administrativo=dados.acesso_administrativo, senha_provisoria=True
        )

    def alterar(self, usuario_id: str, dados: UsuarioAlterar) -> Linha:
        logado = self.exigir_acesso_administrativo()
        atual = self._buscar_ou_404(usuario_id)
        self._exigir_administrador_para(atual)

        enviados = dados.model_fields_set
        novo = {
            campo: getattr(dados, campo) if campo in enviados else atual[campo]
            for campo in ("nome", "email", "perfil", "crp", "acesso_administrativo")
        }
        if novo["perfil"] == PERFIL_ADMINISTRADOR and logado.perfil != PERFIL_ADMINISTRADOR:
            raise AcessoNegado(MENSAGEM_SO_ADMINISTRADOR_PROMOVE)
        if novo["perfil"] == "psicologo":
            # Todo psicólogo tem acesso administrativo (F6, migração 003).
            novo["acesso_administrativo"] = True

        if (
            str(atual["id"]) == logado.id
            and atual["acesso_administrativo"]
            and not novo["acesso_administrativo"]
        ):
            raise Conflito("Você não pode remover o próprio acesso administrativo.")

        self._validar_perfil(novo["perfil"], novo["crp"], novo["acesso_administrativo"])

        alterado = self.repositorio.atualizar_dados(usuario_id, dados.atualizado_em, **novo)
        if alterado is None:
            raise Conflito(MENSAGEM_EDICAO_SIMULTANEA)

        self.registrar_auditoria("editar", ENTIDADE, str(alterado["id"]))
        # Vale também para o psicólogo criado antes da Etapa 4, sem configuração.
        # Se ele deixa de ser psicólogo, a configuração é mantida.
        self._garantir_configuracao(alterado)
        return alterado

    def desativar(self, usuario_id: str) -> Linha:
        logado = self.exigir_acesso_administrativo()
        if str(usuario_id) == logado.id:
            raise Conflito("Você não pode desativar o próprio usuário.")
        return self._mudar_ativo(usuario_id, ativo=False, proteger_administrador=True)

    def reativar(self, usuario_id: str) -> Linha:
        self.exigir_acesso_administrativo()
        return self._mudar_ativo(usuario_id, ativo=True, proteger_administrador=True)

    def redefinir_senha(self, usuario_id: str, senha_nova: str) -> None:
        logado = self.exigir_acesso_administrativo()
        if str(usuario_id) == logado.id:
            # Senão o administrador marcaria a si mesmo com senha provisória.
            raise Conflito(MENSAGEM_REDEFINIR_PROPRIA_SENHA)
        registro = self.repositorio.buscar_por_id_para_atualizar(usuario_id)
        if registro is None:
            raise NaoEncontrado("Usuário não encontrado.")
        self._exigir_administrador_para(registro)
        # Senha escolhida pelo administrador: a pessoa troca no próximo acesso.
        self._gravar_senha(registro, senha_nova, senha_provisoria=True)

    # ------------------------------------------------------------------
    # Primeiro usuário (comando de terminal, regra V9)
    # ------------------------------------------------------------------

    def criar_primeiro_administrador(self, dados: UsuarioCriar) -> Linha:
        """Cria o primeiro usuário, sempre com acesso administrativo.

        Não há usuário logado: o próprio usuário criado aparece como autor
        na auditoria, já que não existe outro.
        """
        if self.repositorio.existe_administrativo():
            raise Conflito(
                "Já existe um usuário com acesso administrativo. Os próximos usuários "
                "devem ser criados pelo sistema, por quem tem esse acesso."
            )
        # Quem roda o comando digita a própria senha: ela não é provisória.
        return self._inserir(
            dados, acesso_administrativo=True, senha_provisoria=False, autor_e_o_criado=True
        )

    # ------------------------------------------------------------------
    # Apoio
    # ------------------------------------------------------------------

    def _exigir_administrador_para(self, alvo: Linha) -> None:
        """Usuário do perfil administrador só é mexido por outro administrador (F6)."""
        logado = self.exigir_autenticacao()
        if alvo["perfil"] == PERFIL_ADMINISTRADOR and logado.perfil != PERFIL_ADMINISTRADOR:
            raise AcessoNegado(MENSAGEM_SO_ADMINISTRADOR_ALTERA)

    def _buscar_ou_404(self, usuario_id: str) -> Linha:
        usuario = self.repositorio.buscar_por_id(usuario_id)
        if usuario is None:
            raise NaoEncontrado("Usuário não encontrado.")
        return usuario

    def _inserir(
        self,
        dados: UsuarioCriar,
        *,
        acesso_administrativo: bool,
        senha_provisoria: bool,
        autor_e_o_criado: bool = False,
    ) -> Linha:
        if dados.perfil == "psicologo":
            # Todo psicólogo tem acesso administrativo (F6, migração 003).
            acesso_administrativo = True
        self._validar_perfil(dados.perfil, dados.crp, acesso_administrativo)
        criado = self.repositorio.inserir(
            nome=dados.nome,
            email=dados.email,
            senha_hash=senha.gerar_hash(dados.senha),
            perfil=dados.perfil,
            acesso_administrativo=acesso_administrativo,
            crp=dados.crp,
            senha_provisoria=senha_provisoria,
        )
        criado_id = str(criado["id"])
        autor = criado_id if autor_e_o_criado else None
        self.registrar_auditoria("criar", ENTIDADE, criado_id, usuario_id=autor)
        self._garantir_configuracao(criado, autor=autor)
        return criado

    def _garantir_configuracao(self, usuario: Linha, *, autor: str | None = None) -> None:
        """Cria a configuração de atendimento do psicólogo, na mesma transação."""
        if usuario["perfil"] != "psicologo":
            return
        ServicoConfiguracao(
            self.conexao, self.usuario, self.ip, self.origem
        ).garantir_configuracao(str(usuario["id"]), usuario_id=autor)

    def _mudar_ativo(
        self, usuario_id: str, *, ativo: bool, proteger_administrador: bool = False
    ) -> Linha:
        atual = self.repositorio.buscar_por_id_para_atualizar(usuario_id)
        if atual is None:
            raise NaoEncontrado("Usuário não encontrado.")
        if proteger_administrador:
            self._exigir_administrador_para(atual)
        if atual["ativo"] == ativo:
            raise Conflito(
                "Este usuário já está ativo." if ativo else "Este usuário já está inativo."
            )

        alterado = self.repositorio.alterar_ativo(usuario_id, atual["atualizado_em"], ativo)
        if alterado is None:
            raise Conflito(MENSAGEM_EDICAO_SIMULTANEA)

        self.registrar_auditoria("editar", ENTIDADE, str(alterado["id"]))
        return alterado

    def _gravar_senha(self, registro: Linha, senha_nova: str, *, senha_provisoria: bool) -> None:
        """Grava o hash da senha nova no registro já bloqueado com FOR UPDATE."""
        alterado = self.repositorio.alterar_senha(
            str(registro["id"]),
            registro["atualizado_em"],
            senha.gerar_hash(senha_nova),
            senha_provisoria=senha_provisoria,
        )
        if alterado is None:
            raise Conflito(MENSAGEM_EDICAO_SIMULTANEA)
        self.registrar_auditoria("editar", ENTIDADE, str(alterado["id"]))

    @staticmethod
    def _validar_perfil(perfil: str, crp: str | None, acesso_administrativo: bool) -> None:
        if perfil == "psicologo" and crp is None:
            raise RegraViolada("O CRP é obrigatório para o perfil psicólogo.")
        if perfil != "psicologo" and crp is not None:
            raise RegraViolada("O CRP só pode ser informado para o perfil psicólogo.")
        if perfil == "administrador" and not acesso_administrativo:
            raise RegraViolada("O perfil administrador exige acesso administrativo.")

