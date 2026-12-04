import { AppMobileBottomBar } from "@/components/layout/AppMobileBottomBar";

/**
 * Bottom navigation mobile do barbeiro — usa a barra compartilhada.
 * Recebe activeTab e onTabChange do pai para manter estado da aba sem remount.
 */
export function BarberMobileNavigation({
  basePath = "/barbeiro",
  barbeiroId,
  activeTab,
  onTabChange,
}: {
  basePath?: string;
  barbeiroId?: string | null;
  activeTab: string;
  onTabChange: (key: string) => void;
}) {
  return <AppMobileBottomBar basePath={basePath} barbeiroId={barbeiroId} activeTab={activeTab} onTabChange={onTabChange} />;
}
