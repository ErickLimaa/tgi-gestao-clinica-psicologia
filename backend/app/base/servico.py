"""Classe base de todos os serviços.

Um serviço por módulo. O serviço aplica as regras de negócio, decide quem
pode fazer o quê e registra a ação na auditoria, sempre dentro da mesma
transação da operação.

Quem fala com o banco é o repositório.
"""

from __future__ import annotations

from dataclasses import dataclass

import psycopg

from app.erros import AcessoNegado, NaoAutenticado
from app.erros_banco import traduzir_erro
from app.modulos.auditoria.repositorio import RepositorioAuditoria


@dataclass(frozen=True)
class UsuarioLogado:
    """Dados do usuário autenticado, montados a partir do token (Etapa 3)."""

    id: str
    perfil: str
    acesso_administrativo: bool = False
    crp: str | None = None
    senha_provisoria: bool = False

    @property
    def e_psicologo(self) -> bool:
        return self.perfil == "psicologo"


class ServicoBase:
    """Transação, permissões e auditoria, herdadas por todos os serviços."""

    def __init__(
        self,
        conexao: psycopg.Connection,
        usuario_logado: UsuarioLogado | None = None,
        ip: str | None = None,
        origem: str = "interface",
    ) -> None:
        self.conexao = conexao
        self.usuario = usuario_logado
        self.ip = ip
        self.origem = origem
        self._auditoria = RepositorioAuditoria(conexao)

    # ------------------------------------------------------------------
    # Permissões
    # ------------------------------------------------------------------

    def exigir_autenticacao(self) -> UsuarioLogado:
        if self.usuario is None:
            raise NaoAutenticado("É preciso estar autenticado para fazer isso.")
        return self.usuario

    def exigir_perfil(self, *perfis: str) -> UsuarioLogado:
        usuario = self.exigir_autenticacao()
        if usuario.perfil not in perfis:
            raise AcessoNegado("Seu perfil não tem permissão para esta operação.")
        return usuario

    def exigir_acesso_administrativo(self) -> UsuarioLogado:
        usuario = self.exigir_autenticacao()
        if not usuario.acesso_administrativo:
            raise AcessoNegado("Esta operação exige acesso administrativo.")
        return usuario

    # ------------------------------------------------------------------
    # Transação
    # ------------------------------------------------------------------

    def efetivar(self) -> None:
        """Faz o commit da transação em andamento.

        Normalmente o commit fica com a dependência da conexão, no fim da
        requisição. Este método existe para a regra 5: antes de chamar um
        serviço externo, como o Google, a transação precisa estar efetivada e
        fechada. O commit da dependência, depois, não tem nada a fazer.
        """
        try:
            self.conexao.commit()
        except psycopg.Error as erro:
            self.conexao.rollback()
            raise traduzir_erro(erro) from erro

    # ------------------------------------------------------------------
    # Auditoria
    # ------------------------------------------------------------------

    def registrar_auditoria(
        self,
        acao: str,
        entidade: str,
        entidade_id: str | None = None,
        *,
        usuario_id: str | None = None,
        origem: str | None = None,
    ) -> None:
        """Grava a ação no log, na mesma transação da operação.

        Se a transação for desfeita, o registro some junto, e o log nunca
        mostra uma ação que não aconteceu.
        """
        if usuario_id is None and self.usuario is not None:
            usuario_id = self.usuario.id

        self._auditoria.registrar(
            usuario_id=usuario_id,
            acao=acao,
            entidade=entidade,
            entidade_id=entidade_id,
            origem=origem or self.origem,
            ip=self.ip,
        )
