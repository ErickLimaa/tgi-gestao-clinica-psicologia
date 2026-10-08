"""Regras da consulta do log de auditoria (Etapa 9).

- Só o perfil administrador consulta (F6). O psicólogo, mesmo com acesso
  administrativo, recebe 403. A gravação do log é feita por todos os serviços, pelo
  ServicoBase.registrar_auditoria, e não por aqui.
- Quem consulta vê todas as linhas, inclusive as de prontuário e sessão. As
  linhas dizem só quem, o quê, qual registro e quando, nunca o conteúdo
  (D-E9-2).
- Cada consulta grava visualizar / log_auditoria na mesma transação, depois
  de ler, para não aparecer no próprio resultado (D-E9-1). O entidade_id fica
  nulo, porque o id do log é bigint e a coluna é uuid.
- Paginação por cursor: busca uma linha a mais que o limite para saber, sem
  contar o log inteiro, se existe página seguinte.

Limitação conhecida: o id é reservado no INSERT, mas a linha só aparece no
commit. Uma linha de transação ainda aberta durante a navegação pode ficar de
fora das páginas seguintes, e só aparece numa consulta nova.
"""

from __future__ import annotations

from datetime import datetime

from app.base.repositorio import Linha
from app.base.servico import ServicoBase
from app.erros import RegraViolada
from app.modulos.auditoria.repositorio import RepositorioAuditoria
from app.tempo import no_fuso_da_clinica

ENTIDADE = "log_auditoria"

MENSAGEM_PERIODO_INVERTIDO = "A data final do período deve ser igual ou posterior à data inicial."


class ServicoAuditoria(ServicoBase):
    def __init__(self, *args, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.log = RepositorioAuditoria(self.conexao)

    def listar(
        self,
        *,
        limite: int,
        antes_de: int | None = None,
        usuario_id: str | None = None,
        acao: str | None = None,
        entidade: str | None = None,
        entidade_id: str | None = None,
        origem: str | None = None,
        de: datetime | None = None,
        ate: datetime | None = None,
    ) -> dict:
        """Período semiaberto: ocorrido_em >= de e ocorrido_em < ate (como na D-E6-8)."""
        # Só o perfil administrador (F6): o acesso administrativo não basta.
        self.exigir_perfil("administrador")

        de, ate = no_fuso_da_clinica(de), no_fuso_da_clinica(ate)
        if de is not None and ate is not None and ate < de:
            raise RegraViolada(
                MENSAGEM_PERIODO_INVERTIDO,
                {"erros": [{"campo": "ate", "mensagem": MENSAGEM_PERIODO_INVERTIDO}]},
            )

        linhas = self.log.listar(
            limite=limite + 1,
            antes_de=antes_de,
            usuario_id=usuario_id,
            acao=acao,
            entidade=entidade,
            entidade_id=entidade_id,
            origem=origem,
            de=de,
            ate=ate,
        )
        tem_mais = len(linhas) > limite
        itens = [_item(linha) for linha in linhas[:limite]]

        # Depois da leitura: a própria consulta só aparece na consulta seguinte
        self.registrar_auditoria("visualizar", ENTIDADE)

        return {"itens": itens, "proximo": itens[-1]["id"] if tem_mais else None}


def _item(linha: Linha) -> dict:
    usuario = None
    if linha["usuario_id"] is not None:
        usuario = {
            "id": linha["usuario_id"],
            "nome": linha["usuario_nome"],
            "email": linha["usuario_email"],
        }
    return {
        "id": linha["id"],
        "ocorrido_em": linha["ocorrido_em"],
        "usuario": usuario,
        "acao": linha["acao"],
        "entidade": linha["entidade"],
        "entidade_id": linha["entidade_id"],
        "origem": linha["origem"],
        "ip": linha["ip"],
    }
