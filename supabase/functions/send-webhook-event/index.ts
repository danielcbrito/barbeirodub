import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  formatPhoneForWhatsAppJid,
  normalizePhoneForEvolution,
  sendEvolutionBatch,
  sendEvolutionText,
} from "../_shared/evolution-client.ts";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

/**
 * Mapeamento de evento → slug do template no banco
 */
const EVENTO_TO_SLUG: Record<string, string> = {
  'agendamento_criado': 'novo_agendamento',
  'agendamento_confirmado': 'confirmacao_agendamento',
  'agendamento_cancelado': 'cancelamento_agendamento',
  'lembrete_agendamento': 'lembrete_2h',
};

/**
 * Busca o template de mensagem do banco de dados e substitui variáveis.
 */
async function gerarMensagemDoTemplate(
  supabase: any,
  evento: string,
  vars: {
    nome: string;
    data: string;
    hora: string;
    servico: string;
    preco: string;
    barbeiro: string;
    comBarbeiro: string;
    motivo: string;
  }
): Promise<string> {
  const { nome, data, hora, servico, preco, comBarbeiro, motivo } = vars;

  const slug = EVENTO_TO_SLUG[evento];
  if (slug) {
    try {
      const { data: template } = await supabase
        .from('mensagem_templates')
        .select('conteudo, ativo')
        .eq('slug', slug)
        .single();

      if (template?.conteudo && template.ativo) {
        return template.conteudo
          .replace(/\{nome\}/g, nome)
          .replace(/\{hora\}/g, hora)
          .replace(/\{data\}/g, data)
          .replace(/\{servico\}/g, servico)
          .replace(/\{barbeiro\}/g, comBarbeiro)
          .replace(/\{preco\}/g, preco);
      }
    } catch (e) {
      console.warn(`[send-webhook-event] Template '${slug}' não encontrado:`, e);
    }
  }

  // Fallback
  switch (evento) {
    case 'agendamento_criado':
      return `Olá ${nome}! 🎉\n\nSeu agendamento foi criado!\n\n📅 ${data}\n⏰ ${hora}\n✂️ ${servico}${comBarbeiro}\n💰 ${preco}\n\nAguarde a confirmação do barbeiro. 🔔`;
    case 'agendamento_confirmado':
      return `Olá ${nome}! 🎉\n\nSeu agendamento foi confirmado!\n\n📅 ${data}\n⏰ ${hora}\n✂️ ${servico}${comBarbeiro}\n💰 ${preco}\n\nAguardamos você! Qualquer dúvida, estamos à disposição.`;
    case 'agendamento_cancelado':
      return `Olá ${nome}!\n\nSeu agendamento para ${data} às ${hora}${comBarbeiro} foi cancelado.\n\nSe precisar remarcar, acesse nosso app ou entre em contato.`;
    case 'remarcacao_solicitada':
      return `Olá ${nome}!\n\nPrecisamos remarcar seu agendamento de ${data} às ${hora}${comBarbeiro}.\n\nMotivo: ${motivo}\n\nPor favor, acesse o app para escolher um novo horário.`;
    case 'lembrete_agendamento':
      return `Olá ${nome}! 📢\n\nLembrete: Seu agendamento é amanhã!\n\n📅 ${data}\n⏰ ${hora}\n✂️ ${servico}${comBarbeiro}\n\nTe esperamos!`;
    case 'atendimento_finalizado':
      return `Olá ${nome}! 💈\n\nObrigado pela visita${comBarbeiro}! Esperamos que tenha gostado do ${servico}.\n\nVolte sempre! ⭐`;
    default:
      return `Olá ${nome}! Temos uma atualização sobre seu agendamento. Acesse o app para mais detalhes.`;
  }
}

// ================================================================
// HANDLER PRINCIPAL
// ================================================================

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const raw = await req.json();

    console.log('[send-webhook-event] Evento recebido:', raw.evento);

    // ── 1. Variáveis base vindas do payload ──────────────────
    const firstContact = Array.isArray(raw.contatos) && raw.contatos.length > 0 ? raw.contatos[0] : null;

    let evento        = raw.evento || 'evento_desconhecido';
    let evento_id     = raw.evento_id || crypto.randomUUID();
    let descricao     = raw.descricao || null;
    let timestamp     = raw.timestamp || new Date().toISOString();

    let agendamento_id    = raw.agendamento_id || null;
    let data_agendamento  = raw.data || raw.agendamento?.data || null;
    let hora              = raw.hora || raw.agendamento?.hora || null;
    let duracao_minutos   = raw.duracao_minutos || null;
    let status            = raw.status || raw.agendamento?.status || null;
    let tipo_agendamento  = raw.tipo_agendamento || null;
    let observacoes       = raw.observacoes || null;

    let servico_id  = raw.servico_id || null;
    let servico     = raw.servico || raw.agendamento?.servico || null;

    let preco                   = raw.preco ?? raw.agendamento?.preco ?? null;
    let valor_total             = raw.valor_total ?? preco ?? null;
    let valor_pago_app          = raw.valor_pago_app ?? null;
    let valor_pago_creditos     = raw.valor_pago_creditos ?? null;
    let metodo_pagamento        = raw.metodo_pagamento || null;
    let saldo_creditos_restante = raw.saldo_creditos_restante ?? null;

    let cliente_id                = raw.cliente_id || firstContact?.cliente_id || null;
    let cliente_nome              = raw.cliente_nome || firstContact?.cliente_nome || null;
    let cliente_telefone          = raw.cliente_telefone || firstContact?.cliente_telefone || firstContact?.cliente_telefone_whatsapp || null;
    let cliente_telefone_whatsapp = raw.cliente_telefone_whatsapp || firstContact?.cliente_telefone_whatsapp || null;
    let cliente_email             = raw.cliente_email || null;
    let cliente_cpf               = raw.cliente_cpf || null;

    let barbeiro_id   = raw.barbeiro_id || raw.whatsapp_instance?.barbeiro_id || null;
    let barbeiro_nome = raw.barbeiro_nome || raw.agendamento?.barbeiro || raw.whatsapp_instance?.barbeiro_nome || null;
    let tenant_id     = raw.tenant_id || raw.metadata?.tenant_id || null;

    let mensagem_barbeiro = raw.mensagem_barbeiro || null;
    let mensagem          = raw.mensagem || firstContact?.mensagem || null;
    let motivo            = raw.motivo || null;
    let detalhes          = raw.detalhes || null;

    let whatsapp_instance: { instance_name: string; status: string } | null = null;

    // ── 3. Enriquecer com dados do agendamento se faltam ─────
    if (agendamento_id && (!servico || !data_agendamento || !hora || !barbeiro_id)) {
      try {
        const { data: apt } = await supabase
          .from('agendamentos')
          .select(`
            data, hora, duracao, preco, status, tipo_agendamento, observacoes,
            servico_id, barbeiro_id,
            servicos:servico_id (nome)
          `)
          .eq('id', agendamento_id)
          .single();

        if (apt) {
          data_agendamento = data_agendamento || apt.data;
          hora             = hora || apt.hora;
          duracao_minutos  = duracao_minutos || apt.duracao;
          preco            = preco ?? apt.preco;
          valor_total      = valor_total ?? apt.preco;
          status           = status || apt.status;
          tipo_agendamento = tipo_agendamento || apt.tipo_agendamento;
          observacoes      = observacoes || apt.observacoes;
          servico_id       = servico_id || apt.servico_id;
          barbeiro_id      = barbeiro_id || apt.barbeiro_id;

          if (apt.servicos && typeof apt.servicos === 'object') {
            servico = servico || (apt.servicos as { nome?: string }).nome || null;
          }
        }
      } catch (e) {
        console.warn('[send-webhook-event] Erro ao buscar agendamento:', e);
      }
    }

    // ── 4. Enriquecer dados do cliente ───────────────────────
    if (cliente_id && (!cliente_nome || !cliente_telefone)) {
      try {
        const { data: profile } = await supabase
          .from('profiles')
          .select('nome, telefone, cpf')
          .eq('id', cliente_id)
          .single();

        if (profile) {
          cliente_nome     = cliente_nome || profile.nome;
          cliente_telefone = cliente_telefone || profile.telefone;
          cliente_cpf      = cliente_cpf || profile.cpf;
        }
      } catch (e) {
        console.warn('[send-webhook-event] Erro ao buscar perfil do cliente:', e);
      }
    }

    // Garantir formato WhatsApp
    if (cliente_telefone || cliente_telefone_whatsapp) {
      cliente_telefone_whatsapp = formatPhoneForWhatsAppJid(cliente_telefone || cliente_telefone_whatsapp);
    }

    // ── 5. Enriquecer dados do barbeiro ──────────────────────
    if (barbeiro_id && !barbeiro_nome) {
      try {
        const { data: barb } = await supabase
          .from('barbeiros')
          .select('apelido')
          .eq('id', barbeiro_id)
          .single();

        if (barb) {
          barbeiro_nome = barb.apelido;
        }
      } catch (e) {
        console.warn('[send-webhook-event] Erro ao buscar barbeiro:', e);
      }
    }

    // ── 6. Resolver instância WhatsApp conectada (isolada por barbeiro/tenant) ──
    // Se não houver instância conectada → NÃO envia mensagem
    try {
      let tenantId: string | null = tenant_id;
      if (!tenantId && barbeiro_id) {
        const { data: barbData } = await supabase
          .from('barbeiros')
          .select('tenant_id')
          .eq('id', barbeiro_id)
          .maybeSingle();
        tenantId = barbData?.tenant_id || null;
      }

      // Prioridade 0: instância explicitamente informada (ex: gatilho do banco) e verificada como connected
      const requestedInstanceName = raw.whatsapp_instance?.instance_name;
      if (requestedInstanceName) {
        const { data: verifiedInst } = await supabase
          .from('whatsapp_instances')
          .select('instance_name, status')
          .eq('instance_name', requestedInstanceName)
          .eq('status', 'connected')
          .maybeSingle();
        if (verifiedInst) {
          whatsapp_instance = { instance_name: verifiedInst.instance_name, status: verifiedInst.status };
        }
      }

      // Prioridade 1: instância conectada do próprio barbeiro
      if (!whatsapp_instance && barbeiro_id) {
        const { data: barbInst } = await supabase
          .from('whatsapp_instances')
          .select('instance_name, status')
          .eq('barbeiro_id', barbeiro_id)
          .eq('status', 'connected')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (barbInst) {
          whatsapp_instance = { instance_name: barbInst.instance_name, status: barbInst.status };
        }
      }

      if (!whatsapp_instance && tenantId) {
        // Prioridade 2: instância do owner do tenant
        const { data: tenant } = await supabase
          .from('tenants')
          .select('owner_user_id')
          .eq('id', tenantId)
          .maybeSingle();

        if (tenant?.owner_user_id) {
          const { data: ownerBarbers } = await supabase
            .from('barbeiros')
            .select('id')
            .eq('tenant_id', tenantId)
            .eq('user_id', tenant.owner_user_id);

          if (ownerBarbers?.length) {
            const ownerBarberIds = ownerBarbers.map((b: { id: string }) => b.id);
            const { data: ownerInst } = await supabase
              .from('whatsapp_instances')
              .select('instance_name, status')
              .in('barbeiro_id', ownerBarberIds)
              .eq('status', 'connected')
              .order('updated_at', { ascending: false })
              .limit(1)
              .maybeSingle();

            if (ownerInst) {
              whatsapp_instance = { instance_name: ownerInst.instance_name, status: ownerInst.status };
            }
          }
        }

        // Prioridade 3: qualquer instância do mesmo tenant
        if (!whatsapp_instance) {
          const { data: tenantBarbers } = await supabase
            .from('barbeiros')
            .select('id')
            .eq('tenant_id', tenantId);

          if (tenantBarbers?.length) {
            const ids = tenantBarbers.map((b: { id: string }) => b.id);
            const { data: tenantInst } = await supabase
              .from('whatsapp_instances')
              .select('instance_name, status')
              .in('barbeiro_id', ids)
              .eq('status', 'connected')
              .order('updated_at', { ascending: false })
              .limit(1)
              .maybeSingle();

            if (tenantInst) {
              whatsapp_instance = { instance_name: tenantInst.instance_name, status: tenantInst.status };
            }
          }
        }
      }

      if (whatsapp_instance) {
        console.log('[send-webhook-event] WhatsApp encontrado:', whatsapp_instance.instance_name);
      } else {
        console.log('[send-webhook-event] Nenhuma instância WhatsApp conectada para este tenant/barbeiro. Mensagem NÃO será enviada.');
        return new Response(
          JSON.stringify({ success: false, error: 'Nenhuma instância WhatsApp conectada para esta barbearia' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
        );
      }
    } catch (e) {
      console.warn('[send-webhook-event] Erro ao buscar instância WhatsApp:', e);
      return new Response(
        JSON.stringify({ success: false, error: 'Erro ao resolver instância WhatsApp' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    // ── 7A. Fluxo em lote (disparo_mensagem_lote com múltiplos contatos) ──
    if (evento === 'disparo_mensagem_lote' && Array.isArray(raw.contatos) && raw.contatos.length > 0) {
      const batchContacts = raw.contatos
        .map((c: any) => ({
          id: c.cliente_id,
          phone: normalizePhoneForEvolution(c.cliente_telefone || c.cliente_telefone_whatsapp),
          text: (c.mensagem || mensagem || '').trim(),
        }))
        .filter((c: { phone: string; text: string }) => c.phone.length >= 10 && c.text.length > 0);

      if (batchContacts.length === 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'Nenhum contato válido para envio' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
        );
      }

      const instanceName = whatsapp_instance.instance_name;
      const runBatch = async () => {
        const result = await sendEvolutionBatch({
          instanceName,
          contacts: batchContacts,
          delayRangeMs: [5000, 10000],
          pauseEvery: 15,
          pauseMs: 45000,
          typingDelayMs: 2000,
        });

        await supabase.from('system_logs').insert({
          level: result.failed === 0 ? 'info' : result.sent > 0 ? 'warn' : 'error',
          category: 'evolution_direct',
          message: `Disparo em lote: ${result.sent}/${result.total} enviados via ${instanceName}`,
          details: {
            evento,
            evento_id,
            barbeiro_id,
            tenant_id,
            instance_name: instanceName,
            total: result.total,
            sent: result.sent,
            failed: result.failed,
            errors: result.errors.slice(0, 10),
          },
        });
        return result;
      };

      if (batchContacts.length <= 3) {
        const result = await runBatch();
        return new Response(
          JSON.stringify({ success: result.sent > 0, evento_id, ...result, instance_name: instanceName }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      EdgeRuntime.waitUntil(runBatch());
      return new Response(
        JSON.stringify({
          success: true,
          queued: true,
          evento_id,
          total: batchContacts.length,
          instance_name: instanceName,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // ── 7B. Gerar mensagem do template (se não veio pronta) ──
    if (!mensagem && evento !== 'disparo_mensagem') {
      const primeiroNome = cliente_nome?.split(' ')[0] || 'Cliente';
      const dataFormatada = data_agendamento
        ? new Date(data_agendamento + 'T00:00:00').toLocaleDateString('pt-BR', {
            weekday: 'long', day: '2-digit', month: 'long',
          })
        : '';
      const horaFormatada = hora ? hora.substring(0, 5) : '';
      const servicoTexto  = servico || 'seu serviço';
      const precoTexto    = preco != null ? `R$ ${Number(preco).toFixed(2).replace('.', ',')}` : '';
      const barbeiroTexto = barbeiro_nome || '';
      const comBarbeiro   = barbeiroTexto ? ` com ${barbeiroTexto}` : '';

      mensagem = await gerarMensagemDoTemplate(supabase, evento, {
        nome: primeiroNome,
        data: dataFormatada,
        hora: horaFormatada,
        servico: servicoTexto,
        preco: precoTexto,
        barbeiro: barbeiroTexto,
        comBarbeiro,
        motivo: motivo || 'Imprevisto',
      });
    }

    // ── 8. Enviar diretamente para Evolution API v2 ──────────
    const targetPhone = normalizePhoneForEvolution(cliente_telefone || cliente_telefone_whatsapp);
    if (!targetPhone || !mensagem) {
      console.warn('[send-webhook-event] Telefone ou mensagem ausente:', { hasPhone: !!targetPhone, hasMsg: !!mensagem });
      return new Response(
        JSON.stringify({ success: false, error: 'Telefone do cliente ou mensagem ausente' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    console.log('[send-webhook-event] Enviando direto na Evolution:', {
      evento,
      instance: whatsapp_instance.instance_name,
      phonePrefix: targetPhone.slice(0, 4) + '****',
    });

    const evoResult = await sendEvolutionText({
      instanceName: whatsapp_instance.instance_name,
      phone: targetPhone,
      text: mensagem,
      delayMs: 1200,
    });

    if (!evoResult.ok) {
      console.error('[send-webhook-event] Evolution erro:', evoResult.status, evoResult.error);

      await supabase.from('system_logs').insert({
        level: 'error',
        category: 'evolution_direct',
        message: `Falha ao enviar evento ${evento} via Evolution`,
        details: {
          evento,
          evento_id,
          agendamento_id,
          cliente_id,
          barbeiro_id,
          status_code: evoResult.status,
          error: evoResult.error,
          whatsapp_instance_name: whatsapp_instance.instance_name,
        },
      });

      return new Response(
        JSON.stringify({ success: false, error: evoResult.error || `Evolution retornou status ${evoResult.status}` }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    console.log('[send-webhook-event] ✅ Enviado com sucesso via Evolution');

    await supabase.from('system_logs').insert({
      level: 'info',
      category: 'evolution_direct',
      message: `Evento ${evento} enviado via Evolution`,
      details: {
        evento,
        evento_id,
        agendamento_id,
        cliente_id,
        barbeiro_id,
        cliente_telefone_whatsapp,
        whatsapp_instance_name: whatsapp_instance.instance_name,
      },
    });

    return new Response(
      JSON.stringify({ success: true, evento_id, instance_name: whatsapp_instance.instance_name }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('[send-webhook-event] Erro fatal:', error);
    return new Response(
      JSON.stringify({ success: false, error: error instanceof Error ? error.message : 'Erro desconhecido' }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
    );
  }
});
