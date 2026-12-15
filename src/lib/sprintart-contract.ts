import { z } from "zod";

export const indicatorProjectTargetSchema = z.object({
  indicatorId: z.string().uuid(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/),
});
export type IndicatorProjectTarget = z.infer<typeof indicatorProjectTargetSchema>;

export interface IndicatorProjectOrigin extends IndicatorProjectTarget {
  indicatorName: string;
  unit: string;
  numericValue: number | null;
  textValue: string | null;
  displayValue: string;
  periodLabel: string;
  status: "available" | "missing" | "pending" | "error";
  diagnosis: string | null;
  recordedAt: string;
}

export interface LinkedProject {
  id: string;
  titulo: string;
  status: string;
  created_at: string;
}

export interface IndicatorProjectContext {
  token: string;
  origin: IndicatorProjectOrigin;
  sprintartUrl: string;
  projects: LinkedProject[];
}

export const SPRINTART_PROVIDER = "custom:sprintart" as const;
export const PROJECT_CONTEXT_ISSUER = "odontoart-indicadores";
export const PROJECT_CONTEXT_AUDIENCE = "sprintart-projects";
export const PROJECT_PRESENCE_AUDIENCE = "sprintart-project-presence";
export type IndicatorProjectPresence =
  | { status: "ready"; targets: IndicatorProjectTarget[] }
  | { status: "requires_login" };

export function projectUrl(sprintartUrl: string, id: string): string {
  const url = new URL("/projetos", sprintartUrl);
  url.searchParams.set("project", z.string().uuid().parse(id));
  return url.href;
}

/** Messages are accepted only from the iframe opened for this interaction. */
export function isProjectFrameMessage(
  event: MessageEvent,
  frame: Window | null,
  expectedOrigin: string,
  channel: string,
): boolean {
  return frame !== null && event.source === frame && event.origin === expectedOrigin &&
    event.data !== null && typeof event.data === "object" &&
    event.data.version === 1 && event.data.channel === channel &&
    typeof event.data.type === "string";
}
