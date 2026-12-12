import { useEffect } from "react";
import { useIsTabActive } from "@/contexts/TabVisibilityContext";

const DEFAULT_COLOR = "#FAFAFA";
const DARK_APP_COLOR = "#0f0f0f";
const WELCOME_COLOR = "#FAF5F2";
const PROFILE_BANNER_COLOR = "#141418";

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
let lastAppliedHtmlColor: string | null = null;
let lastAppliedHtmlImage: string | null = null;
let lastAppliedBodyColor: string | null = null;
let lastAppliedAppleStyle: string | null = null;

export function applyStatusBarColor(color: string, metaOnlyColor?: string) {
  if (typeof document === "undefined") return;
  const resolvedBodyColor = color === "app-background" ? resolveAppBackground() : color;
  const resolvedMetaColor = metaOnlyColor
    ? (metaOnlyColor === "app-background" ? resolveAppBackground() : metaOnlyColor)
    : resolvedBodyColor;

  const hasSplitTopBanner = resolvedMetaColor !== resolvedBodyColor;
  const nextHtmlColor = hasSplitTopBanner ? resolvedMetaColor : resolvedBodyColor;
  const nextHtmlImage = hasSplitTopBanner
    ? `linear-gradient(to bottom, ${resolvedMetaColor} 0px, ${resolvedMetaColor} 185px, ${resolvedBodyColor} 185px, ${resolvedBodyColor} 100%)`
    : "none";
  const nextBodyColor = hasSplitTopBanner ? "transparent" : resolvedBodyColor;
  const nextAppleStyle = "black-translucent";

  if (
    lastAppliedMetaColor === resolvedMetaColor &&
    lastAppliedHtmlColor === nextHtmlColor &&
    lastAppliedHtmlImage === nextHtmlImage &&
    lastAppliedBodyColor === nextBodyColor &&
    lastAppliedAppleStyle === nextAppleStyle
  ) {
    return;
  }

  lastAppliedMetaColor = resolvedMetaColor;
  lastAppliedHtmlColor = nextHtmlColor;
  lastAppliedHtmlImage = nextHtmlImage;
  lastAppliedBodyColor = nextBodyColor;
  lastAppliedAppleStyle = nextAppleStyle;

  META_NAMES.forEach((name) => upsertMeta(name, resolvedMetaColor));
  upsertMeta("apple-mobile-web-app-status-bar-style", nextAppleStyle);

  document.documentElement.style.backgroundColor = nextHtmlColor;
  document.documentElement.style.backgroundImage = nextHtmlImage;
  if (document.body) document.body.style.backgroundColor = nextBodyColor;
  const rootEl = document.getElementById("root");
  if (rootEl) rootEl.style.backgroundColor = nextBodyColor;
}

export function syncStatusBarForPath(pathname?: string) {
  if (typeof window === "undefined") return;
  const path = pathname ?? window.location.pathname;
  if (path === "/") {
    applyStatusBarColor(WELCOME_COLOR);
  } else if (path.endsWith("/perfil")) {
    applyStatusBarColor("app-background", PROFILE_BANNER_COLOR);
  } else {
    applyStatusBarColor("app-background");
  }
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
