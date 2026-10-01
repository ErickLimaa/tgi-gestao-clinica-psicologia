"""Cliente HTTP do Google: OAuth e Calendar, com httpx direto, sem o SDK (D-E10-1).

Tudo o que o sistema envia ao Google passa por esta classe, e o corpo do
evento é montado num lugar só, em ``corpo_do_evento``. Isso deixa explícito,
para a LGPD e para o artigo, que nenhum dado do paciente sai do sistema.

O ``httpx.Client`` vem de fora: em produção, o da dependência
``obter_cliente_http``; nos testes, um cliente com ``httpx.MockTransport``.
Toda chamada tem tempo limite de 10 segundos, informado em cada requisição,
para valer mesmo com um cliente criado sem ele.
"""

from __future__ import annotations

from datetime import datetime
from typing import Iterator
from urllib.parse import quote

import httpx

from app import config as modulo_config

URL_AUTORIZACAO = "https://accounts.google.com/o/oauth2/v2/auth"
URL_TOKEN = "https://oauth2.googleapis.com/token"
URL_REVOGAR = "https://oauth2.googleapis.com/revoke"
URL_CALENDAR = "https://www.googleapis.com/calendar/v3"

# Escopo mínimo (D-E10-2): acesso só às agendas criadas pelo próprio sistema.
# O sistema nunca enxerga os compromissos pessoais do psicólogo.
ESCOPO = "https://www.googleapis.com/auth/calendar.app.created"

NOME_DA_AGENDA = "Clínica - Atendimentos"
TEMPO_LIMITE_SEGUNDOS = 10


class FalhaGoogle(Exception):
    """O Google recusou, falhou ou não respondeu. A mensagem é para o usuário."""

    def __init__(self, mensagem: str, codigo_google: str | None = None) -> None:
        super().__init__(mensagem)
        self.mensagem = mensagem
        # Código de erro do OAuth, como invalid_grant, quando o Google informa
        self.codigo_google = codigo_google


class TokenRevogado(FalhaGoogle):
    """O refresh token não vale mais: o psicólogo precisa conectar de novo."""


class NaoExisteNoGoogle(FalhaGoogle):
    """A agenda ou o evento pedido não existe mais no Google."""


def obter_cliente_http() -> Iterator[httpx.Client]:
    """Dependência do FastAPI: um cliente HTTP por requisição. Os testes a substituem."""
    with httpx.Client(timeout=TEMPO_LIMITE_SEGUNDOS) as cliente:
        yield cliente


def corpo_do_evento(inicio: datetime, fim: datetime, modalidade: str) -> dict:
    """O evento enviado ao Google: só o horário e a modalidade.

    Sem nome, iniciais, CPF, telefone ou e-mail do paciente, sem descrição,
    sem local e sem convidados. Convidar o paciente faria o Google mandar
    e-mail a ele e exporia os dados. O psicólogo vê no Google apenas que tem
    um atendimento naquele horário; para saber de quem é, abre o sistema. Esse
    é o preço deliberado de o Google nunca receber a identidade do paciente.
    """
    fuso = modulo_config.config.fuso_horario
    zona = modulo_config.config.fuso
    return {
        "summary": f"Atendimento ({modalidade})",
        "start": {"dateTime": inicio.astimezone(zona).isoformat(), "timeZone": fuso},
        "end": {"dateTime": fim.astimezone(zona).isoformat(), "timeZone": fuso},
    }


class ClienteGoogle:
    def __init__(
        self,
        http: httpx.Client,
        *,
        client_id: str,
        client_secret: str,
        redirect_uri: str,
    ) -> None:
        self._http = http
        self._client_id = client_id
        self._client_secret = client_secret
        self._redirect_uri = redirect_uri

    @classmethod
    def da_configuracao(cls, http: httpx.Client) -> "ClienteGoogle":
        cfg = modulo_config.config
        return cls(
            http,
            client_id=cfg.google_client_id,
            client_secret=cfg.google_client_secret,
            redirect_uri=cfg.google_redirect_uri,
        )

    # ------------------------------------------------------------------
    # OAuth
    # ------------------------------------------------------------------

    def url_de_autorizacao(self, state: str) -> str:
        """offline para receber refresh token; consent para recebê-lo também ao reconectar."""
        parametros = {
            "client_id": self._client_id,
            "redirect_uri": self._redirect_uri,
            "response_type": "code",
            "scope": ESCOPO,
            "access_type": "offline",
            "prompt": "consent",
            "include_granted_scopes": "false",
            "state": state,
        }
        return str(httpx.URL(URL_AUTORIZACAO, params=parametros))

    def trocar_codigo(self, codigo: str) -> tuple[str, str]:
        """Troca o código da autorização por (refresh token, access token)."""
        dados = self._token(
            {
                "code": codigo,
                "client_id": self._client_id,
                "client_secret": self._client_secret,
                "redirect_uri": self._redirect_uri,
                "grant_type": "authorization_code",
            },
            "Não foi possível concluir a autorização com o Google. Tente conectar de novo.",
        )
        if not dados.get("refresh_token") or not dados.get("access_token"):
            raise FalhaGoogle(
                "O Google não devolveu a autorização completa. Tente conectar de novo."
            )
        return dados["refresh_token"], dados["access_token"]

    def renovar(self, refresh_token: str) -> str:
        """Novo access token a partir do refresh token. Não há coluna para guardá-lo."""
        dados = self._token(
            {
                "refresh_token": refresh_token,
                "client_id": self._client_id,
                "client_secret": self._client_secret,
                "grant_type": "refresh_token",
            },
            "Não foi possível renovar o acesso ao Google.",
        )
        if not dados.get("access_token"):
            raise FalhaGoogle("Não foi possível renovar o acesso ao Google.")
        return dados["access_token"]

    def revogar(self, refresh_token: str) -> None:
        self._enviar("POST", URL_REVOGAR, data={"token": refresh_token},
                     falha="Não foi possível revogar o acesso no Google.")

    # ------------------------------------------------------------------
    # Calendar
    # ------------------------------------------------------------------

    def criar_agenda(self, access_token: str) -> str:
        resposta = self._enviar(
            "POST", f"{URL_CALENDAR}/calendars", token=access_token,
            json={"summary": NOME_DA_AGENDA, "timeZone": modulo_config.config.fuso_horario},
            falha="Não foi possível criar a agenda da clínica no Google.",
        )
        return resposta.json()["id"]

    def agenda_existe(self, access_token: str, calendar_id: str) -> bool:
        try:
            self._enviar(
                "GET", f"{URL_CALENDAR}/calendars/{_no_caminho(calendar_id)}", token=access_token,
                falha="Não foi possível consultar a agenda da clínica no Google.",
            )
        except NaoExisteNoGoogle:
            return False
        return True

    def criar_evento(
        self, access_token: str, calendar_id: str, inicio: datetime, fim: datetime,
        modalidade: str,
    ) -> str:
        resposta = self._enviar(
            "POST", f"{URL_CALENDAR}/calendars/{_no_caminho(calendar_id)}/events",
            token=access_token, json=corpo_do_evento(inicio, fim, modalidade),
            falha="Não foi possível criar o evento no Google.",
        )
        return resposta.json()["id"]

    def alterar_evento(
        self, access_token: str, calendar_id: str, event_id: str, inicio: datetime,
        fim: datetime, modalidade: str,
    ) -> None:
        """Levanta NaoExisteNoGoogle se o evento foi apagado lá."""
        self._enviar(
            "PATCH",
            f"{URL_CALENDAR}/calendars/{_no_caminho(calendar_id)}/events/{_no_caminho(event_id)}",
            token=access_token, json=corpo_do_evento(inicio, fim, modalidade),
            falha="Não foi possível alterar o evento no Google.",
        )

    def excluir_evento(self, access_token: str, calendar_id: str, event_id: str) -> None:
        """Evento que já não existe no Google conta como excluído."""
        try:
            self._enviar(
                "DELETE",
                f"{URL_CALENDAR}/calendars/{_no_caminho(calendar_id)}/events/"
                f"{_no_caminho(event_id)}",
                token=access_token, falha="Não foi possível excluir o evento no Google.",
            )
        except NaoExisteNoGoogle:
            pass

    # ------------------------------------------------------------------
    # Apoio
    # ------------------------------------------------------------------

    def _token(self, dados: dict, falha: str) -> dict:
        try:
            return self._enviar("POST", URL_TOKEN, data=dados, falha=falha).json()
        except FalhaGoogle as erro:
            if erro.codigo_google == "invalid_grant":
                raise TokenRevogado(
                    "O acesso ao Google foi revogado ou expirou. Conecte o Google de novo."
                ) from erro
            raise

    def _enviar(
        self, metodo: str, url: str, *, falha: str, token: str | None = None, **kwargs
    ) -> httpx.Response:
        cabecalhos = {"Authorization": f"Bearer {token}"} if token else {}
        try:
            resposta = self._http.request(
                metodo, url, headers=cabecalhos, timeout=TEMPO_LIMITE_SEGUNDOS, **kwargs
            )
        except httpx.TimeoutException as erro:
            raise FalhaGoogle("O Google não respondeu a tempo.") from erro
        except httpx.HTTPError as erro:
            raise FalhaGoogle("Não foi possível falar com o Google.") from erro

        if resposta.status_code in (404, 410):
            raise NaoExisteNoGoogle(falha)
        if resposta.status_code >= 400:
            raise FalhaGoogle(falha, _codigo_de_erro(resposta))
        return resposta


def _no_caminho(identificador: str) -> str:
    """Identificadores do Google têm @ e outros caracteres: vão codificados na URL."""
    return quote(identificador, safe="")


def _codigo_de_erro(resposta: httpx.Response) -> str | None:
    try:
        corpo = resposta.json()
    except ValueError:
        return None
    erro = corpo.get("error") if isinstance(corpo, dict) else None
    return erro if isinstance(erro, str) else None
