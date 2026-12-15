BEGIN;

-- Called only before a NEW account is created. Existing account linking and sign-in
-- stay under Supabase Auth's verified-email identity rules.
CREATE FUNCTION public.hook_sprintart_existing_users(event jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path = '' AS $$
DECLARE provider text := event->'user'->'app_metadata'->>'provider';
BEGIN
  IF provider IS NULL OR provider = '' THEN
    RETURN jsonb_build_object('error', jsonb_build_object('http_code', 400,
      'message', 'A solicitação de cadastro não informou o provedor de identidade.'));
  END IF;
  IF provider = 'custom:sprintart' THEN
    RETURN jsonb_build_object('error', jsonb_build_object('http_code', 403,
      'message', 'Sua conta ainda não tem acesso ao painel de indicadores. Solicite o cadastro ao administrador usando o mesmo e-mail do Sprint Art.'));
  END IF;
  RETURN '{}'::jsonb;
END $$;

REVOKE ALL ON FUNCTION public.hook_sprintart_existing_users(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hook_sprintart_existing_users(jsonb) TO supabase_auth_admin;
COMMENT ON FUNCTION public.hook_sprintart_existing_users(jsonb) IS 'Impede criação automática de contas pelo Sprint Art. Não modifica os outros meios de cadastro.';
COMMIT;
