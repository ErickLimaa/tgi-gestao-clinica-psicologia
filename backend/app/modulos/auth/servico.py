"""Login e recuperação de senha por e-mail.

E-mail inexistente, senha errada e usuário inativo recebem a mesma resposta,
para não confirmar quem tem conta no sistema. O sucesso grava ``login`` e a
falha grava ``login_falho`` na auditoria.

A renovação do token (DF4-6) não grava auditoria: é a continuação da mesma
sessão, já registrada no ``login``. Gravar a cada renovação encheria o log
sem informação nova.

O pedido de recuperação segue a mesma ideia: a resposta é idêntica para
e-mail cadastrado, não cadastrado e de usuário inativo, e o envio acontece
depois da resposta. A redefinição grava ``editar`` / ``usuario``, com o
próprio usuário como autor.
"""

from __future__ import annotations

import hmac
import uuid
from datetime import datetime, timezone

from app import config as modulo_config
from app.base.repositorio import Linha
from app.base.servico import ServicoBase
from app.erros import Conflito, NaoAutenticado, RegraViolada, ServicoIndisponivel
from app.modulos.usuarios.repositorio import COLUNAS, RepositorioUsuario
from app.seguranca import senha
from app.seguranca.token import (
    MENSAGEM_REDEFINICAO_INVALIDA,
    criar_token,
    criar_token_redefinicao,
    impressao_do_hash,
    ler_token_para_renovar,
    ler_token_redefinicao,
)

ENTIDADE = "usuario"

MENSAGEM_LOGIN_INVALIDO = "E-mail ou senha inválidos."

MENSAGEM_PEDIDO_RECEBIDO = (
    "Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha."
)
MENSAGEM_EMAIL_NAO_CONFIGURADO = "O envio de e-mail não está configurado neste servidor."
MENSAGEM_EDICAO_SIMULTANEA = (
    "A senha foi alterada por outra operação ao mesmo tempo. Peça um novo link."
)

# Usados quando o e-mail do pedido não tem usuário ativo: o token é assinado
# do mesmo jeito, para o caminho da requisição ser igual, e nunca é enviado.
_ID_FICTICIO = str(uuid.UUID(int=0))
_HASH_FICTICIO = "hash-ficticio-para-igualar-o-caminho"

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
            # O rehash não muda a senha: a senha provisória continua provisória.
            atualizado = self.repositorio.alterar_senha(
                usuario_id,
                registro["atualizado_em"],
                senha.gerar_hash(senha_informada),
                senha_provisoria=registro["senha_provisoria"],
            )
            if atualizado is not None:
                registro = atualizado

        self.registrar_auditoria("login", ENTIDADE, usuario_id, usuario_id=usuario_id)

        return _resposta_de_login(usuario_id, registro)

    def renovar(self, token: str) -> dict:
        """Novo token para quem continua usando o sistema (DF4-6).

        O usuário já foi conferido pela dependência do router (token válido, sem
        finalidade, usuário ativo). Aqui se confere o limite absoluto da sessão,
        e o token novo carrega a hora do login original. Sem auditoria.
        """
        usuario = self.exigir_autenticacao()
        usuario_id, login_em = ler_token_para_renovar(token)
        registro = self.repositorio.buscar_por_id(usuario_id)
        if registro is None or usuario_id != usuario.id:
            raise NaoAutenticado(MENSAGEM_LOGIN_INVALIDO)
        return _resposta_de_login(usuario_id, registro, login_em=login_em)

    def pedir_redefinicao(self, email: str) -> tuple[str | None, str]:
        """Prepara o link de redefinição. Devolve (destinatario, token).

        Segurança: o caminho é o mesmo exista ou não o e-mail. A mesma consulta,
        um token assinado nos dois casos (com id e hash fictícios quando não há
        usuário ativo) e, no router, uma tarefa agendada nos dois casos. O que
        muda é só o destinatário, None quando não há a quem enviar, e a tarefa
        roda depois da resposta. Assim nem a resposta nem o tempo dela revelam
        quem tem conta no sistema.

        Não grava auditoria: o pedido não altera nada.
        """
        if not modulo_config.config.email_configurado:
            raise ServicoIndisponivel(MENSAGEM_EMAIL_NAO_CONFIGURADO)

        registro = self.repositorio.buscar_com_hash_por_email(email)
        if registro is not None and registro["ativo"]:
            usuario_id, senha_hash, destinatario = (
                str(registro["id"]), registro["senha_hash"], registro["email"]
            )
        else:
            usuario_id, senha_hash, destinatario = _ID_FICTICIO, _HASH_FICTICIO, None

        return destinatario, criar_token_redefinicao(usuario_id, senha_hash)

    def redefinir_senha(self, token: str, senha_nova: str) -> None:
        """Troca a senha pelo link do e-mail.

        A linha do usuário é lida com FOR UPDATE antes de conferir a impressão.
        Dois usos simultâneos do mesmo link: o segundo espera o primeiro
        terminar, lê o hash novo, a impressão não bate e ele é recusado.
        """
        usuario_id, impressao = ler_token_redefinicao(token)

        registro = self.repositorio.buscar_com_hash_para_atualizar(usuario_id)
        if (
            registro is None
            or not registro["ativo"]
            or not hmac.compare_digest(impressao, impressao_do_hash(registro["senha_hash"]))
        ):
            raise RegraViolada(MENSAGEM_REDEFINICAO_INVALIDA)

        # A pessoa escolheu a própria senha: deixa de ser provisória (DF6-3).
        alterado = self.repositorio.alterar_senha(
            usuario_id,
            registro["atualizado_em"],
            senha.gerar_hash(senha_nova),
            senha_provisoria=False,
        )
        if alterado is None:
            raise Conflito(MENSAGEM_EDICAO_SIMULTANEA)
        self.registrar_auditoria("editar", ENTIDADE, usuario_id, usuario_id=usuario_id)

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


def _resposta_de_login(
    usuario_id: str, registro: Linha, *, login_em: datetime | None = None
) -> dict:
    """Token, validade e dados do usuário, no formato do login e da renovação.

    validade_segundos é a duração do token contada de agora: o frontend a usa a
    partir do momento em que recebe a resposta, sem depender do relógio do
    computador para ler o expira_em.
    """
    agora = datetime.now(timezone.utc)
    token, expira_em = criar_token(usuario_id, agora=agora, login_em=login_em)
    return {
        "token": token,
        "tipo": "Bearer",
        "expira_em": expira_em,
        "validade_segundos": max(0, int((expira_em - agora).total_seconds())),
        "usuario": _sem_hash(registro),
    }
