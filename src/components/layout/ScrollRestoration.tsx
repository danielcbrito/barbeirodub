import { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { isSamePanelPrimaryTabSwitch } from "./MobilePrimaryTabs";

/**
 * Restauração de scroll estilo nativo:
 *  - Troca entre abas primárias (Início/Agenda/Finanças/Mais): preservada pelo MobilePrimaryTabs
 *  - PUSH/REPLACE para subtelas: scroll ao topo (instantâneo)
 *  - POP (back/forward do sistema): restaura a posição salva
 */
export function ScrollRestoration() {
  const location = useLocation();
  const navType = useNavigationType();
  const positions = useRef<Map<string, number>>(new Map());
  const prevKey = useRef<string>(location.key);
  const prevPathRef = useRef<string>(location.pathname);

  useEffect(() => {
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
  }, []);

  useEffect(() => {
    // Salva posição da rota anterior antes de trocar
    return () => {
      positions.current.set(prevKey.current, window.scrollY);
      prevKey.current = location.key;
      prevPathRef.current = location.pathname;
    };
  }, [location.key, location.pathname]);

  useEffect(() => {
    if (isSamePanelPrimaryTabSwitch(prevPathRef.current, location.pathname)) {
      return;
    }
    if (navType === "POP") {
      const saved = positions.current.get(location.key) ?? 0;
      window.scrollTo({ top: saved, behavior: "auto" });
    } else {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }, [location.key, location.pathname, navType]);

  return null;
}
