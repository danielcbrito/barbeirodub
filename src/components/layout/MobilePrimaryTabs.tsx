import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { TabVisibilityProvider } from "@/contexts/TabVisibilityContext";

export type PrimaryTabKey = "inicio" | "agenda" | "carteira" | "perfil";

const PANEL_BASES = ["/barbeiro", "/admin", "/tenant/admin"] as const;

export function resolvePrimaryTab(pathname: string, basePath: string): PrimaryTabKey | null {
  const cleanPath = pathname.replace(/\/+$/, "") || "/";
  const cleanBase = basePath.replace(/\/+$/, "") || "/";

  if (cleanPath === cleanBase) return "inicio";
  if (cleanPath === `${cleanBase}/agenda`) return "agenda";
  if (cleanPath === `${cleanBase}/carteira`) return "carteira";
  if (cleanPath === `${cleanBase}/perfil`) return "perfil";
  return null;
}

export function resolveAnyPanelPrimaryTab(pathname: string): { base: string; tab: PrimaryTabKey } | null {
  for (const base of PANEL_BASES) {
    const tab = resolvePrimaryTab(pathname, base);
    if (tab) return { base, tab };
  }
  return null;
}

export function isSamePanelPrimaryTabSwitch(prevPathname: string, nextPathname: string): boolean {
  const prev = resolveAnyPanelPrimaryTab(prevPathname);
  const next = resolveAnyPanelPrimaryTab(nextPathname);
  return Boolean(prev && next && prev.base === next.base && prev.tab !== next.tab);
}

interface MobilePrimaryTabsProps {
  activeTab: PrimaryTabKey | null;
  renderInicio: () => ReactNode;
  renderAgenda: () => ReactNode;
  renderCarteira: () => ReactNode;
  renderPerfil: () => ReactNode;
}

/**
 * Contêiner estilo UITabBarController nativo do iOS:
 * - Cada aba primária (Início, Agenda, Finanças, Mais) só é montada na primeira visita.
 * - Ao alternar entre abas, as anteriores permanecem montadas em memória (display: none),
 *   eliminando desmontagens, flashes, perda de estado/scroll e refetches repetidos.
 */
export function MobilePrimaryTabs({
  activeTab,
  renderInicio,
  renderAgenda,
  renderCarteira,
  renderPerfil,
}: MobilePrimaryTabsProps) {
  const [visited, setVisited] = useState<Record<PrimaryTabKey, boolean>>(() => ({
    inicio: activeTab === "inicio",
    agenda: activeTab === "agenda",
    carteira: activeTab === "carteira",
    perfil: activeTab === "perfil",
  }));

  const scrollPositionsRef = useRef<Record<PrimaryTabKey, number>>({
    inicio: 0,
    agenda: 0,
    carteira: 0,
    perfil: 0,
  });
  const activeTabRef = useRef<PrimaryTabKey | null>(activeTab);
  activeTabRef.current = activeTab;

  // Marca a aba ativa como visitada assim que ela entra em foco pela 1ª vez
  useEffect(() => {
    if (!activeTab) return;
    setVisited((prev) => (prev[activeTab] ? prev : { ...prev, [activeTab]: true }));
  }, [activeTab]);

  // Pré-monta silenciosamente as demais abas primárias após o 1º paint do Início,
  // evitando travamento/flash de montagem na 1ª troca para Agenda, Finanças ou Mais.
  useEffect(() => {
    const order: PrimaryTabKey[] = ["agenda", "carteira", "perfil", "inicio"];
    const timers: number[] = [];
    let delay = 250;

    for (const tab of order) {
      timers.push(
        window.setTimeout(() => {
          setVisited((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
        }, delay)
      );
      delay += 180;
    }

    return () => {
      for (const id of timers) {
        window.clearTimeout(id);
      }
    };
  }, []);

  // Rastreia scrollY passivamente da aba primária em foco (antes do React aplicar display:none)
  useEffect(() => {
    if (!activeTab) return;
    const onScroll = () => {
      if (activeTabRef.current) {
        scrollPositionsRef.current[activeTabRef.current] = window.scrollY;
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [activeTab]);

  // Restaura o scroll exato da aba selecionada antes do próximo paint
  const prevRestoredTabRef = useRef<PrimaryTabKey | null>(activeTab);
  useLayoutEffect(() => {
    if (!activeTab) {
      prevRestoredTabRef.current = null;
      return;
    }
    if (prevRestoredTabRef.current !== activeTab) {
      prevRestoredTabRef.current = activeTab;
      const savedY = scrollPositionsRef.current[activeTab] ?? 0;
      window.scrollTo({ top: savedY, behavior: "auto" });
    }
  }, [activeTab]);

  if (!visited.inicio && !visited.agenda && !visited.carteira && !visited.perfil) {
    return null;
  }

  return (
    <>
      {visited.inicio && (
        <div
          data-primary-tab="inicio"
          style={{ display: activeTab === "inicio" ? "block" : "none" }}
        >
          <TabVisibilityProvider active={activeTab === "inicio"}>
            {renderInicio()}
          </TabVisibilityProvider>
        </div>
      )}

      {visited.agenda && (
        <div
          data-primary-tab="agenda"
          style={{ display: activeTab === "agenda" ? "block" : "none" }}
        >
          <TabVisibilityProvider active={activeTab === "agenda"}>
            {renderAgenda()}
          </TabVisibilityProvider>
        </div>
      )}

      {visited.carteira && (
        <div
          data-primary-tab="carteira"
          style={{ display: activeTab === "carteira" ? "block" : "none" }}
        >
          <TabVisibilityProvider active={activeTab === "carteira"}>
            {renderCarteira()}
          </TabVisibilityProvider>
        </div>
      )}

      {visited.perfil && (
        <div
          data-primary-tab="perfil"
          style={{ display: activeTab === "perfil" ? "block" : "none" }}
        >
          <TabVisibilityProvider active={activeTab === "perfil"}>
            {renderPerfil()}
          </TabVisibilityProvider>
        </div>
      )}
    </>
  );
}
