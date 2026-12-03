interface FinanceMaintenanceGateProps {
  children: React.ReactNode;
  /** Mantido por compatibilidade com os callers; não afeta mais o acesso. */
  isTestTenant: boolean;
  /** Mantido por compatibilidade com os callers; não afeta mais o acesso. */
  tenantNome?: string | null;
  onExit?: () => void;
}

/**
 * O financeiro/carteira está sempre aberto para que o barbeiro cadastre sua conta.
 * A página de manutenção foi desativada: este gate não bloqueia mais nada e apenas
 * renderiza os filhos (conteúdo do financeiro) diretamente.
 */
export function FinanceMaintenanceGate({
  children,
  isTestTenant,
  tenantNome,
  onExit,
}: FinanceMaintenanceGateProps) {
  return <>{children}</>;
}
