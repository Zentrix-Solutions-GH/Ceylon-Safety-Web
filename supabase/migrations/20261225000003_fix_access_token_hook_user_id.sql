-- L-022: the custom access token hook read the user from event->>'userId', but
-- Supabase Auth sends 'user_id'. The lookup found nothing, so no token ever
-- carried user_role or account_status. Only that key changes here; the rest is
-- the body from 20261103000001. CREATE OR REPLACE keeps the existing grants.

CREATE OR REPLACE FUNCTION private.custom_access_token_hook(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id  uuid;
  v_role     text;
  v_status   text;
  v_claims   jsonb;
BEGIN
  v_user_id := (event->>'user_id')::uuid;

  SELECT role INTO v_role
    FROM public.user_roles
   WHERE user_id = v_user_id
   LIMIT 1;

  SELECT status INTO v_status
    FROM public.profiles
   WHERE id = v_user_id;

  v_claims := event->'claims';

  IF v_role IS NOT NULL THEN
    v_claims := jsonb_set(v_claims, '{user_role}', to_jsonb(v_role));
  END IF;

  IF v_status IS NOT NULL THEN
    v_claims := jsonb_set(v_claims, '{account_status}', to_jsonb(v_status));
  END IF;

  RETURN jsonb_set(event, '{claims}', v_claims);
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'custom_access_token_hook error for user %: %', v_user_id, SQLERRM;
    RETURN event;
END;
$$;
