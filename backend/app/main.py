"""Aplicação FastAPI do Sistema de Gestão para Clínicas de Psicologia.

Etapa 2: conexão com o banco, transação, tradução dos erros do PostgreSQL
e gravação da auditoria.

As rotas são síncronas (``def``), conforme a decisão D3.
"""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app import db
from app.config import Config, config
from app.erros import ErroNegocio

TITULO = "Sistema de Gestão para Clínicas de Psicologia"
VERSAO = "0.2.0"


def registrar_tratadores(app: FastAPI) -> None:
    """Converte os erros de negócio em respostas JSON padronizadas."""

    @app.exception_handler(ErroNegocio)
    async def tratar_erro_negocio(request: Request, exc: ErroNegocio) -> JSONResponse:
        return JSONResponse(status_code=exc.status_http, content={"detalhe": exc.mensagem})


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
