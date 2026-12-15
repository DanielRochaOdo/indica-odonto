import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { indicatorProjectTargetSchema } from "./sprintart-contract";

export const loadIndicatorProjectPresence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: authentication, error } = await context.supabase.auth.getUser();
    if (error || !authentication.user) throw new Error("Sua sessão expirou. Entre novamente para consultar os projetos.", { cause: error });
    const { indicatorProjectPresence } = await import("./sprintart.server");
    return indicatorProjectPresence(authentication.user);
  });

export const loadIndicatorProjectContext = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(indicatorProjectTargetSchema)
  .handler(async ({ data, context }) => {
    const { data: authentication, error } = await context.supabase.auth.getUser();
    if (error || !authentication.user) throw new Error("Sua sessão expirou. Entre novamente para acessar os projetos.", { cause: error });
    const { indicatorProjectContext } = await import("./sprintart.server");
    return indicatorProjectContext(context.supabase, authentication.user, data);
  });
