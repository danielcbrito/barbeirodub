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

export function applyStatusBarColor(color: string) {
  if (typeof document === "undefined") return;
  const resolvedColor = color === "app-background" ? resolveAppBackground() : color;

  META_NAMES.forEach((name) => upsertMeta(name, resolvedColor));

  // Mantém edge-to-edge com barra translúcida consistente ao index.html e sincroniza
  // a cor sólida de fundo em html, body e #root em ambos os temas (claro e escuro).
  upsertMeta("apple-mobile-web-app-status-bar-style", "black-translucent");
  document.documentElement.style.backgroundColor = resolvedColor;
  if (document.body) document.body.style.backgroundColor = resolvedColor;
  const rootEl = document.getElementById("root");
  if (rootEl) rootEl.style.backgroundColor = resolvedColor;
}

/**
 * useStatusBarColor
 * Atualiza dinamicamente a cor da status bar (theme-color) por tela,
 * removendo duplicatas (iOS lê apenas a primeira meta) e sincronizando
 * o background do html/body para evitar flashes.
 */
export function useStatusBarColor(color: string, activeOverride?: boolean) {
  const isTabActive = useIsTabActive();
  const isActive = activeOverride ?? isTabActive;

  useEffect(() => {
    if (typeof document === "undefined" || !isActive) return;
    applyStatusBarColor(color);
    return () => {
      if (isActive) {
        applyStatusBarColor("app-background");
      }
    };
  }, [color, isActive]);
}
