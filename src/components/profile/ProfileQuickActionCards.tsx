import { ArrowRight } from "lucide-react";
import icon3dDisparo from "@/assets/icon-3d-disparo.png";
import icon3dWhatsapp from "@/assets/icon-3d-whatsapp.png";
import icon3dCampanhas from "@/assets/icon-3d-campanhas.png";
import { cn } from "@/lib/utils";

interface ProfileQuickActionCardsProps {
  onDisparoClick: () => void;
  onWhatsAppClick: () => void;
  onCampanhasClick: () => void;
}

function DubRedSparkTicks({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 18 18"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("w-3.5 h-3.5 pointer-events-none select-none", className)}
      aria-hidden="true"
    >
      <path d="M3.5 6.5L5.2 2.2" stroke="#DC2626" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M8.4 8.2L12.6 4.4" stroke="#DC2626" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M10.4 13.2L15.2 12.1" stroke="#DC2626" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

function DubMegaphoneUpTicks({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 22 18"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("w-4.5 h-4 pointer-events-none select-none", className)}
      aria-hidden="true"
    >
      <path d="M5.5 13.5L3.2 7.2" stroke="#DC2626" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M11 12.2L11 3.8" stroke="#DC2626" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M16.5 13.5L18.8 7.2" stroke="#DC2626" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

const CARD_ITEMS = [
  {
    key: "disparo",
    title: "Disparo",
    subtitle: "Em massa",
    cta: "Enviar",
    icon: icon3dDisparo,
    featured: true,
    showTicks: true,
  },
  {
    key: "whatsapp",
    title: "WhatsApp",
    subtitle: "Atendimento",
    cta: "Abrir",
    icon: icon3dWhatsapp,
    featured: false,
    showTicks: false,
  },
  {
    key: "campanhas",
    title: "Campanhas",
    subtitle: "Promoções",
    cta: "Ativar",
    icon: icon3dCampanhas,
    featured: false,
    showTicks: true,
  },
] as const;

/**
 * Cards estratégicos do Perfil (Disparo, WhatsApp e Campanhas) no padrão DUB:
 * minimalismo em branco/preto/vermelho, divisória sutil, ilustração 3D fosca
 * e link de ação em vermelho no rodapé (mesma linguagem dos cards Fidelidade e Planos).
 */
export function ProfileQuickActionCards({
  onDisparoClick,
  onWhatsAppClick,
  onCampanhasClick,
}: ProfileQuickActionCardsProps) {
  const handlers: Record<(typeof CARD_ITEMS)[number]["key"], () => void> = {
    disparo: onDisparoClick,
    whatsapp: onWhatsAppClick,
    campanhas: onCampanhasClick,
  };

  return (
    <div className="grid grid-cols-3 gap-2.5 mt-5 mx-5">
      {CARD_ITEMS.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={handlers[item.key]}
          className={cn(
            "group relative flex flex-col justify-between p-3 rounded-2xl border text-left cursor-pointer touch-manipulation select-none active:scale-[0.98] transition-all duration-150 overflow-hidden",
            "border-black/[0.06] dark:border-white/[0.08] shadow-[0_4px_16px_rgba(0,0,0,0.035)] dark:shadow-xs",
            item.featured
              ? "bg-gradient-to-br from-white via-white to-[#FDF3F3] dark:from-card dark:via-card dark:to-red-950/20"
              : "bg-gradient-to-br from-white via-white to-[#F6F6F8] dark:from-card dark:via-card dark:to-white/[0.03]"
          )}
        >
          {/* Topo: Objeto 3D DUB + 3 risquinhos animados quando aplicável */}
          <div className="relative flex items-start justify-between w-full pb-2.5">
            <div className="relative">
              <img
                src={item.icon}
                alt={item.title}
                className="w-11 h-11 object-contain select-none pointer-events-none transition-transform duration-200 group-hover:scale-105"
                loading="eager"
                decoding="sync"
              />
              {item.key === "campanhas" && (
                <DubMegaphoneUpTicks className="absolute -top-2 left-6 w-4 h-3.5 rotate-[14deg] opacity-95" />
              )}
            </div>
            {item.key === "disparo" && (
              <DubRedSparkTicks className="-mt-0.5 -mr-0.5 opacity-95" />
            )}
          </div>

          {/* Divisor discreto + texto hierárquico + link de ação em vermelho DUB */}
          <div className="w-full pt-2 border-t border-black/[0.05] dark:border-white/[0.07]">
            <span className="text-[12.5px] font-bold text-foreground tracking-tight block leading-tight truncate">
              {item.title}
            </span>
            <span className="text-[10.5px] text-muted-foreground block truncate mt-0.5 font-normal leading-tight">
              {item.subtitle}
            </span>
            <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#DC2626] dark:text-red-400 mt-1.5 leading-none">
              <span>{item.cta}</span>
              <ArrowRight className="w-2.5 h-2.5 stroke-[2.4] transition-transform duration-150 group-hover:translate-x-0.5" />
            </span>
          </div>
        </button>
      ))}
    </div>
  );
}
