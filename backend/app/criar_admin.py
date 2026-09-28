"""Comando de terminal que cria o primeiro usuário do sistema (regra V9).

Uso, dentro da pasta backend:

    python -m app.criar_admin

O usuário é criado com acesso administrativo. O comando recusa rodar se já
existir alguém com esse acesso: daí em diante, os usuários são criados pela
API. A senha é digitada sem aparecer na tela e nunca é exibida.

Se o perfil escolhido for psicólogo, a configuração de atendimento é criada
junto, na mesma transação, com os valores iniciais (D-E4-2). Isso acontece
dentro do ServicoUsuario, que este comando usa.
"""

from __future__ import annotations

import sys
from getpass import getpass
from typing import Callable

from app.db import transacao
from app.erros import ErroNegocio
from app.modulos.usuarios.repositorio import RepositorioUsuario
from app.modulos.usuarios.schemas import (
    UsuarioCriar,
    normalizar_crp,
    normalizar_email,
    normalizar_nome,
)
from app.modulos.usuarios.servico import ServicoUsuario
from app.seguranca.senha import validar_forca

PERFIS = {"1": "psicologo", "2": "secretaria", "3": "administrador"}


def _perguntar(pergunta: str, validar: Callable[[str], object], ler=input):
    """Repete a pergunta até a resposta passar na validação."""
    while True:
        try:
            return validar(ler(pergunta))
        except ValueError as erro:
            print(f"  {erro}")


def _escolher_perfil(texto: str) -> str:
    perfil = PERFIS.get(texto.strip())
    if perfil is None:
        raise ValueError("Digite 1, 2 ou 3.")
    return perfil


def _exigir_crp(texto: str) -> str:
    crp = normalizar_crp(texto)
    if crp is None:
        raise ValueError("O CRP é obrigatório para o perfil psicólogo.")
    return crp


def _ler_senha() -> str:
    while True:
        senha = _perguntar("Senha: ", validar_forca, ler=getpass)
        if getpass("Repita a senha: ") == senha:
            return senha
        print("  As senhas não conferem. Tente de novo.")


def _ja_existe_administrativo() -> bool:
    with transacao() as conexao:
        return RepositorioUsuario(conexao).existe_administrativo()


def main() -> int:
    try:
        if _ja_existe_administrativo():
            print(
                "Já existe um usuário com acesso administrativo. Os próximos usuários "
                "devem ser criados pelo sistema, por quem tem esse acesso."
            )
            return 1

        print("Criação do primeiro usuário, com acesso administrativo.\n")
        nome = _perguntar("Nome: ", normalizar_nome)
        email = _perguntar("E-mail: ", normalizar_email)
        perfil = _perguntar(
            "Perfil (1 = psicólogo, 2 = secretária, 3 = administrador): ", _escolher_perfil
        )
        crp = _perguntar("CRP: ", _exigir_crp) if perfil == "psicologo" else None
        senha = _ler_senha()

        dados = UsuarioCriar(
            nome=nome,
            email=email,
            senha=senha,
            perfil=perfil,
            acesso_administrativo=True,
            crp=crp,
        )
        with transacao() as conexao:
            criado = ServicoUsuario(conexao).criar_primeiro_administrador(dados)
    except ErroNegocio as erro:
        print(erro.mensagem)
        return 1
    except (KeyboardInterrupt, EOFError):
        print("\nOperação cancelada.")
        return 1

    print(f"\nUsuário criado: {criado['nome']} ({criado['email']}).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
