/** Keep the provider's consent URL intact; an invented app scheme loses OAuth. */
export function openMercadoPagoAuthorization(
  authorizationUrl: string,
  navigate: (url: string) => void = (url) => window.location.assign(url),
  userAgent: string = typeof navigator !== "undefined" ? navigator.userAgent : "",
): void {
  const url = new URL(authorizationUrl);
  if (
    url.origin !== "https://auth.mercadopago.com.br" ||
    url.pathname !== "/authorization" ||
    url.username || url.password ||
    url.searchParams.get("response_type") !== "code" ||
    url.searchParams.get("platform_id") !== "mp" ||
    !url.searchParams.get("client_id") ||
    !url.searchParams.get("redirect_uri") ||
    !url.searchParams.get("state")
  ) {
    throw new Error("Endereço de autorização do Mercado Pago inválido. Tente novamente.");
  }
  navigate(isAndroid(userAgent) ? androidAppIntent(url, authorizationUrl) : authorizationUrl);
}

const MP_ANDROID_PACKAGE = "com.mercadopago.wallet";

function isAndroid(ua: string): boolean {
  return /Android/i.test(ua);
}

/** Same HTTPS consent address, handed to the installed Mercado Pago app; browser if absent. */
export function androidAppIntent(url: URL, authorizationUrl: string): string {
  return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=https;package=${MP_ANDROID_PACKAGE};` +
    `S.browser_fallback_url=${encodeURIComponent(authorizationUrl)};end`;
}
const MP_WEB_HOME = "https://www.mercadopago.com.br";

/** Opens the barber's own Mercado Pago account (to withdraw/see balance). No consent involved, so the app home is the goal. */
export function mercadoPagoAccountTarget(userAgent: string): { primary: string; fallback: string | null } {
  if (isAndroid(userAgent)) {
    return { primary: `intent://home#Intent;scheme=mercadopago;package=${MP_ANDROID_PACKAGE};S.browser_fallback_url=${encodeURIComponent(MP_WEB_HOME)};end`, fallback: null };
  }
  if (/iPhone|iPad|iPod/i.test(userAgent)) return { primary: "mercadopago://", fallback: MP_WEB_HOME };
  return { primary: MP_WEB_HOME, fallback: null };
}

export function openMercadoPagoAccount(userAgent: string = typeof navigator !== "undefined" ? navigator.userAgent : ""): void {
  const { primary, fallback } = mercadoPagoAccountTarget(userAgent);
  window.location.href = primary;
  if (!fallback) return;
  // If the app is not installed the page stays visible; then open the website.
  const timer = window.setTimeout(() => { if (!document.hidden) window.location.href = fallback; }, 1500);
  document.addEventListener("visibilitychange", () => { if (document.hidden) window.clearTimeout(timer); }, { once: true });
}
