import { useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { HomeNavIcon, AgendaNavIcon, FinanceiroNavIcon, MenuGridNavIcon } from "./AppNavIcons";
import { QUERY_KEYS } from "@/lib/queryKeys";
import { STALE_TIMES } from "@/lib/queryConstants";
import { fetchAgendaDia } from "@/lib/fetchers/agendaFetchers";
import { fetchBarberDashboard } from "@/hooks/useBarberDashboard";
import { useMonthAppointmentsCount } from "@/hooks/useMonthAppointmentsCount";
import { supabase } from "@/integrations/supabase/client";
import { useBarbershopPendingFields } from "@/hooks/useBarbershopPendingFields";

export type BottomNavTabKey = "inicio" | "agenda" | "carteira" | "menu";

interface AppMobileNavProps {
  basePath: string;
  barbeiroId?: string | null;
  /** Chave da aba atualmente ativa (inicio | agenda | carteira | menu) */
  activeTab?: BottomNavTabKey | string;
  /** Chamado quando o usuário toca numa aba. O pai é responsável por atualizar a URL. */
  onTabChange?: (key: BottomNavTabKey) => void;
}

const items = [
  { key: "inicio", label: "Início", path: "", end: true, Icon: HomeNavIcon, countKey: "inicio" },
  { key: "agenda", label: "Agenda", path: "/agenda", Icon: AgendaNavIcon, countKey: "agenda" },
  { key: "carteira", label: "Finanças", path: "/carteira", Icon: FinanceiroNavIcon, countKey: "financeiro" },
  { key: "menu", label: "Mais", path: "/perfil", Icon: MenuGridNavIcon, countKey: "menu" },
];

/**
 * Barra de navegação inferior — Dock flutuante cinza escuro (#202126),
 * pílula ativa branca com texto e ícone escuro, ícones inativos em traço branco (26px),
 * mais larga de cima para baixo (h-[72px], itens h-[56px]) e 100% minimalista e séria.
 */
export function AppMobileBottomBar({
  basePath,
  barbeiroId: propBarbeiroId,
  activeTab: propActiveTab,
  onTabChange,
}: AppMobileNavProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [localBarbeiroId, setLocalBarbeiroId] = useState<string | null>(() => {
    return propBarbeiroId || (typeof window !== "undefined" ? localStorage.getItem("barbeiroId") : null);
  });

  useEffect(() => {
    if (propBarbeiroId) {
      setLocalBarbeiroId(propBarbeiroId);
      return;
    }
    const current = localStorage.getItem("barbeiroId");
    if (current) setLocalBarbeiroId(current);

    const handleStorage = () => {
      const updated = localStorage.getItem("barbeiroId");
      if (updated) setLocalBarbeiroId(updated);
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [propBarbeiroId]);

  const barbeiroId = propBarbeiroId || localBarbeiroId;
  const [tenantId, setTenantId] = useState<string | null>(() => {
    return typeof window !== "undefined" ? localStorage.getItem("tenantId") : null;
  });

  useEffect(() => {
    if (barbeiroId && !tenantId) {
      supabase
        .from("barbeiros")
        .select("tenant_id")
        .eq("id", barbeiroId)
        .maybeSingle()
        .then(({ data }) => {
          if (data?.tenant_id) {
            setTenantId(data.tenant_id);
            try { localStorage.setItem("tenantId", data.tenant_id); } catch {}
          }
        });
    }
  }, [barbeiroId, tenantId]);

  const { totalPendingCount: companyPendingCount } = useBarbershopPendingFields(tenantId);

  // Ocultar completamente a barra de navegação em telas imersivas como disparo de mensagens
  if (location.pathname.includes("/disparo")) {
    return null;
  }

  // Contagem de agendamentos de hoje para a aba "Agenda"
  const { data: agendaCount = 0 } = useMonthAppointmentsCount(barbeiroId);

  // Contagem de confirmações/pendências financeiras para a aba "Financeiro"
  const { data: finPendingCount = 0 } = useQuery({
    queryKey: ["bottom-nav-fin-pending", barbeiroId, basePath],
    staleTime: 60_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      try {
        let q = supabase
          .from("assinaturas")
          .select("id", { count: "exact", head: true })
          .eq("payment_method", "cash")
          .or("status.in.(suspended,pending_cash),and(status.eq.active,cash_payment_confirmed.eq.false)");
        if (barbeiroId) {
          q = q.eq("barbeiro_id", barbeiroId);
        }
        const { count } = await q;
        return count ?? 0;
      } catch {
        return 0;
      }
    },
  });

  // Contagem de itens pendentes de configuração para a aba "Menu" (Mais)
  const { data: menuPendingCount = 0 } = useQuery({
    queryKey: ["bottom-nav-menu-pending", barbeiroId],
    enabled: Boolean(barbeiroId),
    staleTime: 60_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      try {
        // 1. Verifica no localStorage por qualquer cache síncrono do setup completion do barbeiro
        if (typeof window !== "undefined" && barbeiroId) {
          const prefix = `dub:qc:v1:setup-completion:${barbeiroId}`;
          const cachedKey = Object.keys(localStorage).find((k) => k.startsWith(prefix));
          if (cachedKey) {
            try {
              const parsed = JSON.parse(localStorage.getItem(cachedKey) || "");
              if (parsed?.d?.steps && Array.isArray(parsed.d.steps)) {
                const incomplete = parsed.d.steps.filter((s: { completed: boolean }) => !s.completed).length;
                if (incomplete > 0) return incomplete;
              }
            } catch {
              /* ignore json error */
            }
          }
        }

        // 2. Se não encontrou no cache síncrono, consulta no Supabase
        if (barbeiroId) {
          const { data: barb } = await supabase
            .from("barbeiros")
            .select("setup_completed")
            .eq("id", barbeiroId)
            .maybeSingle();
          if (barb && !barb.setup_completed) return 1;
        }
        return 0;
      } catch {
        return 0;
      }
    },
  });

  // Subscription em tempo real para atualizar badges quando houver novos agendamentos ou pagamentos
  useEffect(() => {
    const channel = supabase
      .channel(`bottom-bar-badges-${barbeiroId || "global"}-${Math.random().toString(36).slice(2, 9)}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "agendamentos",
          filter: barbeiroId ? `barbeiro_id=eq.${barbeiroId}` : undefined,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["day-appointments-count"] });
          if (barbeiroId) {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.barbeiro.dashboard(barbeiroId) });
          }
        }
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "assinaturas" }, () => {
        queryClient.invalidateQueries({ queryKey: ["bottom-nav-fin-pending"] });
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [barbeiroId, queryClient]);

  const getBadgeCount = (countKey?: string) => {
    if (countKey === "agenda") return agendaCount;
    if (countKey === "financeiro") return finPendingCount;
    if (countKey === "menu") return companyPendingCount > 0 ? companyPendingCount : menuPendingCount;
    return 0;
  };

  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  // Detecta teclado virtual para esconder a barra de navegação e evitar que ela suba na tela
  useEffect(() => {
    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        setIsKeyboardOpen(true);
      }
    };

    const handleFocusOut = () => {
      setTimeout(() => {
        const active = document.activeElement as HTMLElement | null;
        if (!active || (active.tagName !== "INPUT" && active.tagName !== "TEXTAREA" && !active.isContentEditable)) {
          setIsKeyboardOpen(false);
        }
      }, 120);
    };

    const handleViewportResize = () => {
      const active = document.activeElement as HTMLElement | null;
      const isEditableFocused =
        !!active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable);
      if (window.visualViewport) {
        const isKeyboard = isEditableFocused && window.visualViewport.height < window.innerHeight * 0.78;
        setIsKeyboardOpen(isKeyboard);
      } else if (!isEditableFocused) {
        setIsKeyboardOpen(false);
      }
    };

    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("focusout", handleFocusOut);
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", handleViewportResize);
    }

    return () => {
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("focusout", handleFocusOut);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener("resize", handleViewportResize);
      }
    };
  }, []);

  /** Pré-carrega dados de cada aba ao tocar/hover */
  const prefetchTab = (key: string) => {
    if (!barbeiroId) return;
    if (key === "agenda") {
      const hoje = new Date().toISOString().split("T")[0];
      void queryClient.prefetchQuery({
        queryKey: QUERY_KEYS.barbeiro.agenda(barbeiroId, hoje),
        queryFn: () => fetchAgendaDia(barbeiroId, hoje),
        staleTime: STALE_TIMES.AGENDA_DIA,
      });
    } else if (key === "inicio") {
      void queryClient.prefetchQuery({
        queryKey: QUERY_KEYS.barbeiro.dashboard(barbeiroId),
        queryFn: () => fetchBarberDashboard(barbeiroId),
        staleTime: 1000 * 60 * 5,
      });
    }
  };

  const normalizedBase = basePath.replace(/\/$/, "");
  const resolvedActiveTab: BottomNavTabKey = (() => {
    if (propActiveTab === "inicio" || propActiveTab === "agenda" || propActiveTab === "carteira" || propActiveTab === "menu") {
      return propActiveTab;
    }
    const p = location.pathname;
    if (p.startsWith(`${normalizedBase}/agenda`)) return "agenda";
    if (p.startsWith(`${normalizedBase}/carteira`) || p.startsWith(`${normalizedBase}/financeiro`)) return "carteira";
    if (p.startsWith(`${normalizedBase}/perfil`)) return "menu";
    return "inicio";
  })();

  const handleSelectTab = (key: BottomNavTabKey, path: string) => {
    if (onTabChange) {
      onTabChange(key);
      return;
    }
    navigate(`${normalizedBase}${path}`, { replace: true });
  };

  if (isKeyboardOpen) {
    return null;
  }

  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.key === resolvedActiveTab)
  );

  return (
    <nav
      aria-label="Navegação do aplicativo"
      style={{
        bottom: "max(calc(env(safe-area-inset-bottom, 0px) - 6px), 6px)",
        WebkitBackdropFilter: "blur(26px) saturate(190%)",
        backdropFilter: "blur(26px) saturate(190%)",
      }}
      className="fixed left-5 right-5 mx-auto max-w-[440px] z-[60] h-[66px] p-1 rounded-full overflow-hidden border border-white/65 dark:border-white/15 shadow-[0_10px_32px_rgba(0,0,0,0.10),inset_0_1px_1.5px_rgba(255,255,255,0.85),inset_0_-1px_1px_rgba(0,0,0,0.05)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.38),inset_0_1px_1px_rgba(255,255,255,0.14)] bg-white/40 dark:bg-[#141418]/45 select-none"
    >
      {/* Reflexo especular de vidro líquido em toda a barra */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-full bg-gradient-to-b from-white/45 via-white/10 to-white/20 dark:from-white/[0.10] dark:via-transparent dark:to-white/[0.03]"
      />
      <div className="relative grid grid-cols-4 items-center w-full h-full">
        {/* Indicador líquido deslizante estilo vidro iOS */}
        <motion.div
          aria-hidden="true"
          initial={false}
          animate={{ x: `${activeIndex * 100}%` }}
          transition={{
            type: "spring",
            stiffness: 420,
            damping: 32,
            mass: 0.72,
          }}
          className="pointer-events-none absolute top-0 bottom-0 left-0 w-1/4 rounded-full bg-white/65 dark:bg-white/[0.16] backdrop-blur-md border border-white/75 dark:border-white/20 shadow-[0_2px_10px_rgba(0,0,0,0.07),inset_0_1px_1px_rgba(255,255,255,0.9)] dark:shadow-[0_2px_10px_rgba(0,0,0,0.22)]"
        />

        {items.map(({ key, label, path, Icon, countKey }) => {
          const tabKey = key as BottomNavTabKey;
          const count = getBadgeCount(countKey);
          const hasBadge = count > 0;
          const isItemActive = resolvedActiveTab === tabKey;
          const isExactTabPath =
            path === ""
              ? location.pathname === normalizedBase || location.pathname === `${normalizedBase}/`
              : location.pathname.startsWith(`${normalizedBase}${path}`);

          return (
            <button
              key={key}
              type="button"
              aria-current={isItemActive ? "page" : undefined}
              aria-label={label}
              onMouseEnter={() => prefetchTab(key)}
              onClick={() => {
                if (isItemActive && isExactTabPath) {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                  const scrollEl = document.querySelector("[data-agenda-scroll]") as HTMLElement | null;
                  if (scrollEl) {
                    scrollEl.scrollTo({ top: 0, behavior: "smooth" });
                  }
                  return;
                }
                prefetchTab(key);
                if (key === "agenda") {
                  window.dispatchEvent(new CustomEvent("open-overdue-modal"));
                }
                handleSelectTab(tabKey, path);
              }}
              style={{
                WebkitTouchCallout: "none",
                WebkitTapHighlightColor: "transparent",
                touchAction: "manipulation",
              }}
              className="group relative z-10 flex items-center justify-center w-full h-full cursor-pointer touch-manipulation select-none bg-transparent border-0 p-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded-full"
            >
              <div
                className={cn(
                  "pointer-events-none flex flex-col items-center justify-center gap-1 transition-[color,transform] duration-150 group-active:scale-95",
                  isItemActive
                    ? "text-[#09090b] dark:text-white"
                    : "text-foreground/60 dark:text-white/60 group-hover:text-foreground dark:group-hover:text-white"
                )}
              >
                <div className="relative flex items-center justify-center shrink-0">
                  <Icon
                    active={isItemActive}
                    strokeWidth={isItemActive ? 2.1 : 1.9}
                    className={cn(
                      "shrink-0 block w-[24px] h-[24px] transition-colors duration-200",
                      isItemActive
                        ? "text-[#09090b] dark:text-white"
                        : "text-foreground/75 dark:text-white/75"
                    )}
                    aria-hidden="true"
                  />
                  {hasBadge && (
                    <span
                      className={cn(
                        "absolute -top-1 -right-2 min-w-[14px] h-[14px] px-1 rounded-full text-[8px] font-bold flex items-center justify-center leading-none shadow-sm bg-red-500 text-white",
                        isItemActive ? "ring-2 ring-white dark:ring-[#2A2A32]" : "ring-2 ring-white/90 dark:ring-[#141418]"
                      )}
                      aria-label={`${count} pendências`}
                    >
                      {count > 99 ? "99+" : count}
                    </span>
                  )}
                </div>
                <span
                  className={cn(
                    "text-[10px] tracking-tight leading-none whitespace-nowrap transition-colors duration-200",
                    isItemActive
                      ? "font-semibold text-[#09090b] dark:text-white"
                      : "font-medium text-foreground/65 dark:text-white/60"
                  )}
                >
                  {label}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
