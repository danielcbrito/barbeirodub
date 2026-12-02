import { describe, expect, test, vi } from "vitest";
import {
  formatItemReason,
  extractDebtFromAppointment,
  getCancellationFeeBadge,
  dispenseCancellationDebt,
} from "../src/lib/barberCancellationFee";

// Mock do cliente Supabase usado por barberCancellationFee.ts.
// A factory le `config` no momento da chamada (runtime), nao na definicao,
// evitando o TDZ do `vi` causado pela elevação do `vi.mock` acima dos imports.
let config: {
  rpcResult: { data?: any; error?: any };
  tables: Record<string, { existingRow: any | null; updateError: Error | null; updateAffectedRows?: number }>;
  rpcCalls: number;
} = {
  rpcResult: { data: null, error: new Error("RPC unavailable") },
  tables: {},
  rpcCalls: 0,
};

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: () => {
      config.rpcCalls += 1;
      return Promise.resolve(config.rpcResult);
    },
    from: (table: string) => {
      const t = config.tables[table] || { existingRow: null, updateError: null };
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: t.existingRow, error: null }),
          }),
        }),
        update: () => {
          const chain: any = {};
          chain.eq = () => chain;
          chain.select = () =>
            Promise.resolve(
              t.updateError
                ? { data: null, error: t.updateError }
                : {
                    data:
                      (t.updateAffectedRows !== undefined
                        ? t.updateAffectedRows > 0
                        : t.existingRow !== null
                      )
                        ? [{ id: t.existingRow?.id ?? "updated" }]
                        : [],
                    error: null,
                  }
            );
          return chain;
        },
      };
    },
  },
}));

function configureSupabase({
  rpcResult = { data: null, error: new Error("RPC unavailable") },
  tables = {},
}: {
  rpcResult?: { data?: any; error?: any };
  tables?: Record<string, { existingRow: any | null; updateError: Error | null; updateAffectedRows?: number }>;
} = {}) {
  config.rpcResult = rpcResult;
  config.tables = tables;
  config.rpcCalls = 0;
}

describe("formatItemReason — formata motivo legível de item de taxa", () => {
  test("sem item retorna mensagem padrão", () => {
    expect(formatItemReason()).toBe("Taxa de cancelamento/falta pendente");
    expect(formatItemReason(undefined)).toBe("Taxa de cancelamento/falta pendente");
    expect(formatItemReason(null)).toBe("Taxa de cancelamento/falta pendente");
  });

  test("motivo 'falta' gera rótulo de falta com valor", () => {
    const resultado = formatItemReason({
      motivo: "falta",
      valor_taxa: 20,
      created_at: "2026-11-20T14:30:00",
    });
    expect(resultado).toContain("Falta");
    expect(resultado).toContain("R$ 20,00");
  });

  test("motivo 'cancelamento_tardio' gera rótulo de cancelamento com menos de 2h", () => {
    const resultado = formatItemReason({
      motivo: "cancelamento_tardio",
      valor_taxa: 15,
      created_at: "2026-11-20T14:30:00",
    });
    expect(resultado).toContain("Cancelamento com menos de 2h");
    expect(resultado).toContain("R$ 15,00");
  });

  test("motivo com 'no_show' trata como falta", () => {
    const resultado = formatItemReason({
      motivo: "no_show",
      valor_taxa: 30,
    });
    expect(resultado).toContain("Falta");
    expect(resultado).toContain("R$ 30,00");
  });

  test("motivo personalizado preserva o texto original", () => {
    const resultado = formatItemReason({
      motivo: "Taxa de cancelamento por atraso",
      valor_taxa: 25,
    });
    expect(resultado).toContain("Taxa de cancelamento por atraso");
    expect(resultado).toContain("R$ 25,00");
  });

  test("sem data ainda exibe o valor", () => {
    const resultado = formatItemReason({
      motivo: "falta",
      valor_taxa: 10,
    });
    expect(resultado).toContain("Falta");
    expect(resultado).toContain("R$ 10,00");
  });
});

describe("extractDebtFromAppointment — extrai débito pendente de agendamento", () => {
  test("sem agendamento não tem débito", () => {
    const resultado = extractDebtFromAppointment(undefined);
    expect(resultado.hasDebt).toBe(false);
    expect(resultado.debtAmount).toBe(0);
    expect(resultado.servicePrice).toBe(0);
    expect(resultado.totalToCollect).toBe(0);
  });

  test("observação com 'Taxa pendente inclusa: R$ XX,XX' detecta débito", () => {
    const resultado = extractDebtFromAppointment({
      preco: 50,
      observacoes: "Taxa pendente inclusa: R$ 20,00",
    });
    expect(resultado.hasDebt).toBe(true);
    expect(resultado.debtAmount).toBe(20);
    expect(resultado.servicePrice).toBe(30);
    expect(resultado.totalToCollect).toBe(50);
  });

  test("observação com formato R$ com ponto de milhar", () => {
    const resultado = extractDebtFromAppointment({
      preco: 150,
      observacoes: "Taxa pendente inclusa: R$ 1.200,00",
    });
    expect(resultado.hasDebt).toBe(true);
    expect(resultado.debtAmount).toBe(1200);
  });

  test("serviço com preço menor que preço do agendamento e obs menciona taxa", () => {
    const resultado = extractDebtFromAppointment({
      preco: 60,
      servico: { preco: 40, nome: "Corte", duracao_minutos: 30 },
      observacoes: "Taxa de cancelamento aplicada",
    });
    expect(resultado.hasDebt).toBe(true);
    expect(resultado.debtAmount).toBe(20);
    expect(resultado.servicePrice).toBe(40);
  });

  test("sem indicadores de débito retorna hasDebt false", () => {
    const resultado = extractDebtFromAppointment({
      preco: 40,
      observacoes: "Cliente chegou no horário",
    });
    expect(resultado.hasDebt).toBe(false);
    expect(resultado.debtAmount).toBe(0);
    expect(resultado.servicePrice).toBe(40);
    expect(resultado.totalToCollect).toBe(40);
  });

  test("preço zero sem observações não tem débito", () => {
    const resultado = extractDebtFromAppointment({ preco: 0 });
    expect(resultado.hasDebt).toBe(false);
    expect(resultado.debtAmount).toBe(0);
  });
});

describe("getCancellationFeeBadge — determina status da taxa para exibição na agenda", () => {
  test("fee_status 'pago' retorna badge de taxa recebida", () => {
    const resultado = getCancellationFeeBadge(
      { id: "apt-1", fee_status: "pago" },
      new Map()
    );
    expect(resultado).not.toBeNull();
    expect(resultado!.status).toBe("pago");
    expect(resultado!.label).toBe("Taxa recebida ✓");
  });

  test("fee_status 'pendente' retorna badge de taxa pendente", () => {
    const resultado = getCancellationFeeBadge(
      { id: "apt-1", fee_status: "pendente" },
      new Map()
    );
    expect(resultado).not.toBeNull();
    expect(resultado!.status).toBe("pendente");
    expect(resultado!.label).toBe("Taxa pendente");
  });

  test("observação com 'taxa recebida' retorna pago", () => {
    const resultado = getCancellationFeeBadge({
      id: "apt-1",
      observacoes: "Pagamento: taxa recebida via Pix",
    });
    expect(resultado).not.toBeNull();
    expect(resultado!.status).toBe("pago");
    expect(resultado!.label).toBe("Taxa recebida ✓");
  });

  test("observação com 'taxa paga' retorna pago", () => {
    const resultado = getCancellationFeeBadge({
      id: "apt-1",
      observacoes: "Taxa paga em dinheiro",
    });
    expect(resultado).not.toBeNull();
    expect(resultado!.status).toBe("pago");
  });

  test("observação com 'taxa de cancelamento paga' retorna pago", () => {
    const resultado = getCancellationFeeBadge({
      id: "apt-1",
      observacoes: "Confirmado: taxa de cancelamento paga",
    });
    expect(resultado).not.toBeNull();
    expect(resultado!.status).toBe("pago");
  });

  test("observação com 'taxa pendente' retorna pendente", () => {
    const resultado = getCancellationFeeBadge({
      id: "apt-1",
      observacoes: "Aguardando: taxa pendente",
    });
    expect(resultado).not.toBeNull();
    expect(resultado!.status).toBe("pendente");
    expect(resultado!.label).toBe("Taxa pendente");
  });

  test("observação com 'taxa de cancelamento pendente' retorna pendente", () => {
    const resultado = getCancellationFeeBadge({
      id: "apt-1",
      observacoes: "Taxa de cancelamento pendente de pagamento",
    });
    expect(resultado).not.toBeNull();
    expect(resultado!.status).toBe("pendente");
  });

  test("agendamento cancelado com débito detectado retorna pendente", () => {
    const resultado = getCancellationFeeBadge({
      id: "apt-1",
      status: "cancelled_by_user",
      preco: 50,
      observacoes: "Taxa pendente inclusa: R$ 15,00",
    });
    expect(resultado).not.toBeNull();
    expect(resultado!.status).toBe("pendente");
  });

  test("agendamento cancelado sem débito retorna null", () => {
    const resultado = getCancellationFeeBadge({
      id: "apt-1",
      status: "cancelled_by_user",
      preco: 50,
      observacoes: "Cancelou com mais de 2h de antecedência",
    });
    expect(resultado).toBeNull();
  });

  test("agendamento confirmado sem taxa retorna null", () => {
    const resultado = getCancellationFeeBadge({
      id: "apt-1",
      status: "confirmed",
      preco: 40,
    });
    expect(resultado).toBeNull();
  });

  test("feeMap tem prioridade sobre fee_status", () => {
    const feeMap = new Map([["apt-1", "pago"]]);
    const resultado = getCancellationFeeBadge(
      { id: "apt-1", fee_status: "pendente" },
      feeMap
    );
    expect(resultado!.status).toBe("pago");
    expect(resultado!.label).toBe("Taxa recebida ✓");
  });

  test("feeMap 'pendente' sobrescreve observação paga", () => {
    const feeMap = new Map([["apt-1", "pendente"]]);
    const resultado = getCancellationFeeBadge(
      {
        id: "apt-1",
        observacoes: "Taxa recebida via Pix",
      },
      feeMap
    );
    expect(resultado!.status).toBe("pendente");
    expect(resultado!.label).toBe("Taxa pendente");
  });
});

describe("dispenseCancellationDebt — libera manualmente a taxa de cancelamento", () => {
  const clienteId = "cliente-1";

  test("retorna false quando nenhuma linha de informacoes_empresa existe e nenhum fallback persiste (BUG: antes retornava true)", async () => {
    configureSupabase({
      tables: {
        informacoes_empresa: { existingRow: null, updateError: null },
        cliente_debitos_cancelamento: { existingRow: null, updateError: new Error("tabela inexistente") },
      },
    });

    const resultado = await dispenseCancellationDebt({ clienteId });

    expect(resultado).toBe(false);
  });

  test("retorna true quando a RPC dispensar_debito_cliente tem sucesso", async () => {
    configureSupabase({
      rpcResult: { data: { success: true }, error: null },
    });

    const resultado = await dispenseCancellationDebt({ clienteId });

    expect(resultado).toBe(true);
    expect(config.rpcCalls).toBe(1);
  });

  test("retorna true quando o fallback em informacoes_empresa atualiza a linha existente", async () => {
    configureSupabase({
      tables: {
        informacoes_empresa: {
          existingRow: { id: "linha-1", valor: "{}" },
          updateError: null,
        },
      },
    });

    const resultado = await dispenseCancellationDebt({ clienteId });

    expect(resultado).toBe(true);
  });

  test("retorna false quando a linha de informacoes_empresa existe mas a atualizacao falha", async () => {
    configureSupabase({
      tables: {
        informacoes_empresa: {
          existingRow: { id: "linha-1", valor: "{}" },
          updateError: new Error("falha ao atualizar"),
        },
      },
    });

    const resultado = await dispenseCancellationDebt({ clienteId });

    expect(resultado).toBe(false);
  });

  test("retorna true quando o fallback cliente_debitos_cancelamento prospera", async () => {
    configureSupabase({
      tables: {
        informacoes_empresa: { existingRow: null, updateError: null },
        cliente_debitos_cancelamento: { existingRow: { id: "debito-1", cliente_id: clienteId }, updateError: null },
      },
    });

    const resultado = await dispenseCancellationDebt({ clienteId });

    expect(resultado).toBe(true);
  });

  test("retorna false quando a atualizacao de informacoes_empresa nao afeta nenhuma linha (sucesso silencioso sem persistir)", async () => {
    configureSupabase({
      tables: {
        informacoes_empresa: { existingRow: { id: "linha-1", valor: "{}" }, updateError: null, updateAffectedRows: 0 },
        cliente_debitos_cancelamento: { existingRow: null, updateError: null },
      },
    });

    const resultado = await dispenseCancellationDebt({ clienteId });

    expect(resultado).toBe(false);
  });

  test("retorna false quando clienteId nao e informado", async () => {
    const resultado = await dispenseCancellationDebt({ clienteId: "" });
    expect(resultado).toBe(false);
  });
});
