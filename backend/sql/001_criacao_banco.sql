-- =====================================================
-- Sistema de Gestão para Clínicas de Psicologia
-- Script 001 - Criação do banco de dados
-- Fonte: modelo_fisico_final.md
-- Requisito: PostgreSQL 13 ou superior
--
-- Execução recomendada em banco novo e vazio:
--   psql -v ON_ERROR_STOP=1 -d <nome_do_banco> -f 001_criacao_banco.sql
--
-- O script roda em uma única transação: se qualquer comando
-- ou a validação final falhar, nenhum objeto é criado.
-- =====================================================

SET client_encoding = 'UTF8';

BEGIN;

-- =====================================================
-- 1. EXTENSÕES
-- =====================================================

-- btree_gist: permite combinar igualdade de uuid (=) com sobreposição
-- de intervalos (&&) na restrição ex_agendamento_sobreposicao.
-- gen_random_uuid() é nativo desde o PostgreSQL 13 e dispensa extensão.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- =====================================================
-- 2. FUNÇÕES AUXILIARES
-- =====================================================

-- Nenhuma função auxiliar é necessária além das funções de trigger (seção 6).

-- =====================================================
-- 3. TABELAS
-- =====================================================
-- Convenções:
--   - ON DELETE RESTRICT em todas as FKs, exceto onde indicado CASCADE.
--   - ON UPDATE usa o comportamento padrão (NO ACTION): chaves UUID não mudam.
--   - atualizado_em é preenchido pelo backend a cada alteração.
--   - Colunas bytea recebem conteúdo já cifrado pelo backend (Fernet).

-- 3.1 usuario ------------------------------------------
CREATE TABLE usuario (
    id                     uuid         NOT NULL DEFAULT gen_random_uuid(),
    nome                   text         NOT NULL,
    email                  text         NOT NULL,
    senha_hash             text         NOT NULL,
    perfil                 text         NOT NULL,
    acesso_administrativo  boolean      NOT NULL DEFAULT false,
    crp                    text         NULL,
    ativo                  boolean      NOT NULL DEFAULT true,
    criado_em              timestamptz  NOT NULL DEFAULT now(),
    atualizado_em          timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT pk_usuario PRIMARY KEY (id),
    CONSTRAINT uq_usuario_email UNIQUE (email),
    CONSTRAINT uq_usuario_crp UNIQUE (crp),
    CONSTRAINT ck_usuario_textos CHECK (
        btrim(nome) <> ''
        AND btrim(email) <> ''
        AND btrim(senha_hash) <> ''
        AND btrim(crp) <> ''
    ),
    CONSTRAINT ck_usuario_email_minusculo CHECK (email = lower(email)),
    CONSTRAINT ck_usuario_perfil CHECK (perfil IN ('psicologo', 'secretaria', 'administrador')),
    CONSTRAINT ck_usuario_crp CHECK ((perfil = 'psicologo') = (crp IS NOT NULL)),
    CONSTRAINT ck_usuario_administrador CHECK (perfil <> 'administrador' OR acesso_administrativo)
);

-- 3.2 paciente -----------------------------------------
CREATE TABLE paciente (
    id                           uuid           NOT NULL DEFAULT gen_random_uuid(),
    nome_completo                text           NOT NULL,
    nome_social                  text           NULL,
    data_nascimento              date           NOT NULL,
    cpf                          text           NULL,
    telefone                     text           NOT NULL,
    email                        text           NULL,
    contato_emergencia_nome      text           NULL,
    contato_emergencia_telefone  text           NULL,
    valor_sessao_acordado        numeric(10,2)  NULL,
    ativo                        boolean        NOT NULL DEFAULT true,
    inativado_em                 timestamptz    NULL,
    criado_em                    timestamptz    NOT NULL DEFAULT now(),
    atualizado_em                timestamptz    NOT NULL DEFAULT now(),

    CONSTRAINT pk_paciente PRIMARY KEY (id),
    CONSTRAINT uq_paciente_cpf UNIQUE (cpf),
    CONSTRAINT ck_paciente_textos CHECK (
        btrim(nome_completo) <> ''
        AND btrim(telefone) <> ''
        AND btrim(nome_social) <> ''
        AND btrim(email) <> ''
        AND btrim(contato_emergencia_nome) <> ''
        AND btrim(contato_emergencia_telefone) <> ''
    ),
    CONSTRAINT ck_paciente_cpf_formato CHECK (cpf ~ '^[0-9]{11}$'),
    CONSTRAINT ck_paciente_valor CHECK (valor_sessao_acordado >= 0),
    CONSTRAINT ck_paciente_inativacao CHECK (ativo = (inativado_em IS NULL)),
    CONSTRAINT ck_paciente_contato_emergencia CHECK (
        (contato_emergencia_nome IS NULL) = (contato_emergencia_telefone IS NULL)
    )
);

-- 3.3 configuracao_atendimento -------------------------
CREATE TABLE configuracao_atendimento (
    id                               uuid         NOT NULL DEFAULT gen_random_uuid(),
    psicologo_id                     uuid         NOT NULL,
    duracao_sessao_minutos           smallint     NOT NULL,
    antecedencia_cancelamento_horas  smallint     NOT NULL,
    cobra_cancelamento_tardio        boolean      NOT NULL,
    cobra_falta                      boolean      NOT NULL,
    criado_em                        timestamptz  NOT NULL DEFAULT now(),
    atualizado_em                    timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT pk_configuracao_atendimento PRIMARY KEY (id),
    CONSTRAINT fk_configuracao_atendimento_psicologo FOREIGN KEY (psicologo_id)
        REFERENCES usuario (id) ON DELETE RESTRICT,
    CONSTRAINT uq_configuracao_atendimento_psicologo UNIQUE (psicologo_id),
    CONSTRAINT ck_configuracao_atendimento_duracao CHECK (duracao_sessao_minutos > 0),
    CONSTRAINT ck_configuracao_atendimento_antecedencia CHECK (antecedencia_cancelamento_horas >= 0)
);

-- 3.4 horario_atendimento ------------------------------
CREATE TABLE horario_atendimento (
    id             uuid         NOT NULL DEFAULT gen_random_uuid(),
    psicologo_id   uuid         NOT NULL,
    dia_semana     smallint     NOT NULL,
    hora_inicio    time         NOT NULL,
    hora_fim       time         NOT NULL,
    criado_em      timestamptz  NOT NULL DEFAULT now(),
    atualizado_em  timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT pk_horario_atendimento PRIMARY KEY (id),
    CONSTRAINT fk_horario_atendimento_psicologo FOREIGN KEY (psicologo_id)
        REFERENCES usuario (id) ON DELETE RESTRICT,
    CONSTRAINT uq_horario_atendimento_inicio UNIQUE (psicologo_id, dia_semana, hora_inicio),
    CONSTRAINT ck_horario_atendimento_dia CHECK (dia_semana BETWEEN 1 AND 7),
    CONSTRAINT ck_horario_atendimento_periodo CHECK (hora_fim > hora_inicio)
);

-- 3.5 integracao_google --------------------------------
CREATE TABLE integracao_google (
    id                     uuid         NOT NULL DEFAULT gen_random_uuid(),
    usuario_id             uuid         NOT NULL,
    google_calendar_id     text         NOT NULL,
    refresh_token_cifrado  bytea        NOT NULL,
    ativa                  boolean      NOT NULL DEFAULT true,
    conectada_em           timestamptz  NOT NULL DEFAULT now(),
    criado_em              timestamptz  NOT NULL DEFAULT now(),
    atualizado_em          timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT pk_integracao_google PRIMARY KEY (id),
    CONSTRAINT fk_integracao_google_usuario FOREIGN KEY (usuario_id)
        REFERENCES usuario (id) ON DELETE RESTRICT,
    CONSTRAINT uq_integracao_google_usuario UNIQUE (usuario_id),
    CONSTRAINT ck_integracao_google_textos CHECK (btrim(google_calendar_id) <> '')
);

-- 3.6 responsavel_legal --------------------------------
CREATE TABLE responsavel_legal (
    id                          uuid         NOT NULL DEFAULT gen_random_uuid(),
    paciente_id                 uuid         NOT NULL,
    nome                        text         NOT NULL,
    cpf                         text         NULL,
    telefone                    text         NOT NULL,
    vinculo                     text         NOT NULL,
    autorizacao_atendimento_em  date         NULL,
    criado_em                   timestamptz  NOT NULL DEFAULT now(),
    atualizado_em               timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT pk_responsavel_legal PRIMARY KEY (id),
    CONSTRAINT fk_responsavel_legal_paciente FOREIGN KEY (paciente_id)
        REFERENCES paciente (id) ON DELETE CASCADE,
    CONSTRAINT uq_responsavel_legal_paciente_cpf UNIQUE (paciente_id, cpf),
    CONSTRAINT ck_responsavel_legal_textos CHECK (btrim(nome) <> '' AND btrim(telefone) <> ''),
    CONSTRAINT ck_responsavel_legal_cpf_formato CHECK (cpf ~ '^[0-9]{11}$'),
    CONSTRAINT ck_responsavel_legal_vinculo CHECK (vinculo IN ('mae', 'pai', 'tutor', 'curador', 'outro'))
);

-- 3.7 agendamento --------------------------------------
CREATE TABLE agendamento (
    id                      uuid         NOT NULL DEFAULT gen_random_uuid(),
    paciente_id             uuid         NOT NULL,
    psicologo_id            uuid         NOT NULL,
    inicio                  timestamptz  NOT NULL,
    fim                     timestamptz  NOT NULL,
    modalidade              text         NOT NULL,
    status                  text         NOT NULL DEFAULT 'agendado',
    cancelado_em            timestamptz  NULL,
    origem_cancelamento     text         NULL,
    grupo_recorrencia_id    uuid         NULL,
    google_event_id         text         NULL,
    google_sincronizado_em  timestamptz  NULL,
    criado_em               timestamptz  NOT NULL DEFAULT now(),
    atualizado_em           timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT pk_agendamento PRIMARY KEY (id),
    CONSTRAINT fk_agendamento_paciente FOREIGN KEY (paciente_id)
        REFERENCES paciente (id) ON DELETE RESTRICT,
    CONSTRAINT fk_agendamento_psicologo FOREIGN KEY (psicologo_id)
        REFERENCES usuario (id) ON DELETE RESTRICT,
    CONSTRAINT uq_agendamento_google_event UNIQUE (google_event_id),
    CONSTRAINT ck_agendamento_periodo CHECK (fim > inicio),
    CONSTRAINT ck_agendamento_modalidade CHECK (modalidade IN ('presencial', 'online')),
    CONSTRAINT ck_agendamento_status CHECK (
        status IN ('agendado', 'confirmado', 'realizado', 'cancelado', 'falta')
    ),
    CONSTRAINT ck_agendamento_origem CHECK (origem_cancelamento IN ('paciente', 'profissional')),
    CONSTRAINT ck_agendamento_cancelamento CHECK (
        (status = 'cancelado' AND cancelado_em IS NOT NULL AND origem_cancelamento IS NOT NULL)
        OR
        (status <> 'cancelado' AND cancelado_em IS NULL AND origem_cancelamento IS NULL)
    ),
    -- Intervalo '[)': inclui o início e exclui o fim, permitindo sessões encostadas.
    -- Agendamentos cancelados liberam o horário; faltas continuam ocupando.
    CONSTRAINT ex_agendamento_sobreposicao EXCLUDE USING gist (
        psicologo_id WITH =,
        tstzrange(inicio, fim, '[)') WITH &&
    ) WHERE (status <> 'cancelado')
);

-- 3.8 prontuario ---------------------------------------
CREATE TABLE prontuario (
    id                        uuid         NOT NULL DEFAULT gen_random_uuid(),
    paciente_id               uuid         NOT NULL,
    psicologo_responsavel_id  uuid         NOT NULL,
    data_abertura             date         NOT NULL,
    demanda_inicial           bytea        NULL,
    objetivos_trabalho        bytea        NULL,
    situacao                  text         NOT NULL DEFAULT 'em_acompanhamento',
    criado_em                 timestamptz  NOT NULL DEFAULT now(),
    atualizado_em             timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT pk_prontuario PRIMARY KEY (id),
    CONSTRAINT fk_prontuario_paciente FOREIGN KEY (paciente_id)
        REFERENCES paciente (id) ON DELETE RESTRICT,
    CONSTRAINT fk_prontuario_psicologo_responsavel FOREIGN KEY (psicologo_responsavel_id)
        REFERENCES usuario (id) ON DELETE RESTRICT,
    CONSTRAINT uq_prontuario_paciente UNIQUE (paciente_id),
    CONSTRAINT ck_prontuario_situacao CHECK (situacao IN ('em_acompanhamento', 'encerrado'))
);

-- 3.9 prontuario_encerramento --------------------------
-- Tabela imutável: sem atualizado_em (ver trg_prontuario_encerramento_somente_insercao).
CREATE TABLE prontuario_encerramento (
    id                 uuid         NOT NULL DEFAULT gen_random_uuid(),
    prontuario_id      uuid         NOT NULL,
    data_encerramento  date         NOT NULL,
    motivo             text         NOT NULL,
    observacoes        bytea        NULL,
    registrado_por     uuid         NOT NULL,
    criado_em          timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT pk_prontuario_encerramento PRIMARY KEY (id),
    CONSTRAINT fk_prontuario_encerramento_prontuario FOREIGN KEY (prontuario_id)
        REFERENCES prontuario (id) ON DELETE RESTRICT,
    CONSTRAINT fk_prontuario_encerramento_registrado_por FOREIGN KEY (registrado_por)
        REFERENCES usuario (id) ON DELETE RESTRICT,
    CONSTRAINT ck_prontuario_encerramento_motivo CHECK (
        motivo IN ('alta', 'encaminhamento', 'desistencia', 'outro')
    )
);

-- 3.10 sessao ------------------------------------------
CREATE TABLE sessao (
    id                 uuid         NOT NULL DEFAULT gen_random_uuid(),
    agendamento_id     uuid         NOT NULL,
    anotacoes_topicos  bytea        NULL,
    registro_evolucao  bytea        NULL,
    situacao_registro  text         NOT NULL DEFAULT 'rascunho',
    finalizado_por     uuid         NULL,
    finalizado_em      timestamptz  NULL,
    criado_em          timestamptz  NOT NULL DEFAULT now(),
    atualizado_em      timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT pk_sessao PRIMARY KEY (id),
    CONSTRAINT fk_sessao_agendamento FOREIGN KEY (agendamento_id)
        REFERENCES agendamento (id) ON DELETE RESTRICT,
    CONSTRAINT fk_sessao_finalizado_por FOREIGN KEY (finalizado_por)
        REFERENCES usuario (id) ON DELETE RESTRICT,
    CONSTRAINT uq_sessao_agendamento UNIQUE (agendamento_id),
    CONSTRAINT ck_sessao_situacao CHECK (situacao_registro IN ('rascunho', 'finalizado')),
    CONSTRAINT ck_sessao_finalizacao CHECK (
        (situacao_registro = 'rascunho'
            AND finalizado_por IS NULL
            AND finalizado_em IS NULL)
        OR
        (situacao_registro = 'finalizado'
            AND registro_evolucao IS NOT NULL
            AND finalizado_por IS NOT NULL
            AND finalizado_em IS NOT NULL
            AND anotacoes_topicos IS NULL)
    )
);

-- 3.11 sessao_adendo -----------------------------------
-- Tabela imutável: sem atualizado_em (ver trg_sessao_adendo_somente_insercao).
CREATE TABLE sessao_adendo (
    id         uuid         NOT NULL DEFAULT gen_random_uuid(),
    sessao_id  uuid         NOT NULL,
    texto      bytea        NOT NULL,
    autor_id   uuid         NOT NULL,
    criado_em  timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT pk_sessao_adendo PRIMARY KEY (id),
    CONSTRAINT fk_sessao_adendo_sessao FOREIGN KEY (sessao_id)
        REFERENCES sessao (id) ON DELETE RESTRICT,
    CONSTRAINT fk_sessao_adendo_autor FOREIGN KEY (autor_id)
        REFERENCES usuario (id) ON DELETE RESTRICT
);

-- 3.12 interacao_ia ------------------------------------
-- Sem criado_em/atualizado_em: usa solicitado_em e decidido_em.
-- A IA atua apenas como assistente de gestão: consulta números agregados
-- e propõe agendamentos. Não há vínculo com sessao nem com paciente.
CREATE TABLE interacao_ia (
    id              uuid         NOT NULL DEFAULT gen_random_uuid(),
    usuario_id      uuid         NOT NULL,
    tipo_uso        text         NOT NULL,
    funcao_chamada  text         NULL,
    modelo          text         NOT NULL,
    solicitado_em   timestamptz  NOT NULL DEFAULT now(),
    resultado       text         NOT NULL DEFAULT 'pendente',
    decidido_em     timestamptz  NULL,
    tokens_entrada  integer      NULL,
    tokens_saida    integer      NULL,

    CONSTRAINT pk_interacao_ia PRIMARY KEY (id),
    CONSTRAINT fk_interacao_ia_usuario FOREIGN KEY (usuario_id)
        REFERENCES usuario (id) ON DELETE RESTRICT,
    CONSTRAINT ck_interacao_ia_textos CHECK (
        btrim(modelo) <> ''
        AND btrim(funcao_chamada) <> ''
    ),
    CONSTRAINT ck_interacao_ia_tipo CHECK (tipo_uso IN ('consulta_gestao', 'sugestao_agenda')),
    CONSTRAINT ck_interacao_ia_resultado CHECK (
        resultado IN ('pendente', 'respondido', 'aprovado', 'aprovado_com_edicao',
                      'descartado', 'fora_escopo', 'erro')
    ),
    -- Consulta se encerra na resposta; sugestão aguarda a decisão do profissional.
    CONSTRAINT ck_interacao_ia_coerencia CHECK (
        (tipo_uso = 'consulta_gestao'
            AND resultado IN ('respondido', 'fora_escopo', 'erro'))
        OR
        (tipo_uso = 'sugestao_agenda'
            AND resultado IN ('pendente', 'aprovado', 'aprovado_com_edicao',
                              'descartado', 'fora_escopo', 'erro'))
    ),
    -- Só há função registrada quando o modelo chegou a acionar o backend.
    CONSTRAINT ck_interacao_ia_funcao CHECK (
        resultado IN ('fora_escopo', 'erro') OR funcao_chamada IS NOT NULL
    ),
    CONSTRAINT ck_interacao_ia_decisao CHECK (
        (resultado IN ('aprovado', 'aprovado_com_edicao', 'descartado')) = (decidido_em IS NOT NULL)
    ),
    CONSTRAINT ck_interacao_ia_ordem CHECK (decidido_em >= solicitado_em),
    CONSTRAINT ck_interacao_ia_tokens CHECK (tokens_entrada >= 0 AND tokens_saida >= 0)
);

-- 3.13 cobranca ----------------------------------------
CREATE TABLE cobranca (
    id                   uuid           NOT NULL DEFAULT gen_random_uuid(),
    agendamento_id       uuid           NOT NULL,
    valor                numeric(10,2)  NOT NULL,
    data_vencimento      date           NULL,
    cancelada            boolean        NOT NULL DEFAULT false,
    motivo_cancelamento  text           NULL,
    criado_em            timestamptz    NOT NULL DEFAULT now(),
    atualizado_em        timestamptz    NOT NULL DEFAULT now(),

    CONSTRAINT pk_cobranca PRIMARY KEY (id),
    CONSTRAINT fk_cobranca_agendamento FOREIGN KEY (agendamento_id)
        REFERENCES agendamento (id) ON DELETE RESTRICT,
    CONSTRAINT uq_cobranca_agendamento UNIQUE (agendamento_id),
    CONSTRAINT ck_cobranca_valor CHECK (valor >= 0),
    CONSTRAINT ck_cobranca_motivo CHECK (
        motivo_cancelamento IN ('isencao', 'cancelamento_no_prazo', 'cancelamento_pelo_profissional',
                                'erro_lancamento', 'outro')
    ),
    CONSTRAINT ck_cobranca_cancelamento CHECK (cancelada = (motivo_cancelamento IS NOT NULL))
);

-- 3.14 pagamento ---------------------------------------
CREATE TABLE pagamento (
    id               uuid           NOT NULL DEFAULT gen_random_uuid(),
    cobranca_id      uuid           NOT NULL,
    valor            numeric(10,2)  NOT NULL,
    data_pagamento   date           NOT NULL,
    forma_pagamento  text           NOT NULL,
    registrado_por   uuid           NOT NULL,
    criado_em        timestamptz    NOT NULL DEFAULT now(),
    atualizado_em    timestamptz    NOT NULL DEFAULT now(),

    CONSTRAINT pk_pagamento PRIMARY KEY (id),
    CONSTRAINT fk_pagamento_cobranca FOREIGN KEY (cobranca_id)
        REFERENCES cobranca (id) ON DELETE RESTRICT,
    CONSTRAINT fk_pagamento_registrado_por FOREIGN KEY (registrado_por)
        REFERENCES usuario (id) ON DELETE RESTRICT,
    CONSTRAINT ck_pagamento_valor CHECK (valor > 0),
    CONSTRAINT ck_pagamento_forma CHECK (
        forma_pagamento IN ('pix', 'dinheiro', 'cartao_debito', 'cartao_credito', 'transferencia')
    )
);

-- 3.15 log_auditoria -----------------------------------
-- Tabela imutável: sem criado_em/atualizado_em, usa ocorrido_em
-- (ver trg_log_auditoria_somente_insercao).
CREATE TABLE log_auditoria (
    id           bigint       NOT NULL GENERATED ALWAYS AS IDENTITY,
    usuario_id   uuid         NULL,
    acao         text         NOT NULL,
    entidade     text         NOT NULL,
    entidade_id  uuid         NULL,
    origem       text         NOT NULL DEFAULT 'interface',
    ocorrido_em  timestamptz  NOT NULL DEFAULT now(),
    ip           inet         NULL,

    CONSTRAINT pk_log_auditoria PRIMARY KEY (id),
    CONSTRAINT fk_log_auditoria_usuario FOREIGN KEY (usuario_id)
        REFERENCES usuario (id) ON DELETE RESTRICT,
    CONSTRAINT ck_log_auditoria_origem CHECK (origem IN ('interface', 'assistente_ia')),
    CONSTRAINT ck_log_auditoria_acao CHECK (
        acao IN ('login', 'login_falho', 'visualizar', 'criar', 'editar', 'excluir', 'exportar')
    ),
    CONSTRAINT ck_log_auditoria_entidade CHECK (
        entidade IN ('usuario', 'configuracao_atendimento', 'horario_atendimento', 'paciente',
                     'responsavel_legal', 'agendamento', 'prontuario', 'prontuario_encerramento',
                     'sessao', 'sessao_adendo', 'cobranca', 'pagamento', 'integracao_google',
                     'interacao_ia', 'log_auditoria')
    ),
    CONSTRAINT ck_log_auditoria_usuario CHECK (acao = 'login_falho' OR usuario_id IS NOT NULL)
);

-- =====================================================
-- 4. CONSTRAINTS ADICIONAIS
-- =====================================================

-- Nenhuma: todas as constraints (PK, FK, UNIQUE, CHECK e EXCLUDE)
-- foram declaradas junto com as tabelas, com nomes explícitos.

-- =====================================================
-- 5. ÍNDICES
-- =====================================================
-- Somente índices que não são criados automaticamente por
-- PRIMARY KEY, UNIQUE ou EXCLUDE.

CREATE INDEX ix_paciente_nome_completo
    ON paciente (lower(nome_completo));

CREATE INDEX ix_agendamento_psicologo_inicio
    ON agendamento (psicologo_id, inicio);

CREATE INDEX ix_agendamento_paciente_inicio
    ON agendamento (paciente_id, inicio);

CREATE INDEX ix_agendamento_grupo_recorrencia
    ON agendamento (grupo_recorrencia_id)
    WHERE grupo_recorrencia_id IS NOT NULL;

CREATE INDEX ix_prontuario_psicologo_responsavel
    ON prontuario (psicologo_responsavel_id);

CREATE INDEX ix_prontuario_encerramento_prontuario
    ON prontuario_encerramento (prontuario_id);

CREATE INDEX ix_sessao_adendo_sessao
    ON sessao_adendo (sessao_id);

CREATE INDEX ix_cobranca_vencimento_ativa
    ON cobranca (data_vencimento)
    WHERE cancelada = false;

CREATE INDEX ix_pagamento_cobranca
    ON pagamento (cobranca_id);

CREATE INDEX ix_pagamento_data
    ON pagamento (data_pagamento);

CREATE INDEX ix_log_auditoria_entidade
    ON log_auditoria (entidade, entidade_id);

CREATE INDEX ix_log_auditoria_usuario_data
    ON log_auditoria (usuario_id, ocorrido_em);

-- =====================================================
-- 6. FUNÇÕES DOS TRIGGERS
-- =====================================================

-- Regras da sessão (P2, P8):
--   INSERT: o agendamento precisa estar com status 'realizado';
--   UPDATE: sessão finalizada não muda; agendamento_id nunca muda;
--   DELETE: somente sessões em rascunho.
CREATE FUNCTION fn_sessao_regras()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_status text;
BEGIN
    IF TG_OP = 'INSERT' THEN
        -- Bloqueio compartilhado: impede que o status do agendamento
        -- seja alterado ao mesmo tempo que a sessão é incluída.
        SELECT a.status
          INTO v_status
          FROM agendamento a
         WHERE a.id = NEW.agendamento_id
           FOR SHARE;

        -- Agendamento inexistente é reportado por fk_sessao_agendamento.
        IF FOUND AND v_status <> 'realizado' THEN
            RAISE EXCEPTION 'Sessão só pode ser registrada para agendamento realizado (status atual: %).', v_status
                USING ERRCODE = 'check_violation';
        END IF;

        RETURN NEW;

    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.situacao_registro = 'finalizado' THEN
            RAISE EXCEPTION 'Sessão finalizada não pode ser alterada. Registre a correção como adendo.'
                USING ERRCODE = 'restrict_violation';
        END IF;

        IF NEW.agendamento_id IS DISTINCT FROM OLD.agendamento_id THEN
            RAISE EXCEPTION 'O agendamento vinculado a uma sessão não pode ser alterado.'
                USING ERRCODE = 'restrict_violation';
        END IF;

        RETURN NEW;

    ELSE -- DELETE
        IF OLD.situacao_registro = 'finalizado' THEN
            RAISE EXCEPTION 'Sessão finalizada não pode ser excluída.'
                USING ERRCODE = 'restrict_violation';
        END IF;

        RETURN OLD;
    END IF;
END;
$$;

-- Proteção do agendamento que já possui sessão (P2, P6):
-- impede mover o registro clínico para outro paciente, psicólogo,
-- horário ou status.
CREATE FUNCTION fn_agendamento_com_sessao()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF (NEW.paciente_id, NEW.psicologo_id, NEW.inicio, NEW.fim, NEW.status)
           IS DISTINCT FROM
       (OLD.paciente_id, OLD.psicologo_id, OLD.inicio, OLD.fim, OLD.status)
       AND EXISTS (SELECT 1 FROM sessao s WHERE s.agendamento_id = OLD.id)
    THEN
        RAISE EXCEPTION 'Agendamento com sessão registrada não pode ter paciente, psicólogo, horário ou status alterados.'
            USING ERRCODE = 'restrict_violation';
    END IF;

    RETURN NEW;
END;
$$;

-- Tabelas que aceitam somente inclusão (P11):
-- recusa qualquer UPDATE ou DELETE.
CREATE FUNCTION fn_somente_insercao()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'A tabela % aceita somente inclusão (operação % não permitida).', TG_TABLE_NAME, TG_OP
        USING ERRCODE = 'restrict_violation';
    RETURN NULL; -- nunca alcançado
END;
$$;

-- =====================================================
-- 7. TRIGGERS
-- =====================================================

-- Garante que a sessão só nasce de agendamento realizado e que,
-- depois de finalizada, não pode ser alterada nem excluída (D9).
CREATE TRIGGER trg_sessao_regras
    BEFORE INSERT OR UPDATE OR DELETE ON sessao
    FOR EACH ROW
    EXECUTE FUNCTION fn_sessao_regras();

-- Impede que um agendamento com sessão mude de paciente, psicólogo,
-- horário ou status, o que alteraria o registro clínico associado.
CREATE TRIGGER trg_agendamento_com_sessao
    BEFORE UPDATE OF paciente_id, psicologo_id, inicio, fim, status ON agendamento
    FOR EACH ROW
    EXECUTE FUNCTION fn_agendamento_com_sessao();

-- Adendos são imutáveis: correções geram um novo adendo (D9).
CREATE TRIGGER trg_sessao_adendo_somente_insercao
    BEFORE UPDATE OR DELETE ON sessao_adendo
    FOR EACH ROW
    EXECUTE FUNCTION fn_somente_insercao();

-- Encerramentos são imutáveis: a reabertura preserva o histórico (D26).
CREATE TRIGGER trg_prontuario_encerramento_somente_insercao
    BEFORE UPDATE OR DELETE ON prontuario_encerramento
    FOR EACH ROW
    EXECUTE FUNCTION fn_somente_insercao();

-- O log de auditoria não pode ser alterado nem apagado pela aplicação.
CREATE TRIGGER trg_log_auditoria_somente_insercao
    BEFORE UPDATE OR DELETE ON log_auditoria
    FOR EACH ROW
    EXECUTE FUNCTION fn_somente_insercao();

-- =====================================================
-- 8. COMENTÁRIOS
-- =====================================================

-- Usuários e CRP
COMMENT ON TABLE usuario IS
    'Pessoas que acessam o sistema. Nunca excluídas, apenas desativadas.';
COMMENT ON COLUMN usuario.senha_hash IS
    'Hash da senha (Argon2id ou bcrypt), gerado pelo backend. A senha nunca é armazenada.';
COMMENT ON COLUMN usuario.acesso_administrativo IS
    'Permite gerenciar usuários. A psicóloga autônoma usa perfil psicologo com acesso administrativo.';
COMMENT ON COLUMN usuario.crp IS
    'Registro profissional no Conselho Regional de Psicologia. Obrigatório e único para psicólogos; sem validação externa.';

-- Agenda e Google
COMMENT ON COLUMN agendamento.grupo_recorrencia_id IS
    'Agrupa as ocorrências de uma série recorrente. Sem FK: cada ocorrência é um agendamento independente.';
COMMENT ON COLUMN agendamento.google_event_id IS
    'Identificador do evento no Google Agenda. O evento usa título genérico, sem dados do paciente.';
COMMENT ON TABLE integracao_google IS
    'Autorização OAuth da conta Google do psicólogo. Sincronização somente do sistema para o Google.';
COMMENT ON COLUMN integracao_google.refresh_token_cifrado IS
    'Refresh token cifrado pelo backend (Fernet). A chave de cifragem não fica no banco.';

-- Dados clínicos cifrados
COMMENT ON TABLE prontuario IS
    'Dados clínicos. Um prontuário por paciente, criado na primeira sessão. Sem acesso da secretária.';
COMMENT ON COLUMN prontuario.demanda_inicial IS
    'Conteúdo clínico cifrado pelo backend (Fernet).';
COMMENT ON COLUMN prontuario.objetivos_trabalho IS
    'Conteúdo clínico cifrado pelo backend (Fernet).';
COMMENT ON TABLE prontuario_encerramento IS
    'Histórico imutável de encerramentos do prontuário. Aceita somente inclusão.';
COMMENT ON COLUMN prontuario_encerramento.observacoes IS
    'Conteúdo clínico cifrado pelo backend (Fernet).';
COMMENT ON TABLE sessao IS
    'Registro clínico de atendimento realizado. Após finalizado, correções somente por adendo.';
COMMENT ON COLUMN sessao.anotacoes_topicos IS
    'Tópicos digitados pelo psicólogo, cifrados pelo backend (Fernet). Apagados ao finalizar.';
COMMENT ON COLUMN sessao.registro_evolucao IS
    'Registro definitivo validado pelo psicólogo, cifrado pelo backend (Fernet).';
COMMENT ON TABLE sessao_adendo IS
    'Correções e complementos de sessão finalizada. Aceita somente inclusão.';
COMMENT ON COLUMN sessao_adendo.texto IS
    'Conteúdo clínico cifrado pelo backend (Fernet).';

-- Inteligência Artificial
COMMENT ON TABLE interacao_ia IS
    'Metadados de uso da IA e da decisão humana. Não armazena prompts nem respostas. Sem vínculo com paciente ou sessão.';
COMMENT ON COLUMN interacao_ia.tipo_uso IS
    'consulta_gestao: números agregados de agenda e finanças. sugestao_agenda: proposta de agendamento ou cancelamento sujeita a confirmação.';
COMMENT ON COLUMN interacao_ia.funcao_chamada IS
    'Nome da função acionada pelo modelo (ex.: resumo_financeiro). Nulo quando a pergunta ficou fora do escopo ou houve erro.';
COMMENT ON COLUMN interacao_ia.decidido_em IS
    'Momento em que o profissional confirmou ou descartou uma sugestão. Não se aplica a consultas.';

-- Auditoria
COMMENT ON TABLE log_auditoria IS
    'Registro de ações (quem, o quê, quando). Nunca armazena conteúdo dos registros. Aceita somente inclusão.';
COMMENT ON COLUMN log_auditoria.entidade_id IS
    'Id do registro afetado. Sem FK, pois aponta para tabelas diferentes.';
COMMENT ON COLUMN log_auditoria.origem IS
    'Caminho da ação: interface (formulário) ou assistente_ia (sugestão confirmada pelo profissional). A gravação é sempre do backend.';

-- =====================================================
-- 9. VALIDAÇÃO FINAL
-- =====================================================
-- Confere os objetos criados. Se algo divergir, a exceção
-- desfaz toda a transação.

DO $$
DECLARE
    v_tabelas_esperadas constant text[] := ARRAY[
        'usuario', 'paciente', 'configuracao_atendimento', 'horario_atendimento',
        'integracao_google', 'responsavel_legal', 'agendamento', 'prontuario',
        'prontuario_encerramento', 'sessao', 'sessao_adendo', 'interacao_ia',
        'cobranca', 'pagamento', 'log_auditoria'
    ];
    v_qtd integer;
BEGIN
    -- 15 tabelas
    SELECT count(*) INTO v_qtd
      FROM information_schema.tables
     WHERE table_schema = current_schema()
       AND table_type = 'BASE TABLE'
       AND table_name = ANY (v_tabelas_esperadas);
    IF v_qtd <> 15 THEN
        RAISE EXCEPTION 'Validação: esperadas 15 tabelas, encontradas %.', v_qtd;
    END IF;

    -- 19 chaves estrangeiras
    SELECT count(*) INTO v_qtd
      FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace
     WHERE n.nspname = current_schema()
       AND c.contype = 'f'
       AND c.conrelid::regclass::text = ANY (v_tabelas_esperadas);
    IF v_qtd <> 19 THEN
        RAISE EXCEPTION 'Validação: esperadas 19 FKs, encontradas %.', v_qtd;
    END IF;

    -- Restrição EXCLUDE
    SELECT count(*) INTO v_qtd
      FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace
     WHERE n.nspname = current_schema()
       AND c.conname = 'ex_agendamento_sobreposicao'
       AND c.contype = 'x';
    IF v_qtd <> 1 THEN
        RAISE EXCEPTION 'Validação: restrição ex_agendamento_sobreposicao não encontrada.';
    END IF;

    -- 3 funções de trigger
    SELECT count(*) INTO v_qtd
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = current_schema()
       AND p.proname IN ('fn_sessao_regras', 'fn_agendamento_com_sessao', 'fn_somente_insercao');
    IF v_qtd <> 3 THEN
        RAISE EXCEPTION 'Validação: esperadas 3 funções de trigger, encontradas %.', v_qtd;
    END IF;

    -- 5 triggers
    SELECT count(*) INTO v_qtd
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = current_schema()
       AND NOT t.tgisinternal
       AND t.tgname IN ('trg_sessao_regras', 'trg_agendamento_com_sessao',
                        'trg_sessao_adendo_somente_insercao',
                        'trg_prontuario_encerramento_somente_insercao',
                        'trg_log_auditoria_somente_insercao');
    IF v_qtd <> 5 THEN
        RAISE EXCEPTION 'Validação: esperados 5 triggers, encontrados %.', v_qtd;
    END IF;

    -- 12 índices adicionais
    SELECT count(*) INTO v_qtd
      FROM pg_indexes
     WHERE schemaname = current_schema()
       AND indexname LIKE 'ix\_%';
    IF v_qtd <> 12 THEN
        RAISE EXCEPTION 'Validação: esperados 12 índices adicionais, encontrados %.', v_qtd;
    END IF;

    RAISE NOTICE 'Validação concluída: 15 tabelas, 19 FKs, 1 EXCLUDE, 3 funções, 5 triggers e 12 índices adicionais.';
END;
$$;

COMMIT;
