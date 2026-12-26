/**
 * Isolamento estrito multi-tenant para planos de assinatura.
 *
 * Um plano só pode ser listado ou aceito como pagamento quando pertence ao
 * mesmo tenant do barbeiro (plano.tenant_id === barbeiro.tenant_id).
 * Planos sem tenant (contexto global DUB) só valem para barbeiros sem tenant.
 */

/** Linha de plano vinda do banco (ou shape compatível). */
export interface PlanoRow {
  id: string;
  nome: string;
  tenant_id: string | null;
  preco_mensal?: number | null;
  limite_agendamentos_mes?: number | null;
  ativo?: boolean | null;
}

/**
 * Retorna true apenas quando o plano pertence estritamente ao mesmo tenant
 * do barbeiro. Qualquer desalinhamento (incluindo um dos lados sem tenant e
 * o outro com) retorna false, exceto quando ambos são nulos (contexto global).
 */
export function planoPertenceAoBarbeiro(
  plano: { tenant_id?: string | null } | null | undefined,
  barbeiro: { tenant_id?: string | null } | null | undefined,
): boolean {
  const planoTenantId = plano?.tenant_id ?? null;
  const barbeiroTenantId = barbeiro?.tenant_id ?? null;
  return planoTenantId === barbeiroTenantId;
}

/**
 * Filtra uma lista de planos mantendo apenas os que pertencem ao tenant do
 * barbeiro informado. Quando o barbeiro não tem tenant, retorna apenas
 * planos globais (tenant_id null).
 */
export function filtrarPlanosDoBarbeiro(
  planos: PlanoRow[],
  barbeiroTenantId: string | null,
): PlanoRow[] {
  if (!barbeiroTenantId) {
    return planos.filter((p) => p.tenant_id === null);
  }
  return planos.filter((p) => p.tenant_id === barbeiroTenantId);
}
