-- =====================================================
-- Testes das regras do banco
-- Sistema de Gestão para Clínicas de Psicologia
--
-- O que este script faz: cria dados fictícios, tenta operações
-- que o banco deve aceitar e operações que ele deve recusar, e
-- confere o resultado de cada uma.
--
-- Nada fica gravado: o script termina em ROLLBACK.
--
-- Como rodar:
--   psql -v ON_ERROR_STOP=1 -d <nome_do_banco> -f testes_banco.sql
--
-- Leitura do resultado:
--   cada linha "OK ..." é um teste que passou;
--   qualquer "FALHOU ..." interrompe tudo e mostra o motivo.
-- =====================================================

\set ON_ERROR_STOP on

BEGIN;

-- =====================================================
-- Funções auxiliares (desaparecem no ROLLBACK)
-- =====================================================

-- Executa um comando que DEVE falhar, com o SQLSTATE informado.
CREATE FUNCTION teste_recusa(p_sql text, p_sqlstate text, p_descricao text)
RETURNS void
LANGUAGE plpgsql
AS $fn$
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN
        IF SQLSTATE = p_sqlstate THEN
            RAISE NOTICE 'OK      %', p_descricao;
            RETURN;
        END IF;
        RAISE EXCEPTION 'FALHOU  % -> erro % (esperado %): %',
            p_descricao, SQLSTATE, p_sqlstate, SQLERRM;
    END;
    RAISE EXCEPTION 'FALHOU  % -> o banco aceitou, mas deveria recusar.', p_descricao;
END;
$fn$;

-- Executa um comando que DEVE funcionar.
CREATE FUNCTION teste_aceita(p_sql text, p_descricao text)
RETURNS void
LANGUAGE plpgsql
AS $fn$
BEGIN
    EXECUTE p_sql;
    RAISE NOTICE 'OK      %', p_descricao;
EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'FALHOU  % -> o banco recusou (% - %).', p_descricao, SQLSTATE, SQLERRM;
END;
$fn$;

-- =====================================================
-- Dados fictícios usados pelos testes
-- =====================================================

INSERT INTO usuario (id, nome, email, senha_hash, perfil, acesso_administrativo, crp)
VALUES ('11111111-1111-1111-1111-111111111111', 'Psicóloga Teste',
        'psi@exemplo.com', 'hash-ficticio', 'psicologo', true, 'CRP-06/000001');

INSERT INTO usuario (id, nome, email, senha_hash, perfil)
VALUES ('22222222-2222-2222-2222-222222222222', 'Secretária Teste',
        'secretaria@exemplo.com', 'hash-ficticio', 'secretaria');

INSERT INTO paciente (id, nome_completo, data_nascimento, telefone)
VALUES ('33333333-3333-3333-3333-333333333333', 'Paciente Um', '1990-05-10', '11999990001');

INSERT INTO paciente (id, nome_completo, data_nascimento, telefone)
VALUES ('34343434-3434-3434-3434-343434343434', 'Paciente Dois', '2015-03-02', '11999990002');

-- Agendamento futuro, ainda sem sessão
INSERT INTO agendamento (id, paciente_id, psicologo_id, inicio, fim, modalidade)
VALUES ('44444444-4444-4444-4444-444444444444',
        '33333333-3333-3333-3333-333333333333',
        '11111111-1111-1111-1111-111111111111',
        '2026-10-05 14:00-03', '2026-10-05 15:00-03', 'presencial');

-- Agendamento já realizado, usado nos testes de sessão
INSERT INTO agendamento (id, paciente_id, psicologo_id, inicio, fim, modalidade, status)
VALUES ('55555555-5555-5555-5555-555555555555',
        '33333333-3333-3333-3333-333333333333',
        '11111111-1111-1111-1111-111111111111',
        '2026-09-28 10:00-03', '2026-09-28 11:00-03', 'presencial', 'realizado');

INSERT INTO prontuario (id, paciente_id, psicologo_responsavel_id, data_abertura)
VALUES ('66666666-6666-6666-6666-666666666666',
        '33333333-3333-3333-3333-333333333333',
        '11111111-1111-1111-1111-111111111111', '2026-09-28');

-- =====================================================
-- 1. USUÁRIO
-- =====================================================

SELECT teste_recusa($$
    INSERT INTO usuario (nome, email, senha_hash, perfil, crp)
    VALUES ('Maiúsculo', 'Psi@Exemplo.com', 'h', 'psicologo', 'CRP-06/000009')
$$, '23514', 'usuário: e-mail com maiúsculas é recusado');

SELECT teste_recusa($$
    INSERT INTO usuario (nome, email, senha_hash, perfil)
    VALUES ('Sem CRP', 'semcrp@exemplo.com', 'h', 'psicologo')
$$, '23514', 'usuário: psicólogo sem CRP é recusado');

SELECT teste_recusa($$
    INSERT INTO usuario (nome, email, senha_hash, perfil, crp)
    VALUES ('Secretária com CRP', 'sec2@exemplo.com', 'h', 'secretaria', 'CRP-06/000010')
$$, '23514', 'usuário: perfil não psicólogo com CRP é recusado');

SELECT teste_recusa($$
    INSERT INTO usuario (nome, email, senha_hash, perfil, acesso_administrativo)
    VALUES ('Admin sem acesso', 'admin@exemplo.com', 'h', 'administrador', false)
$$, '23514', 'usuário: administrador sem acesso administrativo é recusado');

SELECT teste_recusa($$
    INSERT INTO usuario (nome, email, senha_hash, perfil)
    VALUES ('Repetido', 'psi@exemplo.com', 'h', 'secretaria')
$$, '23505', 'usuário: e-mail repetido é recusado');

-- =====================================================
-- 2. PACIENTE E RESPONSÁVEL LEGAL
-- =====================================================

SELECT teste_recusa($$
    INSERT INTO paciente (nome_completo, data_nascimento, telefone, cpf)
    VALUES ('CPF com máscara', '1990-01-01', '11999990003', '123.456.789-00')
$$, '23514', 'paciente: CPF fora do formato de 11 dígitos é recusado');

SELECT teste_recusa($$
    INSERT INTO paciente (nome_completo, data_nascimento, telefone, ativo, inativado_em)
    VALUES ('Ativo e inativado', '1990-01-01', '11999990004', true, now())
$$, '23514', 'paciente: ativo com data de inativação é recusado');

SELECT teste_recusa($$
    INSERT INTO paciente (nome_completo, data_nascimento, telefone, contato_emergencia_nome)
    VALUES ('Contato incompleto', '1990-01-01', '11999990005', 'Só o nome')
$$, '23514', 'paciente: contato de emergência pela metade é recusado');

SELECT teste_aceita($$
    INSERT INTO responsavel_legal (paciente_id, nome, telefone, vinculo)
    VALUES ('34343434-3434-3434-3434-343434343434', 'Mãe do Paciente', '11999990006', 'mae')
$$, 'responsável legal: cadastro válido é aceito');

SELECT teste_recusa($$
    INSERT INTO responsavel_legal (paciente_id, nome, telefone, vinculo)
    VALUES ('34343434-3434-3434-3434-343434343434', 'Vínculo errado', '11999990007', 'vizinho')
$$, '23514', 'responsável legal: vínculo fora da lista é recusado');

-- =====================================================
-- 3. AGENDA
-- =====================================================

SELECT teste_recusa($$
    INSERT INTO agendamento (paciente_id, psicologo_id, inicio, fim, modalidade)
    VALUES ('33333333-3333-3333-3333-333333333333',
            '11111111-1111-1111-1111-111111111111',
            '2026-10-06 15:00-03', '2026-10-06 14:00-03', 'online')
$$, '23514', 'agenda: fim antes do início é recusado');

SELECT teste_recusa($$
    INSERT INTO agendamento (paciente_id, psicologo_id, inicio, fim, modalidade)
    VALUES ('33333333-3333-3333-3333-333333333333',
            '11111111-1111-1111-1111-111111111111',
            '2026-10-05 14:30-03', '2026-10-05 15:30-03', 'presencial')
$$, '23P01', 'agenda: horário sobreposto do mesmo psicólogo é recusado');

SELECT teste_aceita($$
    INSERT INTO agendamento (id, paciente_id, psicologo_id, inicio, fim, modalidade)
    VALUES ('77777777-7777-7777-7777-777777777777',
            '33333333-3333-3333-3333-333333333333',
            '11111111-1111-1111-1111-111111111111',
            '2026-10-05 15:00-03', '2026-10-05 16:00-03', 'presencial')
$$, 'agenda: sessão encostada (15h começa quando a outra termina) é aceita');

SELECT teste_recusa($$
    INSERT INTO agendamento (paciente_id, psicologo_id, inicio, fim, modalidade, status)
    VALUES ('33333333-3333-3333-3333-333333333333',
            '11111111-1111-1111-1111-111111111111',
            '2026-10-07 14:00-03', '2026-10-07 15:00-03', 'presencial', 'cancelado')
$$, '23514', 'agenda: status cancelado sem data e origem do cancelamento é recusado');

SELECT teste_recusa($$
    INSERT INTO agendamento (paciente_id, psicologo_id, inicio, fim, modalidade)
    VALUES ('33333333-3333-3333-3333-333333333333',
            '11111111-1111-1111-1111-111111111111',
            '2026-10-08 14:00-03', '2026-10-08 15:00-03', 'telefone')
$$, '23514', 'agenda: modalidade fora da lista é recusada');

-- Cancelar libera o horário para outro agendamento
UPDATE agendamento
   SET status = 'cancelado', cancelado_em = now(), origem_cancelamento = 'paciente',
       atualizado_em = now()
 WHERE id = '77777777-7777-7777-7777-777777777777';

SELECT teste_aceita($$
    INSERT INTO agendamento (paciente_id, psicologo_id, inicio, fim, modalidade)
    VALUES ('33333333-3333-3333-3333-333333333333',
            '11111111-1111-1111-1111-111111111111',
            '2026-10-05 15:00-03', '2026-10-05 16:00-03', 'online')
$$, 'agenda: agendamento cancelado libera o horário');

-- =====================================================
-- 4. PRONTUÁRIO
-- =====================================================

SELECT teste_recusa($$
    INSERT INTO prontuario (paciente_id, psicologo_responsavel_id, data_abertura)
    VALUES ('33333333-3333-3333-3333-333333333333',
            '11111111-1111-1111-1111-111111111111', '2026-09-29')
$$, '23505', 'prontuário: segundo prontuário para o mesmo paciente é recusado');

SELECT teste_recusa($$
    UPDATE prontuario SET situacao = 'arquivado'
     WHERE id = '66666666-6666-6666-6666-666666666666'
$$, '23514', 'prontuário: situação fora da lista é recusada');

-- =====================================================
-- 5. SESSÃO
-- =====================================================

SELECT teste_recusa($$
    INSERT INTO sessao (agendamento_id)
    VALUES ('44444444-4444-4444-4444-444444444444')
$$, '23514', 'sessão: agendamento que não está realizado é recusado');

SELECT teste_aceita($$
    INSERT INTO sessao (id, agendamento_id, anotacoes_topicos)
    VALUES ('88888888-8888-8888-8888-888888888888',
            '55555555-5555-5555-5555-555555555555',
            'rascunho cifrado'::bytea)
$$, 'sessão: rascunho de agendamento realizado é aceito');

SELECT teste_recusa($$
    INSERT INTO sessao (agendamento_id)
    VALUES ('55555555-5555-5555-5555-555555555555')
$$, '23505', 'sessão: segunda sessão para o mesmo agendamento é recusada');

SELECT teste_aceita($$
    UPDATE sessao SET anotacoes_topicos = 'rascunho editado'::bytea, atualizado_em = now()
     WHERE id = '88888888-8888-8888-8888-888888888888'
$$, 'sessão: rascunho pode ser editado');

SELECT teste_recusa($$
    UPDATE sessao
       SET situacao_registro = 'finalizado', finalizado_por = '11111111-1111-1111-1111-111111111111',
           finalizado_em = now()
     WHERE id = '88888888-8888-8888-8888-888888888888'
$$, '23514', 'sessão: finalizar sem registro de evolução é recusado');

SELECT teste_aceita($$
    UPDATE sessao
       SET situacao_registro = 'finalizado',
           registro_evolucao = 'evolucao cifrada'::bytea,
           anotacoes_topicos = NULL,
           finalizado_por = '11111111-1111-1111-1111-111111111111',
           finalizado_em = now(),
           atualizado_em = now()
     WHERE id = '88888888-8888-8888-8888-888888888888'
$$, 'sessão: finalização completa é aceita e apaga os tópicos');

SELECT teste_recusa($$
    UPDATE sessao SET registro_evolucao = 'tentativa de alteração'::bytea
     WHERE id = '88888888-8888-8888-8888-888888888888'
$$, '23001', 'sessão: sessão finalizada não pode ser alterada');

SELECT teste_recusa($$
    DELETE FROM sessao WHERE id = '88888888-8888-8888-8888-888888888888'
$$, '23001', 'sessão: sessão finalizada não pode ser excluída');

SELECT teste_recusa($$
    UPDATE agendamento SET inicio = '2026-09-28 09:00-03', fim = '2026-09-28 10:00-03'
     WHERE id = '55555555-5555-5555-5555-555555555555'
$$, '23001', 'agenda: agendamento com sessão não pode mudar de horário');

-- =====================================================
-- 6. ADENDO
-- =====================================================

SELECT teste_aceita($$
    INSERT INTO sessao_adendo (id, sessao_id, texto, autor_id)
    VALUES ('99999999-9999-9999-9999-999999999999',
            '88888888-8888-8888-8888-888888888888',
            'correcao cifrada'::bytea,
            '11111111-1111-1111-1111-111111111111')
$$, 'adendo: inclusão em sessão finalizada é aceita');

SELECT teste_recusa($$
    UPDATE sessao_adendo SET texto = 'outro texto'::bytea
     WHERE id = '99999999-9999-9999-9999-999999999999'
$$, '23001', 'adendo: alteração é recusada');

SELECT teste_recusa($$
    DELETE FROM sessao_adendo WHERE id = '99999999-9999-9999-9999-999999999999'
$$, '23001', 'adendo: exclusão é recusada');

-- =====================================================
-- 7. ENCERRAMENTO DO PRONTUÁRIO
-- =====================================================

SELECT teste_aceita($$
    INSERT INTO prontuario_encerramento (id, prontuario_id, data_encerramento, motivo, registrado_por)
    VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
            '66666666-6666-6666-6666-666666666666', '2026-09-30', 'alta',
            '11111111-1111-1111-1111-111111111111')
$$, 'encerramento: inclusão é aceita');

SELECT teste_recusa($$
    UPDATE prontuario_encerramento SET motivo = 'desistencia'
     WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
$$, '23001', 'encerramento: alteração é recusada');

SELECT teste_recusa($$
    DELETE FROM prontuario_encerramento WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
$$, '23001', 'encerramento: exclusão é recusada');

-- =====================================================
-- 8. FINANCEIRO
-- =====================================================

SELECT teste_aceita($$
    INSERT INTO cobranca (id, agendamento_id, valor)
    VALUES ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
            '55555555-5555-5555-5555-555555555555', 200.00)
$$, 'cobrança: lançamento válido é aceito');

SELECT teste_recusa($$
    INSERT INTO cobranca (agendamento_id, valor)
    VALUES ('55555555-5555-5555-5555-555555555555', 150.00)
$$, '23505', 'cobrança: segunda cobrança para o mesmo agendamento é recusada');

SELECT teste_recusa($$
    UPDATE cobranca SET cancelada = true
     WHERE id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
$$, '23514', 'cobrança: cancelar sem informar o motivo é recusado');

SELECT teste_recusa($$
    UPDATE cobranca SET cancelada = true, motivo_cancelamento = 'esqueci'
     WHERE id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
$$, '23514', 'cobrança: motivo de cancelamento fora da lista é recusado');

SELECT teste_aceita($$
    INSERT INTO pagamento (cobranca_id, valor, data_pagamento, forma_pagamento, registrado_por)
    VALUES ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 100.00, '2026-09-28', 'pix',
            '22222222-2222-2222-2222-222222222222')
$$, 'pagamento: pagamento parcial é aceito');

SELECT teste_aceita($$
    INSERT INTO pagamento (cobranca_id, valor, data_pagamento, forma_pagamento, registrado_por)
    VALUES ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 100.00, '2026-09-29', 'dinheiro',
            '22222222-2222-2222-2222-222222222222')
$$, 'pagamento: segundo pagamento da mesma cobrança é aceito');

SELECT teste_recusa($$
    INSERT INTO pagamento (cobranca_id, valor, data_pagamento, forma_pagamento, registrado_por)
    VALUES ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 0, '2026-09-29', 'pix',
            '22222222-2222-2222-2222-222222222222')
$$, '23514', 'pagamento: valor zero é recusado');

SELECT teste_recusa($$
    INSERT INTO pagamento (cobranca_id, valor, data_pagamento, forma_pagamento, registrado_por)
    VALUES ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 50.00, '2026-09-29', 'cheque',
            '22222222-2222-2222-2222-222222222222')
$$, '23514', 'pagamento: forma de pagamento fora da lista é recusada');

-- ATENÇÃO: o banco NÃO impede pagar mais que o valor da cobrança.
-- Essa regra é do backend (R3) e será testada no pytest.
SELECT teste_aceita($$
    INSERT INTO pagamento (cobranca_id, valor, data_pagamento, forma_pagamento, registrado_por)
    VALUES ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 999.00, '2026-09-30', 'pix',
            '22222222-2222-2222-2222-222222222222')
$$, 'pagamento: o banco aceita pagar acima do valor (quem barra é o backend, regra R3)');

-- =====================================================
-- 9. INTELIGÊNCIA ARTIFICIAL
-- =====================================================

SELECT teste_recusa($$
    INSERT INTO interacao_ia (usuario_id, tipo_uso, funcao_chamada, modelo)
    VALUES ('11111111-1111-1111-1111-111111111111', 'consulta_gestao',
            'resumo_financeiro', 'modelo-teste')
$$, '23514', 'IA: consulta de gestão com o resultado padrão pendente é recusada');

SELECT teste_aceita($$
    INSERT INTO interacao_ia (usuario_id, tipo_uso, funcao_chamada, modelo, resultado,
                              tokens_entrada, tokens_saida)
    VALUES ('11111111-1111-1111-1111-111111111111', 'consulta_gestao',
            'resumo_financeiro', 'modelo-teste', 'respondido', 120, 80)
$$, 'IA: consulta de gestão respondida é aceita');

SELECT teste_aceita($$
    INSERT INTO interacao_ia (id, usuario_id, tipo_uso, funcao_chamada, modelo)
    VALUES ('cccccccc-cccc-cccc-cccc-cccccccccccc',
            '11111111-1111-1111-1111-111111111111', 'sugestao_agenda',
            'criar_agendamento', 'modelo-teste')
$$, 'IA: sugestão de agenda nasce pendente');

SELECT teste_recusa($$
    UPDATE interacao_ia SET resultado = 'aprovado'
     WHERE id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
$$, '23514', 'IA: aprovar sem registrar a data da decisão é recusado');

SELECT teste_aceita($$
    UPDATE interacao_ia SET resultado = 'aprovado', decidido_em = now()
     WHERE id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
$$, 'IA: aprovação com data da decisão é aceita');

-- =====================================================
-- 10. AUDITORIA
-- =====================================================

SELECT teste_aceita($$
    INSERT INTO log_auditoria (acao, entidade, origem)
    VALUES ('login_falho', 'usuario', 'interface')
$$, 'auditoria: login falho pode não ter usuário');

SELECT teste_recusa($$
    INSERT INTO log_auditoria (acao, entidade)
    VALUES ('criar', 'paciente')
$$, '23514', 'auditoria: ação normal sem usuário é recusada');

SELECT teste_recusa($$
    INSERT INTO log_auditoria (usuario_id, acao, entidade)
    VALUES ('11111111-1111-1111-1111-111111111111', 'imprimir', 'paciente')
$$, '23514', 'auditoria: ação fora da lista é recusada');

SELECT teste_recusa($$
    INSERT INTO log_auditoria (usuario_id, acao, entidade, origem)
    VALUES ('11111111-1111-1111-1111-111111111111', 'criar', 'paciente', 'whatsapp')
$$, '23514', 'auditoria: origem fora da lista é recusada');

SELECT teste_aceita($$
    INSERT INTO log_auditoria (usuario_id, acao, entidade, entidade_id, origem, ip)
    VALUES ('11111111-1111-1111-1111-111111111111', 'criar', 'agendamento',
            '44444444-4444-4444-4444-444444444444', 'assistente_ia', '192.168.0.10')
$$, 'auditoria: registro completo vindo do assistente é aceito');

SELECT teste_recusa($$
    UPDATE log_auditoria SET acao = 'editar' WHERE acao = 'login_falho'
$$, '23001', 'auditoria: alteração do log é recusada');

SELECT teste_recusa($$
    DELETE FROM log_auditoria WHERE acao = 'login_falho'
$$, '23001', 'auditoria: exclusão do log é recusada');

-- =====================================================
-- 11. EXCLUSÃO PROTEGIDA
-- =====================================================

SELECT teste_recusa($$
    DELETE FROM paciente WHERE id = '33333333-3333-3333-3333-333333333333'
$$, '23503', 'exclusão: paciente com agendamento não pode ser apagado');

SELECT teste_recusa($$
    DELETE FROM usuario WHERE id = '11111111-1111-1111-1111-111111111111'
$$, '23503', 'exclusão: usuário com registros não pode ser apagado');

SELECT teste_aceita($$
    DELETE FROM paciente WHERE id = '34343434-3434-3434-3434-343434343434'
$$, 'exclusão: paciente sem vínculos é apagado junto com o responsável legal (CASCADE)');

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM responsavel_legal
                WHERE paciente_id = '34343434-3434-3434-3434-343434343434') THEN
        RAISE EXCEPTION 'FALHOU  o CASCADE não apagou o responsável legal.';
    END IF;
    RAISE NOTICE 'OK      exclusão: o responsável legal foi apagado junto com o paciente';
END;
$$;

-- =====================================================
-- 12. GARANTIA ESTRUTURAL DA IA (LGPD)
-- =====================================================
-- A tabela interacao_ia se liga apenas a usuario. Não há caminho
-- no modelo entre o uso da IA e o prontuário de um paciente.

DO $$
DECLARE
    v_qtd integer;
    v_referencia text;
BEGIN
    SELECT count(*) INTO v_qtd
      FROM pg_constraint
     WHERE conrelid = 'interacao_ia'::regclass
       AND contype = 'f';
    IF v_qtd <> 1 THEN
        RAISE EXCEPTION 'FALHOU  IA: esperada 1 chave estrangeira em interacao_ia, encontradas %.', v_qtd;
    END IF;

    SELECT confrelid::regclass::text INTO v_referencia
      FROM pg_constraint
     WHERE conrelid = 'interacao_ia'::regclass
       AND contype = 'f';
    IF v_referencia <> 'usuario' THEN
        RAISE EXCEPTION 'FALHOU  IA: a única chave estrangeira deveria apontar para usuario, mas aponta para %.', v_referencia;
    END IF;

    IF EXISTS (
        SELECT 1
          FROM information_schema.columns
         WHERE table_schema = current_schema()
           AND table_name = 'interacao_ia'
           AND column_name IN ('sessao_id', 'paciente_id', 'prontuario_id')
    ) THEN
        RAISE EXCEPTION 'FALHOU  IA: interacao_ia não pode ter coluna ligando a paciente, prontuário ou sessão.';
    END IF;

    RAISE NOTICE 'OK      IA: interacao_ia se liga apenas a usuario, sem vínculo com paciente, prontuário ou sessão';
END;
$$;

-- =====================================================
-- FIM
-- =====================================================

DO $$
BEGIN
    RAISE NOTICE '====================================================';
    RAISE NOTICE 'Todos os testes passaram. Nada foi gravado no banco.';
    RAISE NOTICE '====================================================';
END;
$$;

ROLLBACK;
