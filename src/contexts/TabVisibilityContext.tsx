import { createContext, useContext, type ReactNode } from "react";

const TabVisibilityContext = createContext<boolean>(true);

/**
 * Informa aos painéis mantidos em memória (keep-alive) se a aba atual está visível.
 * Útil para pausar polling/timers em segundo plano e sincronizar a barra de status
 * apenas quando a aba está ativa.
 */
export function TabVisibilityProvider({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  return (
    <TabVisibilityContext.Provider value={active}>
      {children}
    </TabVisibilityContext.Provider>
  );
}

export function useIsTabActive(): boolean {
  return useContext(TabVisibilityContext);
}
