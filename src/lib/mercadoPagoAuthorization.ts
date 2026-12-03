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