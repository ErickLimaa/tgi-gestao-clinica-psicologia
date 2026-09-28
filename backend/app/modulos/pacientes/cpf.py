"""Limpeza e conferência do CPF de pacientes e responsáveis legais.

O CPF é gravado só com dígitos. A formatação (pontos e traço) é papel da
interface.

A conferência do dígito verificador é ligada pela variável VALIDAR_DIGITO_CPF,
que nasce desligada (D-E5-4). Desligada, vale só a regra do banco, de 11
dígitos, o que permite usar CPFs inventados nos testes e na demonstração.
"""

from __future__ import annotations

import re

from app import config as modulo_config

# Separadores que o usuário costuma digitar: 123.456.789-09
SEPARADORES = str.maketrans("", "", ".- ")

_ONZE_DIGITOS = re.compile(r"[0-9]{11}")


def limpar_cpf(valor: str) -> str:
    """Remove ponto, traço e espaço. Qualquer outro caractere é mantido."""
    return valor.strip().translate(SEPARADORES)


def _digito(parcial: str) -> int:
    """Calcula um dígito verificador a partir dos dígitos anteriores."""
    peso_inicial = len(parcial) + 1
    soma = sum(int(digito) * (peso_inicial - posicao) for posicao, digito in enumerate(parcial))
    resto = soma * 10 % 11
    return 0 if resto == 10 else resto


def digito_verificador_confere(cpf: str) -> bool:
    """Confere os dois dígitos verificadores de um CPF com 11 dígitos."""
    if not _ONZE_DIGITOS.fullmatch(cpf):
        return False
    return cpf[9] == str(_digito(cpf[:9])) and cpf[10] == str(_digito(cpf[:10]))


def todos_digitos_iguais(cpf: str) -> bool:
    """CPFs como 111.111.111-11 passam no cálculo do dígito, mas não existem."""
    return len(set(cpf)) == 1


def normalizar_cpf(valor: str | None) -> str | None:
    """Usada pelos schemas. CPF vazio vira None, porque o campo é opcional.

    Levanta ValueError com a mensagem para o usuário quando o CPF é recusado.
    """
    if valor is None:
        return None
    cpf = limpar_cpf(valor)
    if not cpf:
        return None
    if not _ONZE_DIGITOS.fullmatch(cpf):
        raise ValueError("O CPF deve ter 11 dígitos.")

    # Lido a cada chamada, e não na importação, para os testes poderem ligar
    # e desligar a conferência.
    if modulo_config.config.validar_digito_cpf:
        if todos_digitos_iguais(cpf):
            raise ValueError("Este CPF não é válido: todos os dígitos são iguais.")
        if not digito_verificador_confere(cpf):
            raise ValueError("Este CPF não é válido. Confira os números digitados.")
    return cpf
