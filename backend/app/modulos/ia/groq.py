"""Cliente do modelo de linguagem: API compatível com OpenAI, com httpx direto (D-E11-2).

Tudo o que o sistema envia ao Groq passa por esta classe. O que vai em cada
mensagem é montado no ServicoAssistente e em funcoes.py: a pergunta com os
marcadores (@P1), a instrução de sistema, a descrição das funções e o
resultado agregado da função chamada. Nenhum nome, CPF, telefone, e-mail ou id
de paciente, e nenhum conteúdo clínico.

O ``httpx.Client`` vem de fora: em produção, o da dependência
``obter_cliente_http_ia``; nos testes, um cliente com ``httpx.MockTransport``.
Toda chamada tem tempo limite de 20 segundos, informado em cada requisição.

Nada da conversa vai para o log: nem a pergunta, nem a resposta, nem os
argumentos das funções. Na falha, o log recebe só o tipo do erro de conexão ou,
no erro HTTP, o status, o tipo, o código e a mensagem devolvidos pelo Groq
(0.23.1), nunca o corpo enviado, a chave nem o ``failed_generation``.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from typing import Iterator

import httpx

from app import config as modulo_config

TEMPO_LIMITE_SEGUNDOS = 20

log = logging.getLogger(__name__)

MENSAGEM_DEMOROU = "O assistente demorou demais para responder. Tente de novo em instantes."
MENSAGEM_LIMITE = (
    "O assistente atingiu o limite de uso do provedor. Tente de novo em alguns minutos."
)
MENSAGEM_FORA_DO_AR = "O assistente não está disponível agora. Tente de novo em alguns minutos."
MENSAGEM_RESPOSTA_INVALIDA = (
    "O assistente devolveu uma resposta que não pôde ser usada. Tente perguntar de novo."
)


class FalhaIa(Exception):
    """O provedor falhou, demorou, recusou ou respondeu algo inválido. A mensagem é para o usuário."""

    def __init__(self, mensagem: str) -> None:
        super().__init__(mensagem)
        self.mensagem = mensagem


@dataclass
class ChamadaDeFuncao:
    id: str
    nome: str
    argumentos: str


@dataclass
class RespostaModelo:
    texto: str | None
    chamadas: list[ChamadaDeFuncao] = field(default_factory=list)
    tokens_entrada: int | None = None
    tokens_saida: int | None = None
    # "stop", "length" (limite de tokens atingido) ou "tool_calls" (0.25.0)
    finish_reason: str | None = None


def obter_cliente_http_ia() -> Iterator[httpx.Client]:
    """Dependência do FastAPI: um cliente HTTP por requisição. Os testes a substituem."""
    with httpx.Client(timeout=TEMPO_LIMITE_SEGUNDOS) as cliente:
        yield cliente


class ClienteIa:
    def __init__(self, http: httpx.Client, *, url_base: str, chave: str, modelo: str) -> None:
        self._http = http
        self._url = f"{url_base.rstrip('/')}/chat/completions"
        self._chave = chave
        self.modelo = modelo

    @classmethod
    def da_configuracao(cls, http: httpx.Client) -> "ClienteIa":
        cfg = modulo_config.config
        return cls(http, url_base=cfg.ia_url_base, chave=cfg.ia_chave_api, modelo=cfg.ia_modelo)

    def conversar(
        self,
        mensagens: list[dict],
        funcoes: list[dict],
        *,
        pode_chamar_funcao: bool,
        limite_tokens: int | None = None,
    ) -> RespostaModelo:
        """Uma chamada ao modelo.

        Na primeira, o modelo pode chamar uma função, uma só (sem chamadas em
        paralelo). Na segunda, depois do resultado, ele só redige a resposta, com
        o limite_tokens enviado como max_completion_tokens (0.25.0).
        """
        corpo = {
            "model": self.modelo,
            "messages": mensagens,
            "tools": funcoes,
            "tool_choice": "auto" if pode_chamar_funcao else "none",
            "parallel_tool_calls": False,
            "temperature": 0,
        }
        if limite_tokens is not None:
            corpo["max_completion_tokens"] = limite_tokens
        try:
            resposta = self._http.post(
                self._url,
                json=corpo,
                headers={"Authorization": f"Bearer {self._chave}"},
                timeout=TEMPO_LIMITE_SEGUNDOS,
            )
        except httpx.TimeoutException as erro:
            raise FalhaIa(MENSAGEM_DEMOROU) from erro
        except httpx.HTTPError as erro:
            log.warning("Falha de conexão com o Groq (%s).", type(erro).__name__)
            raise FalhaIa(MENSAGEM_FORA_DO_AR) from erro

        if resposta.status_code >= 400:
            _registrar_erro_do_provedor(resposta, pode_chamar_funcao)
        if resposta.status_code == 429:
            raise FalhaIa(MENSAGEM_LIMITE)
        if resposta.status_code >= 400:
            raise FalhaIa(MENSAGEM_FORA_DO_AR)
        return _ler_resposta(resposta)


def _registrar_erro_do_provedor(resposta: httpx.Response, pode_chamar_funcao: bool) -> None:
    """Registra só o status, o tipo, o código e a mensagem do erro devolvidos pelo
    Groq, e se era a chamada que pode chamar função. Nunca o corpo enviado, a
    pergunta, a chave nem o ``failed_generation``, que traz o texto gerado pelo
    modelo. Foi o que mostrou o "paciente": null recusado pelo Groq (0.23.1).
    """
    try:
        erro = resposta.json().get("error") or {}
    except (ValueError, AttributeError):
        erro = {}
    if not isinstance(erro, dict):
        erro = {}
    log.warning(
        "Erro do Groq: status=%s tipo=%s codigo=%s chamada_com_funcao=%s mensagem=%s",
        resposta.status_code,
        erro.get("type"),
        erro.get("code"),
        "sim" if pode_chamar_funcao else "nao",
        str(erro.get("message"))[:300],
    )


def _ler_resposta(resposta: httpx.Response) -> RespostaModelo:
    """Confere a forma da resposta. Qualquer coisa fora do esperado é resposta inválida."""
    try:
        corpo = resposta.json()
        escolha = corpo["choices"][0]
        mensagem = escolha["message"]
        texto = mensagem.get("content")
        if texto is not None and not isinstance(texto, str):
            raise ValueError("content inválido")
        chamadas = [
            ChamadaDeFuncao(
                id=str(chamada["id"]),
                nome=str(chamada["function"]["name"]),
                argumentos=str(chamada["function"].get("arguments") or "{}"),
            )
            for chamada in (mensagem.get("tool_calls") or [])
        ]
        uso = corpo.get("usage") or {}
        return RespostaModelo(
            texto=texto,
            chamadas=chamadas,
            tokens_entrada=_inteiro(uso.get("prompt_tokens")),
            tokens_saida=_inteiro(uso.get("completion_tokens")),
            finish_reason=_texto(escolha.get("finish_reason")),
        )
    except (ValueError, KeyError, IndexError, TypeError, AttributeError) as erro:
        raise FalhaIa(MENSAGEM_RESPOSTA_INVALIDA) from erro


def _texto(valor) -> str | None:
    return valor if isinstance(valor, str) else None


def _inteiro(valor) -> int | None:
    if isinstance(valor, bool) or not isinstance(valor, int) or valor < 0:
        return None
    return valor


def mensagem_da_chamada(chamada: ChamadaDeFuncao, texto: str | None) -> dict:
    """A chamada de função do modelo, devolvida a ele na segunda chamada."""
    return {
        "role": "assistant",
        "content": texto,
        "tool_calls": [
            {
                "id": chamada.id,
                "type": "function",
                "function": {"name": chamada.nome, "arguments": chamada.argumentos},
            }
        ],
    }


def mensagem_do_resultado(chamada: ChamadaDeFuncao, para_modelo: dict) -> dict:
    """O resultado agregado da função. É o único dado do banco que vai ao modelo."""
    return {
        "role": "tool",
        "tool_call_id": chamada.id,
        "content": json.dumps(para_modelo, ensure_ascii=False),
    }
