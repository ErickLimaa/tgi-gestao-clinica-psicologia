"""Tradução dos erros do PostgreSQL para os erros de negócio do backend.

O banco é a última barreira de integridade. Quando ele recusa uma operação,
esta camada transforma o código do erro (SQLSTATE) e o nome da restrição em
uma mensagem que faz sentido para quem está usando o sistema.

Os nomes das restrições vêm do script 001_criacao_banco.sql.
"""

from __future__ import annotations

import psycopg

from app.erros import BancoIndisponivel, Conflito, ErroNegocio, RegraViolada

# SQLSTATEs usados pelo modelo
UNIQUE_VIOLATION = "23505"
FOREIGN_KEY_VIOLATION = "23503"
NOT_NULL_VIOLATION = "23502"
CHECK_VIOLATION = "23514"
EXCLUSION_VIOLATION = "23P01"
RESTRICT_VIOLATION = "23001"  # usado pelos triggers de imutabilidade

# Mensagem específica por restrição, quando dá para explicar melhor que o padrão
MENSAGENS_POR_RESTRICAO: dict[str, tuple[type[ErroNegocio], str]] = {
    # Unicidade
    "uq_usuario_email": (Conflito, "Este e-mail já está cadastrado."),
    "uq_usuario_crp": (Conflito, "Este CRP já está cadastrado."),
    "uq_paciente_cpf": (Conflito, "Este CPF já está cadastrado."),
    "uq_configuracao_atendimento_psicologo": (
        Conflito,
        "Este psicólogo já tem uma configuração de atendimento.",
    ),
    "uq_horario_atendimento_inicio": (
        Conflito,
        "Já existe um bloco de atendimento começando nesse horário.",
    ),
    "uq_integracao_google_usuario": (
        Conflito,
        "Este usuário já tem uma integração com o Google.",
    ),
    "uq_responsavel_legal_paciente_cpf": (
        Conflito,
        "Já existe um responsável com este CPF cadastrado para o paciente.",
    ),
    "uq_agendamento_google_event": (
        Conflito,
        "Este evento do Google já está vinculado a outro agendamento.",
    ),
    "uq_prontuario_paciente": (Conflito, "Este paciente já tem prontuário."),
    "uq_sessao_agendamento": (Conflito, "Este atendimento já tem sessão registrada."),
    "uq_cobranca_agendamento": (Conflito, "Este atendimento já tem cobrança."),
    # Sobreposição de horários
    "ex_agendamento_sobreposicao": (
        Conflito,
        "Este horário já está ocupado na agenda do psicólogo.",
    ),
    # Regras de domínio mais comuns
    "ck_usuario_email_minusculo": (RegraViolada, "O e-mail deve ser gravado em minúsculas."),
    "ck_usuario_crp": (
        RegraViolada,
        "O CRP é obrigatório para psicólogos e não deve ser informado para os demais perfis.",
    ),
    "ck_usuario_administrador": (
        RegraViolada,
        "O perfil administrador exige acesso administrativo.",
    ),
    "ck_usuario_psicologo_administrativo": (
        RegraViolada,
        "O perfil psicólogo exige acesso administrativo.",
    ),
    "ck_paciente_cpf_formato": (RegraViolada, "O CPF deve ter 11 dígitos, sem pontos nem traço."),
    "ck_paciente_textos": (
        RegraViolada,
        "Nome completo e telefone são obrigatórios, e nenhum texto informado pode ficar em branco.",
    ),
    "ck_paciente_valor": (RegraViolada, "O valor da sessão não pode ser negativo."),
    "ck_paciente_contato_emergencia": (
        RegraViolada,
        "Informe o nome e o telefone do contato de emergência, ou nenhum dos dois.",
    ),
    "ck_responsavel_legal_textos": (
        RegraViolada,
        "Nome e telefone do responsável são obrigatórios.",
    ),
    "ck_responsavel_legal_cpf_formato": (
        RegraViolada,
        "O CPF do responsável deve ter 11 dígitos, sem pontos nem traço.",
    ),
    "ck_responsavel_legal_vinculo": (
        RegraViolada,
        "O vínculo do responsável deve ser mãe, pai, tutor, curador ou outro.",
    ),
    "ck_paciente_inativacao": (
        RegraViolada,
        "Paciente ativo não pode ter data de inativação, e paciente inativo precisa ter.",
    ),
    "ck_integracao_google_textos": (
        RegraViolada,
        "O identificador da agenda do Google não pode ficar em branco.",
    ),
    "ck_agendamento_periodo": (RegraViolada, "O fim do atendimento deve ser depois do início."),
    "ck_agendamento_modalidade": (
        RegraViolada,
        "A modalidade do atendimento deve ser presencial ou online.",
    ),
    "ck_agendamento_status": (
        RegraViolada,
        "A situação do agendamento deve ser agendado, confirmado, realizado, cancelado ou falta.",
    ),
    "ck_agendamento_origem": (
        RegraViolada,
        "A origem do cancelamento deve ser o paciente ou o profissional.",
    ),
    "ck_agendamento_cancelamento": (
        RegraViolada,
        "Cancelamento exige data e origem, e só se aplica a agendamento cancelado.",
    ),
    "ck_prontuario_situacao": (
        RegraViolada,
        "A situação do prontuário deve ser em acompanhamento ou encerrado.",
    ),
    "ck_prontuario_encerramento_motivo": (
        RegraViolada,
        "O motivo do encerramento deve ser alta, encaminhamento, desistência ou outro.",
    ),
    "ck_sessao_situacao": (
        RegraViolada,
        "A situação do registro da sessão deve ser rascunho ou finalizado.",
    ),
    "ck_sessao_finalizacao": (
        RegraViolada,
        "Para finalizar a sessão é preciso o registro de evolução, e os tópicos são apagados.",
    ),
    "ck_cobranca_cancelamento": (
        RegraViolada,
        "Cobrança cancelada exige um motivo de cancelamento.",
    ),
    "ck_cobranca_valor": (RegraViolada, "O valor da cobrança não pode ser negativo."),
    "ck_cobranca_motivo": (
        RegraViolada,
        "O motivo do cancelamento deve ser isenção, cancelamento no prazo, cancelamento "
        "pelo profissional, erro de lançamento ou outro.",
    ),
    "ck_pagamento_valor": (RegraViolada, "O valor do pagamento deve ser maior que zero."),
    "ck_pagamento_forma": (
        RegraViolada,
        "A forma de pagamento deve ser pix, dinheiro, cartão de débito, cartão de crédito "
        "ou transferência.",
    ),
}

MENSAGENS_PADRAO: dict[str, tuple[type[ErroNegocio], str]] = {
    UNIQUE_VIOLATION: (Conflito, "Já existe um registro com esses dados."),
    EXCLUSION_VIOLATION: (Conflito, "Este horário já está ocupado na agenda do psicólogo."),
    FOREIGN_KEY_VIOLATION: (
        Conflito,
        "Existe registro vinculado, ou o registro informado não existe.",
    ),
    CHECK_VIOLATION: (RegraViolada, "Os dados informados ferem uma regra do sistema."),
    NOT_NULL_VIOLATION: (RegraViolada, "Faltou preencher um campo obrigatório."),
}


def traduzir_erro(erro: Exception) -> ErroNegocio:
    """Transforma um erro do psycopg no erro de negócio correspondente."""
    if isinstance(erro, ErroNegocio):
        return erro

    if isinstance(erro, psycopg.OperationalError):
        return BancoIndisponivel("Não foi possível falar com o banco de dados.")

    estado = getattr(erro, "sqlstate", None)
    diagnostico = getattr(erro, "diag", None)
    restricao = getattr(diagnostico, "constraint_name", None)
    mensagem_do_banco = getattr(diagnostico, "message_primary", None)

    if restricao and restricao in MENSAGENS_POR_RESTRICAO:
        classe, mensagem = MENSAGENS_POR_RESTRICAO[restricao]
        return classe(mensagem)

    # Os triggers de imutabilidade já trazem uma mensagem pronta para o usuário
    if estado == RESTRICT_VIOLATION:
        return Conflito(mensagem_do_banco or "Esta operação não é permitida neste registro.")

    if estado == CHECK_VIOLATION and mensagem_do_banco and restricao is None:
        # Exceções levantadas por trigger com ERRCODE de check, como a regra da sessão
        return RegraViolada(mensagem_do_banco)

    if estado in MENSAGENS_PADRAO:
        classe, mensagem = MENSAGENS_PADRAO[estado]
        return classe(mensagem)

    return BancoIndisponivel("Erro inesperado no banco de dados.")
