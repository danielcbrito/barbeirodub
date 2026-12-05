import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// Não registramos mais /sw.js no boot do app.
// Ele agora é apenas um kill-switch para limpar caches antigos que causavam
// tela branca em alguns celulares. Notificações usam /firebase-messaging-sw.js
// quando o usuário ativa permissão de push.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.getRegistrations().then(async (registrations) => {
      let removedLegacyWorker = false;

      await Promise.allSettled(registrations.map((registration) => {
        const scriptUrl = registration.active?.scriptURL || registration.installing?.scriptURL || registration.waiting?.scriptURL || "";
        if (scriptUrl.endsWith("/sw.js") || scriptUrl.endsWith("/service-worker.js")) {
          removedLegacyWorker = true;
          return registration.unregister();
        }
        return Promise.resolve(false);
      }));

      if ("caches" in window) {
        const cacheNames = await caches.keys();
        await Promise.allSettled(
          cacheNames
            .filter((name) => /(^|-)precache-v\d+-|(^|-)runtime-|(^|-)googleAnalytics-/.test(name))
            .map((name) => caches.delete(name)),
        );
      }

      if (removedLegacyWorker && navigator.serviceWorker.controller) {
        try {
          const reloadKey = "dub_legacy_sw_cleanup_reloaded";
          if (!sessionStorage.getItem(reloadKey)) {
            sessionStorage.setItem(reloadKey, "1");
            window.location.reload();
          }
        } catch {
          window.location.reload();
        }
      }
    }).catch((err) => {
      console.warn("SW cleanup failed:", err);
    });
  });
}

// Detecta plataforma (iOS/Android) e contexto (standalone/browser) uma vez.
// Isso permite comportamentos distintos para 4 contextos:
//   1) iPhone PWA (standalone)    -> NÃO reserva espaço embaixo; só sangra o fundo da nav
//   2) iPhone Safari (browser)    -> reserva respiro extra pra barra do Safari
//   3) Android PWA (standalone)   -> comportamento base atual
//   4) Android browser            -> safe-area mínima
const ua = navigator.userAgent || "";
const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && (navigator as any).maxTouchPoints > 1);
const isAndroid = /Android/.test(ua);
const isStandalone =
  window.matchMedia?.("(display-mode: standalone)").matches ||
  (navigator as any).standalone === true;

const DARK_APP_BACKGROUND = "#0f0f0f";
const LIGHT_APP_BACKGROUND = "#FAFAFA";

const platformClass = isIOS
  ? (isStandalone ? "platform-ios-pwa" : "platform-ios-browser")
  : isAndroid
    ? (isStandalone ? "platform-android-pwa" : "platform-android-browser")
    : "platform-other";
document.documentElement.classList.add(platformClass);
document.documentElement.dataset.platform = platformClass;

let lastLayoutHeight = -1;
let lastVisualHeight = -1;
let lastKeyboardOffset = -1;
let safeStaticInitialized = false;

const syncViewportVars = () => {
  const root = document.documentElement;
  const innerH = window.innerHeight || document.documentElement.clientHeight || 0;
  const screenH = window.screen?.height || innerH;
  const isPortrait = window.innerWidth <= screenH;
  const layoutHeight =
    (isIOS && isStandalone && isPortrait
      ? Math.max(innerH, screenH)
      : innerH) || 0;
  const visualHeight = Math.round(window.visualViewport?.height || layoutHeight);
  const keyboardOffset = Math.max(0, layoutHeight - visualHeight);

  if (!safeStaticInitialized) {
    safeStaticInitialized = true;
    root.style.setProperty("--sat", `env(safe-area-inset-top, 0px)`);
    root.style.setProperty("--sar", `env(safe-area-inset-right, 0px)`);
    root.style.setProperty("--sab", `env(safe-area-inset-bottom, 0px)`);
    root.style.setProperty("--sal", `env(safe-area-inset-left, 0px)`);
    root.style.setProperty("--app-safe-top", "var(--sat)");
    root.style.setProperty("--app-safe-right", "var(--sar)");
    root.style.setProperty("--app-safe-left", "var(--sal)");
    root.style.setProperty("--app-bottom-nav-bleed", "0px");
    root.style.setProperty("--app-bottom-nav-offset", "0px");

    // --app-safe-bottom: respeita o Home Indicator real do iPhone em modais/sheets/rodapés
    // enquanto --app-dock-bottom mantém a barra flutuante compacta e proporcional.
    const safeBottom = "max(env(safe-area-inset-bottom, 0px), 8px)";
    const dockBottom = isIOS
      ? "max(calc(env(safe-area-inset-bottom, 0px) * 0.65), 10px)"
      : "max(env(safe-area-inset-bottom, 0px), 10px)";
    root.style.setProperty("--app-safe-bottom", safeBottom);
    root.style.setProperty("--app-dock-bottom", dockBottom);
  }

  if (layoutHeight !== lastLayoutHeight) {
    lastLayoutHeight = layoutHeight;
    root.style.setProperty("--vh", `${layoutHeight * 0.01}px`);
    root.style.setProperty("--app-height", `${layoutHeight}px`);
  }
  if (visualHeight !== lastVisualHeight) {
    lastVisualHeight = visualHeight;
    root.style.setProperty("--kb-viewport-height", `${visualHeight}px`);
  }
  if (keyboardOffset !== lastKeyboardOffset) {
    lastKeyboardOffset = keyboardOffset;
    root.style.setProperty("--kb-offset", `${keyboardOffset}px`);
  }

  if (keyboardOffset > 140) {
    if (!root.classList.contains("keyboard-open")) {
      root.classList.add("keyboard-open");
      root.style.setProperty("--kb-state", "open");
    }
  } else if (root.classList.contains("keyboard-open")) {
    root.classList.remove("keyboard-open");
    root.style.setProperty("--kb-state", "closed");
  }
};

const scrollActiveInputIntoView = (el?: Element | null) => {
  const target = (el || document.activeElement) as HTMLElement | null;
  if (!target) return;
  const isInput = target.matches?.("input, textarea, select, [contenteditable='true']");
  if (!isInput || target.closest("[data-no-auto-scroll]")) return;

  const rect = target.getBoundingClientRect();
  const visualH = window.visualViewport?.height || window.innerHeight;
  // Se o campo já está visível dentro da área útil da tela, não faz scroll desnecessário
  if (rect.top >= 48 && rect.bottom <= visualH - 96) {
    return;
  }

  try {
    target.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
  } catch {
    target.scrollIntoView(false);
  }
};

let viewportSyncRaf: number | null = null;
const scheduleViewportSync = () => {
  syncViewportVars();
  if (viewportSyncRaf !== null) cancelAnimationFrame(viewportSyncRaf);
  viewportSyncRaf = requestAnimationFrame(() => {
    viewportSyncRaf = null;
    syncViewportVars();
  });
};

scheduleViewportSync();
window.addEventListener("resize", scheduleViewportSync, { passive: true });
window.addEventListener("orientationchange", scheduleViewportSync, { passive: true });
window.addEventListener("pageshow", scheduleViewportSync, { passive: true });
window.addEventListener("focus", scheduleViewportSync, { passive: true });
document.addEventListener("visibilitychange", scheduleViewportSync);
document.addEventListener("fullscreenchange", scheduleViewportSync);

// Auto-recentralização suave em todo o app quando qualquer campo de texto ganha foco
document.addEventListener("focusin", (e) => {
  const target = e.target as HTMLElement | null;
  if (!target || !target.matches?.("input, textarea, select, [contenteditable='true']")) return;
  window.setTimeout(() => scrollActiveInputIntoView(target), 280);
});

if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", () => {
    scheduleViewportSync();
    const active = document.activeElement;
    if (active && active.matches?.("input, textarea, select, [contenteditable='true']")) {
      window.setTimeout(() => scrollActiveInputIntoView(active), 120);
    }
  });
}

// Mantém o background inline de <html>/<body> em sincronia com o tema ativo.
const syncThemeBackground = () => {
  const isDark = document.documentElement.classList.contains("dark");
  const color = isDark ? DARK_APP_BACKGROUND : LIGHT_APP_BACKGROUND;
  document.documentElement.style.backgroundColor = color;
  if (document.body) document.body.style.backgroundColor = color;
  const rootEl = document.getElementById("root");
  if (rootEl) rootEl.style.backgroundColor = color;

  ["theme-color", "msapplication-navbutton-color", "msapplication-TileColor"].forEach((name) => {
    const meta = document.querySelector(`meta[name="${name}"]`);
    if (meta) meta.setAttribute("content", color);
  });
};
syncThemeBackground();
const themeObserver = new MutationObserver(syncThemeBackground);
themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

createRoot(document.getElementById("root")!).render(<App />);

window.setTimeout(() => {
  (window as typeof window & { __DUB_APP_READY__?: boolean }).__DUB_APP_READY__ = true;
}, 0);
