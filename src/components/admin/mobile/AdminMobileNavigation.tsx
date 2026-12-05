import { useLocation, useNavigate } from "react-router-dom";
import { AppMobileBottomBar, type BottomNavTabKey } from "@/components/layout/AppMobileBottomBar";

/**
 * Bottom navigation mobile do admin — usa a barra compartilhada.
 */
export function AdminMobileNavigation({
  basePath = "/admin",
  barbeiroId,
  activeTab: propActiveTab,
  onTabChange,
}: {
  basePath?: string;
  barbeiroId?: string | null;
  activeTab?: BottomNavTabKey | string;
  onTabChange?: (key: BottomNavTabKey) => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const normalizedBase = basePath.replace(/\/$/, "");

  const derivedActiveTab: BottomNavTabKey = (() => {
    if (
      propActiveTab === "inicio" ||
      propActiveTab === "agenda" ||
      propActiveTab === "carteira" ||
      propActiveTab === "menu"
    ) {
      return propActiveTab;
    }
    const p = location.pathname;
    if (p.startsWith(`${normalizedBase}/agenda`)) return "agenda";
    if (p.startsWith(`${normalizedBase}/carteira`) || p.startsWith(`${normalizedBase}/financeiro`)) return "carteira";
    if (p.startsWith(`${normalizedBase}/perfil`)) return "menu";
    return "inicio";
  })();

  const handleTabChange = (key: BottomNavTabKey) => {
    if (onTabChange) {
      onTabChange(key);
      return;
    }
    let path = "";
    if (key === "agenda") path = "/agenda";
    else if (key === "carteira") path = "/carteira";
    else if (key === "menu") path = "/perfil";
    navigate(`${normalizedBase}${path}`, { replace: true });
  };

  return (
    <AppMobileBottomBar
      basePath={basePath}
      barbeiroId={barbeiroId}
      activeTab={derivedActiveTab}
      onTabChange={handleTabChange}
    />
  );
}
