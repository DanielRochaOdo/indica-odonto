import { supabase } from "@/integrations/supabase/client";
import { SPRINTART_PROVIDER } from "./sprintart-contract";

export async function signInWithSprintart() {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: SPRINTART_PROVIDER,
    options: { redirectTo: new URL("/auth-callback", window.location.origin).href, scopes: "openid email profile" },
  });
  if (error) throw new Error("Não foi possível iniciar o login com Sprint Art: " + error.message, { cause: error });
}
