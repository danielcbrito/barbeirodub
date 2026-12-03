/** Keep the provider's consent URL intact; an invented app scheme loses OAuth. */
export function openMercadoPagoAuthorization(
  authorizationUrl: string,
  navigate: (url: string) => void = (url) => window.location.assign(url),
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
  navigate(authorizationUrl);
}