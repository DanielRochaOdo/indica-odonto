import { SignJWT } from "jose";
import type { User } from "@supabase/supabase-js";
import { z } from "zod";
import { loadIndicatorData } from "./data";
import { compute } from "./compute";
import { formatValue, monthLabel } from "./format";
import { describeCalculationError } from "./calculation-errors";
import type { supabase } from "@/integrations/supabase/client";
import {
  PROJECT_CONTEXT_AUDIENCE, PROJECT_CONTEXT_ISSUER, PROJECT_PRESENCE_AUDIENCE, SPRINTART_PROVIDER,
  indicatorProjectTargetSchema, type IndicatorProjectPresence,
  type IndicatorProjectContext, type IndicatorProjectOrigin, type IndicatorProjectTarget,
} from "./sprintart-contract";

export function sprintartUserId(user: User): string {
  const identities = user.identities?.filter((identity) => identity.provider === SPRINTART_PROVIDER);
  if (!identities || identities.length !== 1)
    throw new Error("Entre com sua conta do Sprint Art para criar ou consultar projetos vinculados.");
  const id = identities[0]!.identity_data?.['sub'];
  if (!z.string().uuid().safeParse(id).success)
    throw new Error("O login do Sprint Art não retornou um identificador de usuário válido. Revise a configuração de identidade.");
  return id as string;
}

function configuration() {
  const secret = process.env['SPRINTART_INTEGRATION_SECRET'];
  const sprintartUrl = process.env['SPRINTART_URL'];
  const apiUrl = process.env['SPRINTART_SUPABASE_URL'];
  if (!secret || new TextEncoder().encode(secret).length < 32)
    throw new Error("Configure SPRINTART_INTEGRATION_SECRET com pelo menos 32 bytes no servidor.");
  for (const [name, value] of Object.entries({ SPRINTART_URL: sprintartUrl, SPRINTART_SUPABASE_URL: apiUrl })) {
    if (!value) throw new Error(`Configure ${name} no servidor para integrar o Sprint Art.`);
    const url = new URL(value);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))
      throw new Error(`${name} deve usar HTTPS ou um endereço local de desenvolvimento.`);
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/")
      throw new Error(`${name} deve conter somente a origem do sistema.`);
  }
  return { secret: new TextEncoder().encode(secret), sprintartUrl: sprintartUrl!, apiUrl: apiUrl! };
}

async function requestProjects(apiUrl: string, token: string, action: "list" | "presence") {
  const response = await fetch(new URL("/functions/v1/projects-integration", apiUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action, contextToken: token }),
    signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(`Falha ao consultar projetos no Sprint Art: ${result.error ?? response.statusText}${result.requestId ? ` (referência ${result.requestId})` : ""}`);
  return result;
}

export async function indicatorProjectPresence(user: User): Promise<IndicatorProjectPresence> {
  if (!user.identities?.some((identity) => identity.provider === SPRINTART_PROVIDER))
    return { status: "requires_login" };
  const actor = sprintartUserId(user);
  const config = configuration();
  const token = await new SignJWT({ sourceUserId: user.id, permissions: ["projects:presence"] })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(PROJECT_CONTEXT_ISSUER).setAudience(PROJECT_PRESENCE_AUDIENCE)
    .setSubject(actor).setIssuedAt().setExpirationTime("5m").setJti(crypto.randomUUID())
    .sign(config.secret);
  const result = await requestProjects(config.apiUrl, token, "presence");
  return { status: "ready", targets: z.array(indicatorProjectTargetSchema).parse(result.targets) };
}

export async function indicatorProjectContext(
  client: typeof supabase,
  user: User,
  target: IndicatorProjectTarget,
): Promise<IndicatorProjectContext> {
  const actor = sprintartUserId(user);
  const config = configuration();
  const data = await loadIndicatorData(client);
  const indicator = data.indicators.find((item) => item.id === target.indicatorId);
  if (!indicator || indicator.kind !== "indicator") throw new Error("O indicador selecionado não está disponível para criar projetos.");
  if (!data.periods.some((period) => period.month === target.month)) throw new Error("O período selecionado não está cadastrado.");
  const value = compute(data).values.get(`${indicator.id}|${target.month}`);
  const issue = value?.issue;
  const status = issue ? issue.severity === "pending" ? "pending" : "error"
    : value?.num != null || value?.text != null ? "available" : "missing";
  const origin: IndicatorProjectOrigin = {
    ...target,
    indicatorName: indicator.name,
    unit: indicator.unit,
    numericValue: issue ? null : value?.num ?? null,
    textValue: issue ? null : value?.text ?? null,
    displayValue: issue ? issue.severity === "pending" ? "Aguardando dados" : "Revisar dados"
      : value?.num != null ? formatValue(value.num, indicator.unit, indicator.decimals)
      : value?.text ?? "Sem valor informado",
    periodLabel: monthLabel(target.month),
    status,
    diagnosis: issue ? describeCalculationError(issue) : null,
    recordedAt: new Date().toISOString(),
  };
  const token = await new SignJWT({ origin, sourceUserId: user.id, permissions: ["projects:create", "projects:list"] })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(PROJECT_CONTEXT_ISSUER).setAudience(PROJECT_CONTEXT_AUDIENCE)
    .setSubject(actor).setIssuedAt().setExpirationTime("30m").setJti(crypto.randomUUID())
    .sign(config.secret);
  const result = await requestProjects(config.apiUrl, token, "list");
  const projects = z.array(z.object({
    id: z.string().uuid(), titulo: z.string(), status: z.string(), created_at: z.string(),
  })).parse(result.projects);
  return { token, origin, sprintartUrl: config.sprintartUrl, projects };
}
