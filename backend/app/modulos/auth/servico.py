"""Login.

E-mail inexistente, senha errada e usuário inativo recebem a mesma resposta,
para não confirmar quem tem conta no sistema. O sucesso grava ``login`` e a
falha grava ``login_falho`` na auditoria.
"""

from __future__ import annotations

from app.base.repositorio import Linha
from app.base.servico import ServicoBase
from app.erros import NaoAutenticado
from app.modulos.usuarios.repositorio import COLUNAS, RepositorioUsuario
from app.seguranca import senha
from app.seguranca.token import criar_token

ENTIDADE = "usuario"

MENSAGEM_LOGIN_INVALIDO = "E-mail ou senha inválidos."

_CAMPOS_PUBLICOS = tuple(campo.strip() for campo in COLUNAS.split(","))


class ServicoAutenticacao(ServicoBase):
    def __init__(self, conexao, usuario_logado=None, ip=None, origem="interface") -> None:
        super().__init__(conexao, usuario_logado, ip, origem)
        self.repositorio = RepositorioUsuario(conexao)

    def entrar(self, email: str, senha_informada: str) -> dict:
        """Confere as credenciais e devolve o token com os dados do usuário."""
        registro = self.repositorio.buscar_com_hash_por_email(email.strip().lower())

        if registro is None:
            # Segurança: tempo de resposta igual. Conferir uma senha com Argon2id
            # leva dezenas de milissegundos. Se o e-mail inexistente fosse recusado
            # na hora, a diferença de tempo revelaria quem tem conta, mesmo com a
            # mensagem de erro idêntica. Por isso a senha é conferida contra um hash
            # fictício, e as duas recusas demoram o mesmo.
            senha.gastar_tempo_de_conferencia(senha_informada)
            self._recusar(usuario_id=None)

        usuario_id = str(registro["id"])
        confere, precisa_refazer = senha.conferir(registro["senha_hash"], senha_informada)
        if not confere or not registro["ativo"]:
            self._recusar(usuario_id=usuario_id)

        if precisa_refazer:
            atualizado = self.repositorio.alterar_senha(
                usuario_id, registro["atualizado_em"], senha.gerar_hash(senha_informada)
            )
            if atualizado is not None:
                registro = atualizado

        self.registrar_auditoria("login", ENTIDADE, usuario_id, usuario_id=usuario_id)

        token, expira_em = criar_token(usuario_id)
        return {
            "token": token,
            "tipo": "Bearer",
            "expira_em": expira_em,
            "usuario": _sem_hash(registro),
        }

    def _recusar(self, *, usuario_id: str | None) -> None:
        """Grava o login_falho e recusa.

        Segurança: commit antes de recusar. O erro levantado aqui desfaz a
        transação da requisição. Sem o commit, o registro de login_falho seria
        desfeito junto, e o log perderia justamente o rastro de uma tentativa
        de invasão.

        O commit só grava o registro de auditoria: até este ponto, a transação
        do login fez apenas uma leitura na tabela usuario, e nenhuma escrita.
        Quem alterar o entrar deve manter essa condição.
        """
        self.registrar_auditoria("login_falho", ENTIDADE, usuario_id, usuario_id=usuario_id)
        self.conexao.commit()
        raise NaoAutenticado(MENSAGEM_LOGIN_INVALIDO)


def _sem_hash(registro: Linha) -> Linha:
    return {campo: registro[campo] for campo in _CAMPOS_PUBLICOS}
