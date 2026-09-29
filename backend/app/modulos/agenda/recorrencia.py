"""Geração das datas de uma série recorrente (V12).

Funções puras, sem banco, para serem testadas isoladamente.

As ocorrências somam 7 ou 14 dias no horário local, mantendo o mesmo horário
de relógio, e só no fim recebem o fuso. Somar dias num instante absoluto (UTC)
deslocaria a série em uma hora sempre que o fuso mudasse de deslocamento, por
exemplo num horário de verão.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

INTERVALO_EM_DIAS = {"semanal": 7, "quinzenal": 14}

Ocorrencia = tuple[datetime, datetime]


def gerar_ocorrencias(
    inicio: datetime,
    fim: datetime,
    frequencia: str,
    data_final: date,
    fuso: ZoneInfo,
) -> list[Ocorrencia]:
    """Lista (inicio, fim) de cada ocorrência, da primeira até a data final, inclusiva.

    A primeira ocorrência é o próprio inicio informado. A data final é
    comparada com a data local de início de cada ocorrência. Se ela for
    anterior à primeira data, a lista volta vazia.
    """
    passo = timedelta(days=INTERVALO_EM_DIAS[frequencia])
    # Horário de relógio, sem fuso
    inicio_local = inicio.astimezone(fuso).replace(tzinfo=None)
    fim_local = fim.astimezone(fuso).replace(tzinfo=None)

    ocorrencias = []
    deslocamento = timedelta(0)
    while (inicio_local + deslocamento).date() <= data_final:
        ocorrencias.append(
            (
                (inicio_local + deslocamento).replace(tzinfo=fuso),
                (fim_local + deslocamento).replace(tzinfo=fuso),
            )
        )
        deslocamento += passo
    return ocorrencias


def colisoes_entre_si(ocorrencias: list[Ocorrencia]) -> set[int]:
    """Índices das ocorrências que se sobrepõem a outra da mesma série.

    Intervalos [inicio, fim), como no EXCLUDE do banco: encostar não é colidir.
    """
    ordenadas = sorted(range(len(ocorrencias)), key=lambda i: ocorrencias[i][0])
    colidem: set[int] = set()
    for posicao, atual in enumerate(ordenadas):
        for seguinte in ordenadas[posicao + 1:]:
            if ocorrencias[seguinte][0] >= ocorrencias[atual][1]:
                break
            colidem.update((atual, seguinte))
    return colidem
