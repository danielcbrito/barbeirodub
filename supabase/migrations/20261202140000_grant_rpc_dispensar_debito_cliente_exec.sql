-- Migration: Garantir permissao de execucao na RPC dispensar_debito_cliente para todas as roles
-- A RPC ja valida autenticacao internamente (caller_user_id IS NULL -> AUTHENTICATION_REQUIRED),
-- portanto conceder EXECUTE a role anon nao expoe a funcao a chamadas nao autenticadas.
GRANT EXECUTE ON FUNCTION public.dispensar_debito_cliente(uuid, uuid, text) TO anon;
