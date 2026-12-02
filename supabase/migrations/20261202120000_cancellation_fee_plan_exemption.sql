-- Migration: Isentar clientes com plano ativo da taxa de cancelamento
-- Altera a regra: apenas clientes NÃO-plano pagam taxa de cancelamento/falta.
-- Clientes com assinatura ativa (status 'active' ou 'pending_cash') são isentos.

CREATE OR REPLACE FUNCTION public.notify_barber_appointment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event text;
  v_title text;
  v_body text;
  v_servico_nome text := 'Corte';
  v_cliente_nome text := 'Cliente';
  v_hora_str text;
  v_url text := 'https://djtpzvujzmrrslirzwun.supabase.co/functions/v1/send-push-notification';
  v_secret text;
  v_target_barber uuid;
  v_taxa_valor numeric := 0;
  v_debito_json jsonb;
  v_regra_json jsonb;
  v_appointment_ts timestamp;
  v_has_active_plan boolean := false;
BEGIN
  -- Detecta o evento
  IF TG_OP = 'INSERT' THEN
    -- Apenas notifica se foi criado por cliente/usuário
    IF COALESCE(NEW.criado_por, 'cliente') NOT IN ('cliente', 'usuario', 'user') THEN
      RETURN NEW;
    END IF;
    v_event := 'novo_agendamento';
    v_target_barber := NEW.barbeiro_id;

  ELSIF TG_OP = 'UPDATE' THEN
    v_target_barber := NEW.barbeiro_id;

    -- Cancelamento pelo cliente
    IF NEW.status = 'cancelled_by_user' AND COALESCE(OLD.status::text, '') <> 'cancelled_by_user' THEN
      v_event := 'cancelado';

    -- No-show
    ELSIF NEW.status = 'no_show' AND COALESCE(OLD.status::text, '') <> 'no_show' THEN
      v_event := 'no_show';

    -- Confirmação pelo cliente
    ELSIF COALESCE(NEW.cliente_confirmou, false) = true AND COALESCE(OLD.cliente_confirmou, false) = false THEN
      v_event := 'confirmado';

    -- Remarcação (mudou data ou hora e não é cancelamento)
    ELSIF (NEW.data <> OLD.data OR NEW.hora <> OLD.hora)
          AND NEW.status::text NOT IN ('cancelled_by_user', 'cancelled_by_admin', 'excluido') THEN
      v_event := 'remarcado';
    ELSE
      RETURN NEW;
    END IF;
  ELSE
    RETURN NEW;
  END IF;

  IF v_target_barber IS NULL THEN
    RETURN NEW;
  END IF;

  -- Nome do cliente
  SELECT COALESCE(p.nome, 'Cliente')
    INTO v_cliente_nome
    FROM public.profiles p
   WHERE p.id = NEW.user_id;

  -- Nome do serviço
  SELECT COALESCE(s.nome, 'Corte')
    INTO v_servico_nome
    FROM public.servicos s
   WHERE s.id = NEW.servico_id;

  v_hora_str := trim(to_char(NEW.hora, 'HH24:MI'));

  -- Formatação das Notificações Push
  IF v_event = 'novo_agendamento' THEN
    -- Novo agendamento:
    -- Título: “Novo cliente agendou”
    -- Corpo: “[Serviço] • [hora]”
    v_title := 'Novo cliente agendou';
    v_body  := v_servico_nome || ' • ' || v_hora_str;

  ELSIF v_event = 'cancelado' THEN
    -- Verifica se o cancelamento tem taxa associada
    v_taxa_valor := 0;

    -- VERIFICAÇÃO DE PLANO ATIVO: clientes com plano ativo são isentos da taxa de cancelamento
    SELECT EXISTS (
      SELECT 1 FROM public.assinaturas
      WHERE user_id = NEW.user_id
        AND status IN ('active', 'pending_cash')
        AND (next_billing_date IS NULL OR next_billing_date >= now()::date)
      LIMIT 1
    ) INTO v_has_active_plan;

    -- 1) Consulta registro de débito em informacoes_empresa
    SELECT valor::jsonb INTO v_debito_json
      FROM public.informacoes_empresa
     WHERE categoria = 'debitos_cliente'
       AND chave = 'debito_cancelamento_' || NEW.user_id::text
     LIMIT 1;

    IF v_debito_json IS NOT NULL THEN
      IF v_debito_json ? 'itens' AND jsonb_typeof(v_debito_json->'itens') = 'array' THEN
        SELECT COALESCE((item->>'valor_taxa')::numeric, 0) INTO v_taxa_valor
          FROM jsonb_array_elements(v_debito_json->'itens') item
         WHERE (item->>'agendamento_id')::text = NEW.id::text
           AND item->>'status' = 'pendente'
         LIMIT 1;
      END IF;

      IF v_taxa_valor <= 0 AND (v_debito_json->>'agendamento_id')::text = NEW.id::text AND v_debito_json->>'status' = 'pendente' THEN
        v_taxa_valor := COALESCE((v_debito_json->>'valor_taxa')::numeric, 0);
      END IF;
    END IF;

    -- 2) Fallback: se cancelou com menos de 2h de antecedência e a taxa do barbeiro está habilitada
    -- Clientes com plano ativo são isentos: só calcula taxa se NÃO tiver plano ativo
    IF v_taxa_valor <= 0 AND NOT v_has_active_plan THEN
      SELECT valor::jsonb INTO v_regra_json
        FROM public.informacoes_empresa
       WHERE categoria = 'configuracoes_gerais'
         AND chave = 'taxa_cancelamento_' || NEW.barbeiro_id::text
       LIMIT 1;

      IF v_regra_json IS NOT NULL AND (v_regra_json->>'habilitado')::boolean = true THEN
        v_appointment_ts := (NEW.data::text || ' ' || NEW.hora::text)::timestamp;
        -- Menos de 2 horas de antecedência ou após o horário
        IF v_appointment_ts <= now() + interval '2 hours' THEN
          IF v_regra_json->>'tipo' = 'fixo' THEN
            v_taxa_valor := COALESCE((v_regra_json->>'valor')::numeric, 15);
          ELSE
            v_taxa_valor := round(COALESCE(NEW.preco, 0) * (COALESCE((v_regra_json->>'valor')::numeric, 20) / 100.0), 2);
          END IF;
        END IF;
      END IF;
    END IF;

    IF v_taxa_valor > 0 THEN
      -- Cliente cancelou — com taxa:
      -- Título: “Cancelamento com taxa”
      -- Corpo: “[Nome do cliente] • Taxa de R$X,XX pendente”
      v_title := 'Cancelamento com taxa';
      v_body  := v_cliente_nome || ' • Taxa de R$ ' || replace(to_char(v_taxa_valor, 'FM999G990D00'), '.', ',') || ' pendente';
    ELSE
      -- Cliente cancelou — sem taxa (cancelou com mais de 2h, ou é cliente plano):
      -- Título: “Agendamento cancelado”
      -- Corpo: “[Nome do cliente] • [serviço] • [hora]”
      v_title := 'Agendamento cancelado';
      v_body  := v_cliente_nome || ' • ' || v_servico_nome || ' • ' || v_hora_str;
    END IF;

  ELSIF v_event = 'remarcado' THEN
    v_title := 'Agendamento remarcado';
    v_body  := v_cliente_nome || ' • ' || v_servico_nome || ' • ' || v_hora_str;

  ELSIF v_event = 'no_show' THEN
    v_title := 'Cliente não compareceu';
    v_body  := v_cliente_nome || ' • ' || v_servico_nome || ' • ' || v_hora_str;

  ELSIF v_event = 'confirmado' THEN
    v_title := 'Agendamento confirmado';
    v_body  := v_cliente_nome || ' • ' || v_servico_nome || ' • ' || v_hora_str;

  ELSE
    RETURN NEW;
  END IF;

  -- Busca o segredo de disparo do Vault
  SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets WHERE name = 'push_trigger_secret' LIMIT 1;

  -- Dispara requisição HTTP assíncrona para a Edge Function send-push-notification
  PERFORM net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-trigger-secret', COALESCE(v_secret, '')
    ),
    body := jsonb_build_object(
      'barber_id', v_target_barber,
      'title', v_title,
      'body',  v_body,
      'data', jsonb_build_object(
        'event', v_event,
        'appointment_id', NEW.id::text,
        'url', '/barbeiro'
      )
    ),
    timeout_milliseconds := 5000
  );

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'notify_barber_appointment falhou: %', SQLERRM;
  RETURN NEW;
END;
$$;
