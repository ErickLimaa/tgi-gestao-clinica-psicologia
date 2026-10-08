-- =====================================================
-- Sistema de Gestão para Clínicas de Psicologia
-- Script 003 - Todo psicólogo tem acesso administrativo (etapa F6)
-- Requisito: banco com o 001_criacao_banco.sql e o 002_senha_provisoria.sql
--
-- Execução, depois do 002:
--   psql -v ON_ERROR_STOP=1 -d <nome_do_banco> -f 003_psicologo_administrativo.sql
--
-- Marca os psicólogos atuais com acesso administrativo e acrescenta a
-- restrição ck_usuario_psicologo_administrativo, no estilo da
-- ck_usuario_administrador. O script roda em uma única transação e não pode
-- ser aplicado duas vezes: a segunda execução falha ao criar a restrição,
-- sem mudar nada.
-- =====================================================

SET client_encoding = 'UTF8';

BEGIN;

-- Regra 2 do backend: todo UPDATE grava atualizado_em = now().
UPDATE usuario
   SET acesso_administrativo = true,
       atualizado_em = now()
 WHERE perfil = 'psicologo'
   AND NOT acesso_administrativo;

ALTER TABLE usuario
    ADD CONSTRAINT ck_usuario_psicologo_administrativo
    CHECK (perfil <> 'psicologo' OR acesso_administrativo);

-- =====================================================
-- VALIDAÇÃO FINAL
-- =====================================================

DO $$
DECLARE
    v_qtd integer;
BEGIN
    SELECT count(*) INTO v_qtd
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = current_schema()
       AND t.relname = 'usuario'
       AND c.conname = 'ck_usuario_psicologo_administrativo'
       AND c.contype = 'c';
    IF v_qtd <> 1 THEN
        RAISE EXCEPTION 'Validação: restrição ck_usuario_psicologo_administrativo não encontrada.';
    END IF;

    SELECT count(*) INTO v_qtd
      FROM usuario
     WHERE perfil = 'psicologo'
       AND NOT acesso_administrativo;
    IF v_qtd <> 0 THEN
        RAISE EXCEPTION 'Validação: % psicólogo(s) sem acesso administrativo.', v_qtd;
    END IF;

    RAISE NOTICE 'Validação concluída: todo psicólogo tem acesso administrativo.';
END;
$$;

COMMIT;
