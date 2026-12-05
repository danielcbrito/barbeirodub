import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Star } from "lucide-react";
import { motion } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import { invokeAuthenticatedFunction } from "@/lib/invokeAuthenticatedFunction";
import { openMercadoPagoAuthorization } from "@/lib/mercadoPagoAuthorization";
import { readSyncCache, writeSyncCache } from "@/lib/syncQueryCache";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import mercadoPagoLogo from "@/assets/banks/mercado-pago.png";

type Acc = {
  id: string | null;
  user_id: string;
  tenant_id: string | null;
  full_name: string | null;
  tax_id: string | null;
  owner_cpf: string | null;
  email: string | null;
  phone: string | null;
  pix_key: string | null;
  provider: string;
  status: string;
  status_message: string | null;
};

const MAIN_ACCOUNT_BARBER_ID = "767c51a7-7323-4933-8fc5-9a666f6baa7c";
const ACCOUNT_FIELDS = "id,user_id,tenant_id,full_name,tax_id,owner_cpf,email,phone,pix_key,provider,status,status_message";
const FIELDS = [["full_name", "Nome completo"], ["tax_id", "CNPJ da barbearia / MEI"], ["owner_cpf", "CPF do titular"], ["email", "E-mail"], ["phone", "Telefone"], ["pix_key", "Chave Pix para saque"]] as const;

const OwnAccountContext = createContext<Acc | null>(null);
export function useOwnAccount() { return useContext(OwnAccountContext); }
const DisconnectMpContext = createContext<(() => Promise<void>) | null>(null);
/** Disconnects the barber's Mercado Pago (server removes tokens) and returns Finanças to account choice. */
export function useDisconnectMercadoPago() { return useContext(DisconnectMpContext); }

/** Finanças só abre depois que o barbeiro cria a conta dele. A conta principal existente do Túlio passa direto. */
export function OwnAccountGate({ barbeiroId, onBack, children }: { barbeiroId: string; onBack?: () => void; children: ReactNode }) {
  const accountCacheKey = `own-account:${barbeiroId}`;
  const [acc, setAcc] = useState<Acc | null | undefined>(() => {
    const cached = readSyncCache<Acc | null>(accountCacheKey);
    return cached !== null ? cached.data : undefined;
  });
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<"mp" | "woovi" | null>(null);
  const [reselect, setReselect] = useState(false);

  useEffect(() => {
    const mp = new URLSearchParams(window.location.search).get("mp");
    if (!mp) return;
    if (mp === "ok") toast.success("Mercado Pago conectado. Seus Pix já caem na sua conta.");
    else if (mp === "erro") toast.error("Não foi possível conectar o Mercado Pago. Tente novamente.");
    else if (mp === "cancelado") toast.info("Autorização cancelada. Sua conta não foi conectada.");
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const connectMp = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { data, error } = await invokeAuthenticatedFunction<{ url: string }>("mercadopago-oauth", { body: { action: "start", origin: window.location.origin } });
      if (error) throw error;
      if (!data?.url) throw new Error("Mercado Pago indisponível no momento.");
      // The operating system/provider owns native handoff. Never invent a deep link.
      openMercadoPagoAuthorization(data.url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível abrir a autorização do Mercado Pago.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const [{ data: account }, { data: barber }] = await Promise.all([
        (supabase as any).from("barber_payment_accounts").select(ACCOUNT_FIELDS).eq("barbeiro_id", barbeiroId).maybeSingle(),
        (supabase as any).from("barbeiros").select("user_id,tenant_id").eq("id", barbeiroId).maybeSingle(),
      ]);
      if (!alive) return;
      if (account) {
        const nextAcc = account as Acc;
        setAcc(nextAcc);
        writeSyncCache(accountCacheKey, nextAcc);
      } else if (barber?.user_id) {
        const nextAcc: Acc = {
          id: null,
          user_id: barber.user_id,
          tenant_id: barber.tenant_id,
          full_name: null,
          tax_id: null,
          owner_cpf: null,
          email: null,
          phone: null,
          pix_key: null,
          provider: "woovi",
          status: "draft",
          status_message: null,
        };
        setAcc(nextAcc);
        writeSyncCache(accountCacheKey, nextAcc);
      } else {
        setAcc(null);
      }
    };
    load();
    return () => { alive = false; };
  }, [barbeiroId]);

  // Enquanto em análise, consulta o banco sozinho (ao abrir e a cada 30s) e libera Finanças ao aprovar.
  const pending = acc?.status === "pending";
  useEffect(() => {
    if (!pending) return;
    let alive = true;
    const check = async () => {
      const { data } = await invokeAuthenticatedFunction<{ status: string }>("barber-account-onboard", { body: { action: "sync" } });
      if (alive && data?.status && data.status !== "pending") setAcc((a) => (a ? { ...a, status: data.status } : a));
    };
    check();
    const t = setInterval(check, 30000);
    return () => { alive = false; clearInterval(t); };
  }, [pending]);

  if (barbeiroId === MAIN_ACCOUNT_BARBER_ID) return <>{children}</>;
  if (acc === undefined) return <div className="min-h-[var(--app-height,100dvh)] bg-background" />;
  if (acc === null) {
    return (
      <div className="min-h-[var(--app-height,100dvh)] bg-background text-foreground px-5 pt-16">
        <div className="mx-auto w-full max-w-md">
          <h1 className="text-2xl font-semibold">Cadastro indisponível</h1>
          <p className="text-sm text-foreground mt-2">Não foi possível carregar os dados do barbeiro. Tente novamente.</p>
          <Button className="w-full h-[54px] rounded-full mt-6" onClick={() => window.location.reload()}>Tentar novamente</Button>
          {onBack && <Button variant="ghost" className="w-full h-[54px] rounded-full mt-2" onClick={onBack}>Voltar</Button>}
        </div>
      </div>
    );
  }
  if (acc.status === "approved") {
    const disconnectMp = async () => {
      const { error } = await invokeAuthenticatedFunction<{ ok: boolean }>("mercadopago-oauth", { body: { action: "disconnect" } });
      if (error) throw error;
      setChoice(null);
      setReselect(false);
      setAcc((a) => (a ? { ...a, provider: "woovi", status: "draft", status_message: null } : a));
    };
    return (
      <DisconnectMpContext.Provider value={disconnectMp}>
        <OwnAccountContext.Provider value={acc}>{children}</OwnAccountContext.Provider>
      </DisconnectMpContext.Provider>
    );
  }

  const editable = reselect || acc.status === "draft" || acc.status === "rejected";
  const set = (k: keyof Acc) => (e: React.ChangeEvent<HTMLInputElement>) => setAcc({ ...acc, [k]: e.target.value });

  const submit = async () => {
    setBusy(true);
    const values = {
      full_name: acc.full_name,
      tax_id: acc.tax_id,
      owner_cpf: acc.owner_cpf,
      email: acc.email,
      phone: acc.phone,
      pix_key: acc.pix_key,
    };
    let savedAcc: Acc;
    if (acc.id) {
      const { data, error } = await (supabase as any).from("barber_payment_accounts").update(values).eq("id", acc.id).select(ACCOUNT_FIELDS).single();
      if (error) { setBusy(false); toast.error("Não foi possível salvar seus dados."); return; }
      savedAcc = data as Acc;
    } else {
      const { data, error } = await (supabase as any).from("barber_payment_accounts").insert({
        ...values,
        barbeiro_id: barbeiroId,
        user_id: acc.user_id,
        tenant_id: acc.tenant_id,
        provider: "woovi",
        status: "draft",
      }).select(ACCOUNT_FIELDS).single();
      if (error) { setBusy(false); toast.error("Não foi possível iniciar seu cadastro."); return; }
      savedAcc = data as Acc;
    }
    setAcc(savedAcc);
    const { data, error } = await invokeAuthenticatedFunction<{ status: string; message?: string }>("barber-account-onboard", { body: { action: "submit" } });
    setBusy(false);
    if (data?.status === "unavailable") { toast.error(data.message || "Criação de conta indisponível no momento."); return; }
    if (error || !data) { toast.error(error?.message || "Não foi possível criar sua conta."); return; }
    setAcc({ ...savedAcc, status: data.status, status_message: `Abra o e-mail do banco em ${savedAcc.email ?? "seu e-mail"} e toque em "Validar cadastro" para enviar os documentos. Suas finanças abrem sozinhas quando o banco aprovar.` });
  };

  const sync = async () => {
    setBusy(true);
    const { data } = await invokeAuthenticatedFunction<{ status: string; message?: string }>("barber-account-onboard", { body: { action: "sync" } });
    setBusy(false);
    if (data) { setAcc({ ...acc, status: data.status }); if (data.message) toast(data.message); }
  };

  return (
    <div
      className="min-h-[var(--app-height,100dvh)] bg-[#F8FAFD] dark:bg-background text-foreground"
      style={{ paddingTop: "max(env(safe-area-inset-top, 0px), 16px)" }}
    >
      <div className="mx-auto w-full max-w-md px-4 sm:px-5 pb-32">

        {editable && choice === "woovi" ? (
          <div className="flex items-center gap-2.5 mt-2">
            <img
              src="/auth-assets/dub_logo_d.png"
              alt="DUB"
              className="h-7 w-auto object-contain dark:invert select-none shrink-0"
              draggable={false}
            />
            <div className="flex items-baseline gap-1 select-none">
              <span className="text-xl font-extrabold text-foreground tracking-tight">DUB</span>
              <span className="text-lg font-medium text-foreground tracking-normal">Agenda</span>
            </div>
          </div>
        ) : !editable ? (
          <div className="flex items-center gap-3 mt-2">
            {acc.provider === "mercadopago" ? (
              <div className="w-10 h-10 rounded-xl bg-white border border-border/60 flex items-center justify-center p-1.5 shadow-xs shrink-0">
                <img
                  src={mercadoPagoLogo}
                  alt="Mercado Pago"
                  className="w-full h-full object-contain select-none"
                  draggable={false}
                />
              </div>
            ) : (
              <img
                src="/auth-assets/dub_logo_d.png"
                alt="DUB"
                className="h-8 w-auto object-contain dark:invert select-none shrink-0"
                draggable={false}
              />
            )}
            <h1 className="text-xl font-bold tracking-tight">Conta em análise</h1>
          </div>
        ) : null}


        {acc.status === "rejected" && <p className="text-sm text-destructive mt-1.5">Os dados foram recusados. Confira e envie novamente.</p>}

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="mt-5 space-y-4"
        >
            {/* ── CARTÃO 1: MERCADO PAGO ── */}
            <div className="relative rounded-[22px] border border-[#0066FF]/30 bg-white dark:bg-white overflow-hidden shadow-[0_4px_24px_rgba(0,102,255,0.08)]">

              {/* Fundo azul-claro suave (imita o gradiente do banner de referência) */}
              <div
                className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#E8F0FF] via-[#D6E8FF] to-[#C8DFFF] opacity-60"
                aria-hidden="true"
              />
              {/* Brilho circular à direita */}
              <div
                className="pointer-events-none absolute -right-10 -top-10 w-52 h-52 rounded-full bg-[#0066FF]/10 blur-3xl"
                aria-hidden="true"
              />

              <div className="relative z-10 p-5">
                {/* Selo Recomendado na borda superior direita do card */}
                <span className="absolute top-4 right-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0066FF] text-white text-[11px] font-semibold tracking-tight select-none shadow-sm z-20">
                  <Star className="w-3 h-3 fill-white text-white" />
                  <span>Recomendado</span>
                </span>

                {/* Logo Mercado Pago */}
                <div className="flex items-center gap-2 mb-4 select-none">
                  <img
                    src={mercadoPagoLogo}
                    alt="Mercado Pago"
                    className="h-9 w-auto object-contain shrink-0"
                    draggable={false}
                  />
                  <div className="leading-[1.1] tracking-tight">
                    <div className="text-[17px] font-extrabold text-[#12264A] leading-none">mercado</div>
                    <div className="text-[17px] font-extrabold text-[#00AEEF] leading-none">pago</div>
                  </div>
                </div>

                {/* Título */}
                <h2 className="text-[20px] font-extrabold text-[#12264A] tracking-tight leading-snug mt-8 mb-2">
                  Receba com segurança
                </h2>

                {/* Descrição */}
                <p className="text-[13.5px] text-[#4A6080] leading-relaxed mb-6">
                  Receba seus pagamentos com segurança e confiança direto na sua conta.
                </p>

                {/* Botão principal azul */}
                <Button
                  type="button"
                  className="w-full h-[52px] rounded-full bg-[#0066FF] hover:bg-[#0052CC] text-white font-semibold text-[15px] shadow-[0_6px_20px_rgba(0,102,255,0.30)] active:scale-[0.985] transition-all cursor-pointer border-0 flex items-center justify-center gap-2"
                  disabled={busy}
                  onClick={connectMp}
                >
                  <span>{busy ? "Abrindo..." : "Conectar conta"}</span>
                </Button>
              </div>
            </div>

            {/* ── CARTÃO 2: CRIAR CONTA NA DUB PAGO ── */}
            <div className="rounded-[22px] border border-gray-200 dark:border-white/10 bg-white dark:bg-card p-5 shadow-[0_2px_10px_rgba(0,0,0,0.04)]">
              {/* Título */}
              <h2 className="text-[19px] font-extrabold text-foreground tracking-tight leading-snug mb-3">
                Crie sua conta na Dub Pago
              </h2>

              {/* Descrição */}
              <p className="text-[13px] text-muted-foreground leading-relaxed mb-5">
                Taxa menor por Pix. Exige CNPJ/MEI e documentos, que o banco pede por e-mail.
              </p>

              {/* Botão outline */}
              <Button
                type="button"
                variant="outline"
                className="w-full h-[52px] rounded-full border border-gray-300 dark:border-white/15 bg-white dark:bg-transparent hover:bg-gray-50 text-foreground font-semibold text-[15px] active:scale-[0.985] transition-all cursor-pointer flex items-center justify-center gap-2"
                disabled={busy}
                onClick={() => setChoice("woovi")}
              >
                <span>Criar conta</span>
              </Button>
            </div>
          </motion.div>
      </div>
    </div>
  );
}
