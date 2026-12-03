import { describe, expect, test } from "bun:test";
import { mercadoPagoAccountTarget, openMercadoPagoAuthorization } from "../src/lib/mercadoPagoAuthorization";

const authorizationUrl = "https://auth.mercadopago.com.br/authorization?client_id=123&response_type=code&platform_id=mp&redirect_uri=https%3A%2F%2Fexample.com%2Fcallback&state=test.signed-state";

describe("Mercado Pago consent navigation", () => {
  test("opens the complete HTTPS consent address without replacing it with an app scheme", () => {
    const visited: string[] = [];
    openMercadoPagoAuthorization(authorizationUrl, (url) => visited.push(url));
    expect(visited).toEqual([authorizationUrl]);
    expect(new URL(visited[0]).searchParams.get("state")).toBe("test.signed-state");
    expect(new URL(visited[0]).searchParams.get("redirect_uri")).toBe("https://example.com/callback");
  });

  test("does not navigate to an invented native app scheme", () => {
    let calls = 0;
    expect(() => openMercadoPagoAuthorization(authorizationUrl.replace("https://", "mercadopago://"), () => calls++)).toThrow();
    expect(calls).toBe(0);
  });

  test("does not send consent data to an unrelated host or the account homepage", () => {
    let calls = 0;
    for (const url of [
      authorizationUrl.replace("auth.mercadopago.com.br", "auth.mercadopago.com.br.example.com"),
      authorizationUrl.replace("/authorization?", "/?"),
    ]) expect(() => openMercadoPagoAuthorization(url, () => calls++)).toThrow();
    expect(calls).toBe(0);
  });

  test("rejects incomplete consent requests instead of opening an unrelated screen", () => {
    let calls = 0;
    for (const param of ["client_id", "response_type", "platform_id", "redirect_uri", "state"]) {
      const url = new URL(authorizationUrl);
      url.searchParams.delete(param);
      expect(() => openMercadoPagoAuthorization(url.toString(), () => calls++)).toThrow();
    }
    expect(calls).toBe(0);
  });

  test("on Android hands the unchanged consent address to the Mercado Pago app with browser fallback", () => {
    const visited: string[] = [];
    openMercadoPagoAuthorization(authorizationUrl, (url) => visited.push(url), "Mozilla/5.0 (Linux; Android 14)");
    expect(visited[0].startsWith("intent://auth.mercadopago.com.br/authorization?")).toBe(true);
    expect(visited[0]).toContain("scheme=https;package=com.mercadopago.wallet;");
    expect(visited[0]).toContain(encodeURIComponent(authorizationUrl));
    expect(visited[0]).toContain(new URL(authorizationUrl).search);
  });
});

describe("Mercado Pago account access", () => {
  test("Android opens the installed Mercado Pago app with website fallback", () => {
    const t = mercadoPagoAccountTarget("Mozilla/5.0 (Linux; Android 14; Pixel 8)");
    expect(t.primary.startsWith("intent://")).toBe(true);
    expect(t.primary).toContain("package=com.mercadopago.wallet;");
    expect(t.primary).toContain("S.browser_fallback_url=https%3A%2F%2Fwww.mercadopago.com.br;");
  });
  test("iPhone opens the Mercado Pago app and falls back to the website", () => {
    expect(mercadoPagoAccountTarget("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toEqual({ primary: "mercadopago://", fallback: "https://www.mercadopago.com.br" });
  });
  test("computers open the website", () => {
    expect(mercadoPagoAccountTarget("Mozilla/5.0 (Windows NT 10.0)").primary).toBe("https://www.mercadopago.com.br");
  });
});
