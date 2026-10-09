"""Aplicação FastAPI do Sistema de Gestão para Clínicas de Psicologia.

Etapa 11: assistente de IA para gestão. A versão conta entregas, não o número da etapa.

As rotas são síncronas (``def``), conforme a decisão D3.
"""

from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app import db
from app.config import Config, config
from app.erros import ErroNegocio
from app.modulos.agenda.router import router as router_agenda
from app.modulos.agenda.router import router_horarios_livres
from app.modulos.auditoria.router import router as router_auditoria
from app.modulos.auth.router import router as router_auth
from app.modulos.clinico.router import router as router_clinico
from app.modulos.configuracao.router import router as router_configuracao
from app.modulos.financeiro.router import router as router_financeiro
from app.modulos.ia.router import router as router_ia
from app.modulos.ia.schemas import TIPOS_DE_APROVACAO
from app.modulos.integracoes.router import router as router_integracoes
from app.modulos.pacientes.router import router as router_pacientes
from app.modulos.usuarios.router import router as router_usuarios
from app.seguranca.cripto import ErroCriptografia

TITULO = "Sistema de Gestão para Clínicas de Psicologia"

MENSAGEM_ERRO_CRIPTOGRAFIA = "Não foi possível ler os dados protegidos. Avise o suporte do sistema."

# Erros HTTP do próprio Starlette, que não passam pelos erros de negócio:
# rota inexistente, método não permitido e afins. O texto original vem em
# inglês, então a resposta usa a mensagem daqui, pelo código.
MENSAGENS_HTTP = {
    404: "Endereço não encontrado.",
    405: "Esta operação não é permitida neste endereço.",
}
MENSAGEM_HTTP_GENERICA = "Não foi possível atender a requisição."

log = logging.getLogger(__name__)
VERSAO = "0.22.0"


def registrar_tratadores(app: FastAPI) -> None:
    """Converte os erros de negócio em respostas JSON padronizadas."""

    @app.exception_handler(ErroNegocio)
    async def tratar_erro_negocio(request: Request, exc: ErroNegocio) -> JSONResponse:
        # O detalhe vem sempre; os extras, quando houver, vêm ao lado dele
        return JSONResponse(
            status_code=exc.status_http,
            content={"detalhe": exc.mensagem, **jsonable_encoder(exc.extras)},
        )

    @app.exception_handler(RequestValidationError)
    async def tratar_erro_validacao(request: Request, exc: RequestValidationError) -> JSONResponse:
        prefixos = TIPOS_DE_APROVACAO if _rota(request) == ROTA_APROVACAO else ()
        erros = [_erro_de_validacao(erro, prefixos) for erro in exc.errors()]
        detalhe = erros[0]["mensagem"] if erros else "Os dados enviados são inválidos."
        return JSONResponse(status_code=422, content={"detalhe": detalhe, "erros": erros})

    @app.exception_handler(StarletteHTTPException)
    async def tratar_erro_http(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        """404, 405 e os demais erros HTTP do Starlette, no formato da regra 11.

        Os cabeçalhos do erro são mantidos, como o Allow do 405.
        """
        return JSONResponse(
            status_code=exc.status_code,
            content={"detalhe": MENSAGENS_HTTP.get(exc.status_code, MENSAGEM_HTTP_GENERICA)},
            headers=exc.headers,
        )

    @app.exception_handler(ErroCriptografia)
    async def tratar_erro_criptografia(request: Request, exc: ErroCriptografia) -> JSONResponse:
        """Chave trocada ou dado corrompido: 500 genérico, no formato da regra 11.

        O log do servidor recebe só o tipo do erro. Nunca o conteúdo, a chave
        ou a mensagem da exceção, que poderia citar algum dos dois.
        """
        log.error("Falha de criptografia: %s", type(exc).__name__)
        return JSONResponse(status_code=500, content={"detalhe": MENSAGEM_ERRO_CRIPTOGRAFIA})


# Mensagens em português para os erros de validação mais comuns do Pydantic.
# Os erros levantados pelos nossos validadores (value_error) já trazem a
# mensagem pronta.
_MENSAGENS_VALIDACAO = {
    "string_type": "Informe um texto.",
    "bool_type": "Informe verdadeiro ou falso.",
    "bool_parsing": "Informe verdadeiro ou falso.",
    "literal_error": "Valor não permitido.",
    "enum": "Valor não permitido.",
    "uuid_type": "Identificador inválido.",
    "uuid_parsing": "Identificador inválido.",
    "datetime_type": "Informe uma data e hora válidas.",
    "datetime_parsing": "Informe uma data e hora válidas.",
    "datetime_from_date_parsing": "Informe uma data e hora válidas.",
    "int_type": "Informe um número inteiro.",
    "int_parsing": "Informe um número inteiro.",
    "int_from_float": "Informe um número inteiro.",
    "time_type": "Informe um horário válido, como 08:00.",
    "time_parsing": "Informe um horário válido, como 08:00.",
    "date_type": "Informe uma data válida.",
    "date_parsing": "Informe uma data válida.",
    "date_from_datetime_parsing": "Informe uma data válida.",
    "date_from_datetime_inexact": "Informe só a data, sem horário.",
    "decimal_type": "Informe um valor numérico.",
    "decimal_parsing": "Informe um valor numérico.",
    "finite_number": "Informe um valor numérico.",
    "list_type": "Informe uma lista.",
    "json_invalid": "O corpo da requisição não é um JSON válido.",
    "model_attributes_type": "O corpo da requisição está em um formato inválido.",
    "dict_type": "O corpo da requisição está em um formato inválido.",
}

_PREFIXO_VALUE_ERROR = "Value error, "

# A aprovação de sugestão da IA recebe um de dois tipos de corpo, escolhido pelo
# campo tipo. O Pydantic põe o tipo no caminho do erro (cancelamento.cobrar), e
# só nesta rota esse primeiro item é retirado, para o campo sair como cobrar.
ROTA_APROVACAO = "/api/ia/sugestoes/{interacao_id}/aprovar"


def _rota(request: Request) -> str | None:
    """Caminho da rota com os parâmetros por nome, e não com os valores da requisição."""
    rota = request.scope.get("route")
    return getattr(rota, "path", None)


def _erro_de_validacao(erro: dict, prefixos_de_tipo: tuple[str, ...] = ()) -> dict:
    """Converte um erro do Pydantic em {"campo": ..., "mensagem": ...}."""
    # O primeiro item do caminho diz onde o dado veio (body, query, path).
    caminho = erro.get("loc", ())
    partes = [str(parte) for parte in caminho[1:]]
    if caminho[:1] == ("body",) and len(partes) > 1 and partes[0] in prefixos_de_tipo:
        partes = partes[1:]
    tipo = erro.get("type", "")
    # No JSON inválido, o caminho traz a posição do erro no texto (por exemplo, 10),
    # e não um campo. O problema é o corpo inteiro.
    campo = "corpo" if tipo == "json_invalid" else ".".join(partes) or None

    if tipo == "value_error":
        mensagem = str(erro.get("msg", "")).removeprefix(_PREFIXO_VALUE_ERROR)
    elif tipo == "missing":
        mensagem = f"Preencha o campo {campo}." if campo else "Faltou enviar os dados."
    else:
        mensagem = _MENSAGENS_VALIDACAO.get(tipo, "Valor inválido.")

    return {"campo": campo, "mensagem": mensagem}


def criar_app(cfg: Config | None = None) -> FastAPI:
    """Monta a aplicação. Receber a configuração facilita os testes."""
    cfg = cfg or config

    app = FastAPI(title=TITULO, version=VERSAO)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.cors_origens),
        # O token vai no cabeçalho Authorization, e não em cookie (decisão D2).
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    registrar_tratadores(app)
    app.include_router(router_auth)
    app.include_router(router_usuarios)
    app.include_router(router_configuracao)
    app.include_router(router_pacientes)
    app.include_router(router_agenda)
    app.include_router(router_horarios_livres)
    app.include_router(router_integracoes)
    app.include_router(router_clinico)
    app.include_router(router_auditoria)
    app.include_router(router_financeiro)
    app.include_router(router_ia)

    @app.get("/api/saude", tags=["infraestrutura"])
    def saude():
        """Checa se a API está no ar e se o banco responde."""
        corpo = {"status": "ok", "ambiente": cfg.ambiente, "versao": VERSAO}

        if not cfg.tem_banco:
            corpo["banco"] = "nao_configurado"
            return corpo

        if db.banco_disponivel():
            corpo["banco"] = "ok"
            return corpo

        corpo["status"] = "degradado"
        corpo["banco"] = "indisponivel"
        return JSONResponse(status_code=503, content=corpo)

    return app


app = criar_app()
