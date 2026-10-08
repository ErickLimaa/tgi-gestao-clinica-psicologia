-- =====================================================
-- Sistema de Gestão para Clínicas de Psicologia
-- Script 002 - Senha provisória (etapa F6, decisão DF6-3)
-- Requisito: banco criado pelo 001_criacao_banco.sql
--
-- Execução, depois do 001:
--   psql -v ON_ERROR_STOP=1 -d <nome_do_banco> -f 002_senha_provisoria.sql
--
-- Acrescenta a coluna usuario.senha_provisoria. Os usuários que já
-- existem ficam com false. O script roda em uma única transação e não
-- pode ser aplicado duas vezes: a segunda execução falha no ALTER TABLE,
-- sem mudar nada.
-- =====================================================

SET client_encoding = 'UTF8';

BEGIN;

ALTER TABLE usuario
    ADD COLUMN senha_provisoria boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN usuario.senha_provisoria IS
    'Verdadeiro quando a senha foi definida pelo administrador. Enquanto for verdadeiro, o usuário só troca a própria senha.';

-- =====================================================
-- VALIDAÇÃO FINAL
-- =====================================================

DO $$
DECLARE
    v_qtd integer;
BEGIN
    SELECT count(*) INTO v_qtd
      FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'usuario'
       AND column_name = 'senha_provisoria'
       AND data_type = 'boolean'
       AND is_nullable = 'NO';
    IF v_qtd <> 1 THEN
        RAISE EXCEPTION 'Validação: coluna usuario.senha_provisoria não encontrada.';
    END IF;

    RAISE NOTICE 'Validação concluída: coluna usuario.senha_provisoria criada.';
END;
$$;

COMMIT;
