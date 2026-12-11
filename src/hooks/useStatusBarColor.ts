import { useEffect } from "react";
import { useIsTabActive } from "@/contexts/TabVisibilityContext";

const DEFAULT_COLOR = "#FAFAFA";
const DARK_APP_COLOR = "#0f0f0f";

const META_NAMES = [
  "theme-color",
  "msapplication-navbutton-color",
  "msapplication-TileColor",
];

function resolveAppBackground() {
  if (typeof document === "undefined") return DEFAULT_COLOR;
  return document.documentElement.classList.contains("dark")
    ? DARK_APP_COLOR
    : DEFAULT_COLOR;
}

function upsertMeta(name: string, content: string) {
  const existing = Array.from(
    document.querySelectorAll<HTMLMetaElement>(`meta[name="${name}"]`),
  );
  const [first, ...duplicates] = existing;
  duplicates.forEach((el) => el.parentNode?.removeChild(el));

  const meta = first || document.createElement("meta");
  meta.name = name;
  meta.content = content;
  if (!first) document.head.appendChild(meta);
}

let lastAppliedMetaColor: string | null = null;
let lastAppliedBodyColor: string | null = null;
let lastAppliedAppleStyle: string | null = null;

export function applyStatusBarColor(color: string, metaOnlyColor?: string) {
  if (typeof document === "undefined") return;
  const resolvedBodyColor = color === "app-background" ? resolveAppBackground() : color;
  const resolvedMetaColor = metaOnlyColor
    ? (metaOnlyColor === "app-background" ? resolveAppBackground() : metaOnlyColor)
    : resolvedBodyColor;

  if (
    lastAppliedMetaColor === resolvedMetaColor &&
    lastAppliedBodyColor === resolvedBodyColor &&
    lastAppliedAppleStyle === "black" &&
    document.documentElement.style.backgroundColor === resolvedBodyColor
  ) {
    return;
  }

  lastAppliedMetaColor = resolvedMetaColor;
  lastAppliedBodyColor = resolvedBodyColor;
  lastAppliedAppleStyle = "black";

  META_NAMES.forEach((name) => upsertMeta(name, resolvedMetaColor));

  // Barra de status opaca preta em apps instalados na Tela de Início do iOS
  // (standalone PWA com viewport-fit=cover). Usar "black" em vez de
  // "black-translucent" elimina a camada translúcida/desfocada que aparecia
  // como faixa esbranquiçada/acinzentada no topo da tela, atrás dos
  // indicadores de sistema (horário, Dynamic Island, sinal, Wi-Fi, bateria).
  // Os indicadores permanecem visíveis em branco sobre o fundo preto.
  upsertMeta("apple-mobile-web-app-status-bar-style", "black");
  document.documentElement.style.backgroundColor = resolvedBodyColor;
  if (document.body) document.body.style.backgroundColor = resolvedBodyColor;
  const rootEl = document.getElementById("root");
  if (rootEl) rootEl.style.backgroundColor = resolvedBodyColor;
}

/**
 * useStatusBarColor
 * Atualiza dinamicamente a cor da status bar (theme-color) por tela,
 * removendo duplicatas (iOS lê apenas a primeira meta) e sincronizando
 * o background do html/body para evitar flashes.
 */
export function useStatusBarColor(color: string, activeOverride?: boolean, metaOnlyColor?: string) {
  const isTabActive = useIsTabActive();
  const isActive = activeOverride ?? isTabActive;

  useEffect(() => {
    if (typeof document === "undefined" || !isActive) return;
    applyStatusBarColor(color, metaOnlyColor);
    return () => {
      if (isActive) {
        applyStatusBarColor("app-background");
      }
    };
  }, [color, metaOnlyColor, isActive]);
}
