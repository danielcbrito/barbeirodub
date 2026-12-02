-- Migration: Corrigir RLS em informacoes_empresa para permitir acesso a débitos de cancelamento
-- A política SELECT já permite taxa_cancelamento_% mas não debito_cancelamento_%.
-- A política MANAGE requer is_tenant_staff, o que pode bloquear atualizações de débitos
-- quando o barbeiro não é staff do tenant. Isso deixa o fallback do Step 2 inoperante.

-- 1. Atualizar política SELECT para incluir debito_cancelamento_%
DROP POLICY IF EXISTS "informacoes_empresa_select" ON public.informacoes_empresa;
CREATE POLICY "informacoes_empresa_select"
ON public.informacoes_empresa
FOR SELECT
TO anon, authenticated
USING (
  tenant_id IS NULL
  OR public.is_tenant_staff(tenant_id, auth.uid())
  OR chave LIKE 'public_%'
  OR chave LIKE 'taxa_cancelamento_%'
  OR chave LIKE 'debito_cancelamento_%'
  OR chave = 'expediente'
);

-- 2. Atualizar política MANAGE para permitir atualização de débitos de cancelamento
DROP POLICY IF EXISTS "informacoes_empresa_manage" ON public.informacoes_empresa;
CREATE POLICY "informacoes_empresa_manage"
ON public.informacoes_empresa
FOR ALL
TO authenticated
USING (
  tenant_id IS NOT NULL AND public.is_tenant_staff(tenant_id, auth.uid())
  OR chave LIKE 'debito_cancelamento_%'
)
WITH CHECK (
  tenant_id IS NOT NULL AND public.is_tenant_staff(tenant_id, auth.uid())
  OR chave LIKE 'debito_cancelamento_%'
);
