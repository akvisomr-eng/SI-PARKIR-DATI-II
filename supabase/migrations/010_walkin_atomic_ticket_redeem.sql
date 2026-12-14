-- 010_walkin_atomic_ticket_redeem.sql
-- Additive, narrowly scoped fix: redeem each paid WALK-IN ticket once, atomically.
-- Safe to apply before the broader RLS migration 005; does not alter table policies.

CREATE OR REPLACE FUNCTION public.siparkir_redeem_walkin(p_invoice_no text, p_redeemed_by text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_ticket public.siparkir_token_pos%ROWTYPE;
  v_count integer;
BEGIN
  IF public.siparkir_role() NOT IN ('jukir','admin','superadmin') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN');
  END IF;
  IF public.siparkir_role() = 'jukir'
     AND coalesce(nullif(trim(p_redeemed_by), ''), '')
         <> coalesce(auth.jwt() -> 'app_metadata' ->> 'attendant_id', '') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN_ATTENDANT');
  END IF;
  IF nullif(trim(p_invoice_no), '') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BAD_INVOICE');
  END IF;

  SELECT count(*) INTO v_count
    FROM public.siparkir_token_pos
   WHERE invoice_no = trim(p_invoice_no)
     AND user_id = 'WALK-IN';
  IF v_count = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  ELSIF v_count > 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'DUPLICATE_INVOICE');
  END IF;

  -- Conditional UPDATE is the atomic claim: concurrent callers can only have one winner.
  UPDATE public.siparkir_token_pos
     SET redeemed_at = now(),
         redeemed_by = coalesce(nullif(trim(p_redeemed_by), ''), 'UNKNOWN')
   WHERE invoice_no = trim(p_invoice_no)
     AND user_id = 'WALK-IN'
     AND redeemed_at IS NULL
   RETURNING * INTO v_ticket;

  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'invoice_no', v_ticket.invoice_no,
      'token_qty', v_ticket.token_qty, 'total_rp', v_ticket.total_rp,
      'redeemed_at', v_ticket.redeemed_at, 'redeemed_by', v_ticket.redeemed_by);
  END IF;

  SELECT * INTO v_ticket FROM public.siparkir_token_pos
   WHERE invoice_no = trim(p_invoice_no)
     AND user_id = 'WALK-IN'
   LIMIT 1;
  RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_REDEEMED',
    'redeemed_at', v_ticket.redeemed_at, 'redeemed_by', v_ticket.redeemed_by);
END $$;

REVOKE ALL ON FUNCTION public.siparkir_redeem_walkin(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.siparkir_redeem_walkin(text, text) TO authenticated;
