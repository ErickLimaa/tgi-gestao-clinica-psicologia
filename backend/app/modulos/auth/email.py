"""Envio do e-mail de redefinição de senha (etapa RS), com smtplib, sem biblioteca nova.

Tudo o que o sistema envia por e-mail passa por este arquivo, e o texto da
mensagem é montado num lugar só, em ``mensagem_de_redefinicao``: só o link,
sem nome, perfil ou qualquer outro dado do usuário.

O enviador vem de fora, pela dependência ``obter_enviador_email``. Nos testes,
ela é trocada por um enviador falso, como o Google e o Groq simulados, e
nenhum teste fala com o Gmail de verdade.

Segurança: o endereço, o token e a senha de app nunca vão para o log. Uma
falha no envio registra só o tipo do erro.
"""

from __future__ import annotations

import logging
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr

from app import config as modulo_config
from app.seguranca.token import MINUTOS_REDEFINICAO

log = logging.getLogger(__name__)

TEMPO_LIMITE_SEGUNDOS = 20

ASSUNTO_REDEFINICAO = "MindCare: redefinição de senha"


class EnviadorEmail:
    """Envia pela conta do sistema, por SMTP com SSL desde o início (porta 465)."""

    def enviar(self, destinatario: str, assunto: str, corpo: str) -> None:
        cfg = modulo_config.config
        mensagem = EmailMessage()
        mensagem["From"] = formataddr((cfg.email_remetente_nome, cfg.smtp_usuario))
        mensagem["To"] = destinatario
        mensagem["Subject"] = assunto
        mensagem.set_content(corpo)

        contexto = ssl.create_default_context()
        with smtplib.SMTP_SSL(
            cfg.smtp_servidor, cfg.smtp_porta, timeout=TEMPO_LIMITE_SEGUNDOS, context=contexto
        ) as smtp:
            smtp.login(cfg.smtp_usuario, cfg.smtp_senha)
            smtp.send_message(mensagem)


def obter_enviador_email() -> EnviadorEmail:
    """Dependência do FastAPI. Os testes a substituem pelo enviador falso."""
    return EnviadorEmail()


def link_de_redefinicao(token: str) -> str:
    """Link da tela de redefinição. O token vai no fragmento (#), e não na query
    (?): o navegador nunca envia o fragmento ao servidor, então ele não aparece
    no log de acesso do servidor do frontend."""
    return f"{modulo_config.config.frontend_url}/redefinir-senha#token={token}"


def mensagem_de_redefinicao(token: str) -> tuple[str, str]:
    """Assunto e corpo do e-mail, em texto simples."""
    corpo = (
        "Você pediu para redefinir sua senha no MindCare. "
        f"Use o link abaixo em até {MINUTOS_REDEFINICAO} minutos:\n"
        "\n"
        f"{link_de_redefinicao(token)}\n"
        "\n"
        "Se não foi você, ignore esta mensagem; sua senha continua a mesma.\n"
    )
    return ASSUNTO_REDEFINICAO, corpo


def enviar_link_de_redefinicao(
    enviador: EnviadorEmail, destinatario: str | None, token: str
) -> None:
    """Tarefa que roda depois da resposta do pedido (BackgroundTasks).

    É agendada em todo pedido, exista ou não o e-mail, para o caminho da
    requisição ser o mesmo nos dois casos. Sem destinatário, não faz nada.
    Nunca deixa escapar exceção: a resposta já foi enviada, e o erro só
    apareceria no log com detalhes que não podem ir para lá.
    """
    if destinatario is None:
        return
    assunto, corpo = mensagem_de_redefinicao(token)
    try:
        enviador.enviar(destinatario, assunto, corpo)
    except Exception as erro:  # noqa: BLE001 - qualquer falha vira só o tipo no log
        log.error(
            "Falha ao enviar o e-mail de redefinição de senha (%s).", type(erro).__name__
        )
