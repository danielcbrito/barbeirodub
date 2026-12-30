export interface EvolutionSendResult {
  ok: boolean;
  status: number;
  error?: string;
}

export interface EvolutionBatchContact {
  phone: string;
  text: string;
  id?: string;
}

export interface EvolutionBatchResult {
  total: number;
  sent: number;
  failed: number;
  errors: Array<{ id?: string; error: string }>;
}

export function normalizePhoneForEvolution(phone: string | null | undefined): string {
  if (!phone) return '';
  let digits = String(phone).replace(/@s\.whatsapp\.net$/i, '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length >= 10 && digits.length <= 11 && !digits.startsWith('55')) {
    digits = '55' + digits;
  }
  return digits;
}

export function formatPhoneForWhatsAppJid(phone: string | null | undefined): string {
  const normalized = normalizePhoneForEvolution(phone);
  return normalized ? `${normalized}@s.whatsapp.net` : '';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomBetween(minMs: number, maxMs: number): number {
  if (maxMs <= minMs) return minMs;
  return Math.floor(minMs + Math.random() * (maxMs - minMs));
}

export async function sendEvolutionText(opts: {
  instanceName: string;
  phone: string;
  text: string;
  delayMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<EvolutionSendResult> {
  const baseUrl = (Deno.env.get('EVOLUTION_API_URL') || '').replace(/\/+$/, '');
  const apiToken = Deno.env.get('EVOLUTION_API_TOKEN') || '';

  if (!baseUrl || !apiToken) {
    return { ok: false, status: 500, error: 'EVOLUTION_API_URL ou EVOLUTION_API_TOKEN não configurados' };
  }

  const instanceName = (opts.instanceName || '').trim();
  const number = normalizePhoneForEvolution(opts.phone);
  const text = (opts.text || '').trim();

  if (!instanceName) {
    return { ok: false, status: 400, error: 'instanceName obrigatório' };
  }
  if (!number || number.length < 10) {
    return { ok: false, status: 400, error: 'Número de telefone inválido' };
  }
  if (!text) {
    return { ok: false, status: 400, error: 'Mensagem vazia' };
  }

  const doFetch = opts.fetchImpl ?? fetch;
  const url = `${baseUrl}/message/sendText/${encodeURIComponent(instanceName)}`;

  try {
    const res = await doFetch(url, {
      method: 'POST',
      headers: {
        apikey: apiToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        number,
        text,
        delay: opts.delayMs ?? 1200,
        linkPreview: false,
      }),
    });

    if (!res.ok) {
      const errText = (await res.text().catch(() => '')).slice(0, 300);
      return { ok: false, status: res.status, error: `Evolution HTTP ${res.status}${errText ? `: ${errText}` : ''}` };
    }

    return { ok: true, status: res.status };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function sendEvolutionBatch(opts: {
  instanceName: string;
  contacts: EvolutionBatchContact[];
  delayRangeMs?: [number, number];
  pauseEvery?: number;
  pauseMs?: number;
  typingDelayMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<EvolutionBatchResult> {
  const [minDelay, maxDelay] = opts.delayRangeMs ?? [5000, 10000];
  const pauseEvery = opts.pauseEvery ?? 15;
  const pauseMs = opts.pauseMs ?? 45000;
  const typingDelayMs = opts.typingDelayMs ?? 2000;

  let sent = 0;
  let failed = 0;
  const errors: Array<{ id?: string; error: string }> = [];

  for (let i = 0; i < opts.contacts.length; i++) {
    const contact = opts.contacts[i];
    const res = await sendEvolutionText({
      instanceName: opts.instanceName,
      phone: contact.phone,
      text: contact.text,
      delayMs: typingDelayMs,
      fetchImpl: opts.fetchImpl,
    });

    if (res.ok) {
      sent++;
    } else {
      failed++;
      errors.push({ id: contact.id, error: res.error || `HTTP ${res.status}` });
    }

    const isLast = i === opts.contacts.length - 1;
    if (!isLast) {
      if (pauseEvery > 0 && (i + 1) % pauseEvery === 0 && pauseMs > 0) {
        await sleep(pauseMs);
      } else if (maxDelay > 0) {
        await sleep(randomBetween(minDelay, maxDelay));
      }
    }
  }

  return { total: opts.contacts.length, sent, failed, errors };
}