import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { sendEvolutionText } from "../_shared/evolution-client.ts";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const BARBEARIA_DUB_TENANT_ID = "73d61f2f-b369-41f3-8915-8e6de52d6378";

/**
 * Gera um código numérico de 6 dígitos
 */
function generateCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

async function findConnectedInstanceForTenant(
  supabase: any,
  tenantId: string,
  knownOwnerUserId?: string | null,
): Promise<{ instance_name: string; status: string } | null> {
  const { data: tenantBarbers } = await supabase
    .from('barbeiros')
    .select('id, user_id')
    .eq('tenant_id', tenantId)
    .eq('ativo', true)
    .is('deleted_at', null);

  if (!tenantBarbers?.length) return null;

  const ownerUserId = knownOwnerUserId
    ?? (await supabase
        .from('tenants')
        .select('owner_user_id')
        .eq('id', tenantId)
        .maybeSingle()).data?.owner_user_id;

  const ownerBarberIds = tenantBarbers
    .filter((barber: { id: string; user_id: string | null }) => barber.user_id === ownerUserId)
    .map((barber: { id: string }) => barber.id);
  const tenantBarberIds = tenantBarbers.map((barber: { id: string }) => barber.id);

  const findConnected = async (barberIds: string[]) => {
    if (!barberIds.length) return null;
    const { data } = await supabase
      .from('whatsapp_instances')
      .select('instance_name, status')
      .in('barbeiro_id', barberIds)
      .eq('status', 'connected')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    return data;
  };

  const connected = (await findConnected(ownerBarberIds)) ?? (await findConnected(tenantBarberIds));
  return connected ? { instance_name: connected.instance_name, status: connected.status } : null;
}

/**
 * Resolve a instância conectada do tenant do usuário.
 * Para novos cadastros sem tenant vinculado, envia pelo número oficial da Barbearia DUB.
 */
async function getWhatsAppInstance(
  supabase: any,
  userId: string,
): Promise<{ instance_name: string; status: string } | null> {
  try {
    const [{ data: ownBarber }, { data: ownedTenant }, { data: clientTenant }] = await Promise.all([
      supabase
        .from('barbeiros')
        .select('tenant_id')
        .eq('user_id', userId)
        .is('deleted_at', null)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('tenants')
        .select('id')
        .eq('owner_user_id', userId)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('tenant_clientes')
        .select('tenant_id')
        .eq('user_id', userId)
        .eq('blocked', false)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const tenantId = ownBarber?.tenant_id ?? ownedTenant?.id ?? clientTenant?.tenant_id ?? null;
    if (tenantId) {
      const tenantInst = await findConnectedInstanceForTenant(
        supabase,
        tenantId,
        ownedTenant?.id === tenantId ? userId : null,
      );
      if (tenantInst) return tenantInst;
    }

    // Fallback oficial para novos cadastros sem tenant: Barbearia DUB
    const dubInst = await findConnectedInstanceForTenant(supabase, BARBEARIA_DUB_TENANT_ID);
    if (dubInst) {
      console.info('[whatsapp-verification] Usando instância oficial Barbearia DUB:', dubInst.instance_name);
      return dubInst;
    }
  } catch (e) {
    console.warn('[whatsapp-verification] Não foi possível resolver a instância do tenant:', e);
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const { action, ...data } = await req.json();
    console.log(`[whatsapp-verification] Action: ${action}`);

    // =============================================
    // ACTION: generate - Gerar e enviar código
    // =============================================
    if (action === "generate") {
      const { user_id, phone, user_name, user_email, user_cpf } = data;

      if (!user_id || !phone) {
        return new Response(
          JSON.stringify({ success: false, error: "user_id e phone são obrigatórios" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400 }
        );
      }

      await supabase
        .from('whatsapp_verification_codes')
        .update({ expires_at: new Date().toISOString() })
        .eq('user_id', user_id)
        .is('verified_at', null);

      const code = generateCode();
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

      const { error: insertError } = await supabase
        .from('whatsapp_verification_codes')
        .insert({
          user_id,
          phone,
          code,
          expires_at: expiresAt.toISOString(),
          user_name,
          user_email,
          user_cpf,
        });

      if (insertError) {
        console.error('[whatsapp-verification] Erro ao salvar código:', insertError);
        return new Response(
          JSON.stringify({ success: false, error: "Erro ao gerar código" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500 }
        );
      }

      const mensagemWhatsApp = `Seu código de verificação é: *${code}*\n\nVálido por 5 minutos.`;
      const whatsappInstance = await getWhatsAppInstance(supabase, user_id);

      if (whatsappInstance) {
        console.log('[whatsapp-verification] Enviando código direto via Evolution:', whatsappInstance.instance_name);

        EdgeRuntime.waitUntil((async () => {
          const evoRes = await sendEvolutionText({
            instanceName: whatsappInstance.instance_name,
            phone,
            text: mensagemWhatsApp,
            delayMs: 800,
          });

          try {
            await supabase.from('system_logs').insert({
              level: evoRes.ok ? 'info' : 'warn',
              category: 'whatsapp_verification',
              message: evoRes.ok
                ? 'Código de verificação enviado via Evolution'
                : 'Falha ao enviar código via Evolution',
              details: {
                user_id,
                phone,
                provider: 'evolution_direct',
                success: evoRes.ok,
                status_code: evoRes.status,
                error: evoRes.error || null,
                whatsapp_instance_name: whatsappInstance.instance_name,
              },
              user_id,
            });
          } catch (logErr) {
            console.error('[whatsapp-verification] Erro ao registrar log:', logErr);
          }
        })());
      } else {
        console.warn('[whatsapp-verification] Nenhuma instância WhatsApp conectada (nem Barbearia DUB)');
        await supabase.from('system_logs').insert({
          level: 'warn',
          category: 'whatsapp_verification',
          message: 'Código gerado, mas nenhuma instância WhatsApp conectada para envio',
          details: { user_id, phone, provider: 'evolution_direct' },
          user_id,
        });
      }

      return new Response(
        JSON.stringify({ 
          success: true, 
          message: "Código enviado para seu WhatsApp" 
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =============================================
    // ACTION: verify - Verificar código
    // =============================================
    if (action === "verify") {
      const { user_id, code } = data;

      if (!user_id || !code) {
        return new Response(
          JSON.stringify({ success: false, error: "Código inválido ou expirado" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400 }
        );
      }

      // Se houver JWT, ele DEVE bater com o user_id informado (previne verificar em nome de outro).
      const authHeader = req.headers.get('authorization') ?? req.headers.get('Authorization');
      if (authHeader?.startsWith('Bearer ')) {
        const supabaseAuth = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
          global: { headers: { Authorization: authHeader } },
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });
        const { data: { user: caller } } = await supabaseAuth.auth.getUser();
        if (!caller || caller.id !== user_id) {
          return new Response(
            JSON.stringify({ success: false, error: "Código inválido ou expirado" }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400 }
          );
        }
      }

      const { data: verification, error: fetchError } = await supabase
        .from('whatsapp_verification_codes')
        .select('*')
        .eq('user_id', user_id)
        .is('verified_at', null)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      if (fetchError || !verification) {
        return new Response(
          JSON.stringify({ success: false, error: "Código inválido ou expirado" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400 }
        );
      }

      await supabase
        .from('whatsapp_verification_codes')
        .update({ attempts: (verification.attempts || 0) + 1 })
        .eq('id', verification.id);

      if (verification.code !== code) {
        const attempts = (verification.attempts || 0) + 1;
        if (attempts >= 5) {
          await supabase
            .from('whatsapp_verification_codes')
            .update({ expires_at: new Date().toISOString() })
            .eq('id', verification.id);
        }
        return new Response(
          JSON.stringify({ success: false, error: "Código inválido ou expirado" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400 }
        );
      }

      // Marca como consumido ATOMICAMENTE — só passa se ninguém consumiu antes.
      const { data: consumed, error: consumeErr } = await supabase
        .from('whatsapp_verification_codes')
        .update({ verified_at: new Date().toISOString() })
        .eq('id', verification.id)
        .is('verified_at', null)
        .select('id')
        .maybeSingle();

      if (consumeErr || !consumed) {
        return new Response(
          JSON.stringify({ success: false, error: "Código inválido ou expirado" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400 }
        );
      }

      const { error: updateAuthError } = await supabase.auth.admin.updateUserById(user_id, {
        email_confirm: true,
      });

      if (updateAuthError) {
        console.error('[whatsapp-verification] Erro ao confirmar email:', updateAuthError);
      }

      const { data: verifiedUser } = await supabase.auth.admin.getUserById(user_id);
      const isTenantSignup =
        String(verifiedUser?.user?.user_metadata?.is_tenant_signup ?? '').toLowerCase() === 'true';

      if (isTenantSignup) {
        const { error: roleError } = await supabase.rpc('assign_tenant_admin_role', {
          p_user_id: user_id,
        });

        if (roleError) {
          console.error('[whatsapp-verification] Erro ao atribuir tenant_admin:', roleError);
          return new Response(
            JSON.stringify({
              success: false,
              error: 'Cadastro confirmado, mas não foi possível liberar o painel da barbearia. Tente entrar novamente.',
            }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500 }
          );
        }
      }

      console.log('[whatsapp-verification] Verificação concluída com sucesso para:', user_id);

      return new Response(
        JSON.stringify({ 
          success: true, 
          message: "Código verificado com sucesso! Seu cadastro está confirmado." 
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =============================================
    // ACTION: resend - Reenviar código
    // =============================================
    if (action === "resend") {
      const { user_id } = data;

      if (!user_id) {
        return new Response(
          JSON.stringify({ success: false, error: "user_id é obrigatório" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400 }
        );
      }

      const { data: lastCode } = await supabase
        .from('whatsapp_verification_codes')
        .select('*')
        .eq('user_id', user_id)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      if (!lastCode) {
        return new Response(
          JSON.stringify({ success: false, error: "Nenhum cadastro encontrado" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400 }
        );
      }

      const lastCreated = new Date(lastCode.created_at);
      const now = new Date();
      const diffSeconds = (now.getTime() - lastCreated.getTime()) / 1000;

      if (diffSeconds < 60) {
        const remaining = Math.ceil(60 - diffSeconds);
        return new Response(
          JSON.stringify({ 
            success: false, 
            error: `Aguarde ${remaining} segundos para reenviar o código.`,
            cooldown_remaining: remaining
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 429 }
        );
      }

      await supabase
        .from('whatsapp_verification_codes')
        .update({ expires_at: new Date().toISOString() })
        .eq('user_id', user_id)
        .is('verified_at', null);

      const newCode = generateCode();
      const newExpiresAt = new Date(Date.now() + 5 * 60 * 1000);

      const { error: insertError } = await supabase
        .from('whatsapp_verification_codes')
        .insert({
          user_id,
          phone: lastCode.phone,
          code: newCode,
          expires_at: newExpiresAt.toISOString(),
          user_name: lastCode.user_name,
          user_email: lastCode.user_email,
          user_cpf: lastCode.user_cpf,
        });

      if (insertError) {
        console.error('[whatsapp-verification] Erro ao salvar novo código:', insertError);
        return new Response(
          JSON.stringify({ success: false, error: "Erro ao gerar novo código" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500 }
        );
      }

      const whatsappInstance = await getWhatsAppInstance(supabase, user_id);
      if (!whatsappInstance) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "WhatsApp de envio desconectado no momento. Tente novamente em instantes.",
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 503 }
        );
      }

      const resendMensagemWhatsApp = `Seu novo código de verificação é: *${newCode}*\n\nVálido por 5 minutos.`;
      const evoRes = await sendEvolutionText({
        instanceName: whatsappInstance.instance_name,
        phone: lastCode.phone,
        text: resendMensagemWhatsApp,
        delayMs: 800,
      });

      await supabase.from('system_logs').insert({
        level: evoRes.ok ? 'info' : 'warn',
        category: 'whatsapp_verification',
        message: evoRes.ok
          ? 'Código reenviado via Evolution'
          : 'Falha ao reenviar código via Evolution',
        details: {
          user_id,
          phone: lastCode.phone,
          provider: 'evolution_direct',
          success: evoRes.ok,
          status_code: evoRes.status,
          error: evoRes.error || null,
          whatsapp_instance_name: whatsappInstance.instance_name,
        },
        user_id,
      });

      if (!evoRes.ok) {
        return new Response(
          JSON.stringify({ success: false, error: "Não foi possível enviar o código no WhatsApp agora." }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 502 }
        );
      }

      return new Response(
        JSON.stringify({ success: true, message: "Novo código enviado para seu WhatsApp" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ success: false, error: "Ação inválida" }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400 }
    );

  } catch (error: any) {
    console.error("[whatsapp-verification] Erro:", error);
    return new Response(
      JSON.stringify({ success: false, error: error.message || "Erro interno" }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500 }
    );
  }
});
