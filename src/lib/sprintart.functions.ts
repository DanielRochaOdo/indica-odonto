import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { indicatorProjectTargetSchema } from "./sprintart-contract";

export const loadIndicatorProjectPresence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { indicatorProjectPresence } = await import("./sprintart.server");
    return indicatorProjectPresence(context.user);
  });

export const loadIndicatorProjectContext = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(indicatorProjectTargetSchema)
  .handler(async ({ data, context }) => {
    const { indicatorProjectContext } = await import("./sprintart.server");
    return indicatorProjectContext(context.supabase, context.user, data);
  });
