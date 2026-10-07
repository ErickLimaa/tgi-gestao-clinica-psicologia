"""Horários livres na grade: funções puras, testadas sem banco.

Livre é o trecho de um bloco de horario_atendimento que não toca nenhum
agendamento não cancelado e que ainda não passou. O resultado são intervalos,
e não horários do tamanho de uma sessão: assim não há regra de alinhamento a
inventar (decisão B da Etapa 11). O intervalo segue o [) da agenda.

Nasceu no módulo da IA (Etapa 11) e passou para a agenda na F3.1, porque a
tela de agendamento também o usa (GET /api/usuarios/{id}/horarios-livres). A
IA importa daqui, como a agenda importa o financeiro/regras.py: são funções
puras, e nenhum serviço importa outro. Assim a tela e o assistente sempre dão
a mesma resposta.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo


def _proximo_minuto(momento: datetime) -> datetime:
    """Arredonda para cima, para o intervalo não começar em 10:37:12,5."""
    redondo = momento.replace(second=0, microsecond=0)
    return redondo if redondo == momento else redondo + timedelta(minutes=1)


def _subtrair(
    livres: list[tuple[datetime, datetime]], inicio: datetime, fim: datetime
) -> list[tuple[datetime, datetime]]:
    """Tira [inicio, fim) de cada intervalo livre."""
    resultado = []
    for livre_inicio, livre_fim in livres:
        if fim <= livre_inicio or inicio >= livre_fim:
            resultado.append((livre_inicio, livre_fim))
            continue
        if livre_inicio < inicio:
            resultado.append((livre_inicio, inicio))
        if fim < livre_fim:
            resultado.append((fim, livre_fim))
    return resultado


def intervalos_livres(
    blocos: list[dict],
    ocupados: list[tuple[datetime, datetime]],
    de: date,
    ate: date,
    agora: datetime,
    fuso: ZoneInfo,
) -> list[tuple[datetime, datetime]]:
    """Intervalos livres de cada dia de `de` até `ate`, as duas datas incluídas.

    blocos: linhas da grade (dia_semana ISO, hora_inicio, hora_fim).
    ocupados: (inicio, fim) dos agendamentos não cancelados do período.
    """
    agora = _proximo_minuto(agora)
    resultado: list[tuple[datetime, datetime]] = []
    dia = de
    while dia <= ate:
        do_dia = sorted(
            (b for b in blocos if b["dia_semana"] == dia.isoweekday()),
            key=lambda b: b["hora_inicio"],
        )
        for bloco in do_dia:
            inicio = datetime.combine(dia, bloco["hora_inicio"], tzinfo=fuso)
            fim = datetime.combine(dia, bloco["hora_fim"], tzinfo=fuso)
            livres = [(max(inicio, agora), fim)] if fim > agora else []
            for ocupado_inicio, ocupado_fim in ocupados:
                livres = _subtrair(livres, ocupado_inicio, ocupado_fim)
            resultado.extend((i, f) for i, f in livres if f > i)
        dia += timedelta(days=1)
    return sorted(resultado)
