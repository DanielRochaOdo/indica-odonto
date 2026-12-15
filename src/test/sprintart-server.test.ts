// @vitest-environment node
import { jwtVerify } from "jose";
import type { User } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { indicatorProjectContext, indicatorProjectPresence, sprintartUserId } from "@/lib/sprintart.server";
import { isProjectFrameMessage, projectUrl } from "@/lib/sprintart-contract";
import { indicator, measurement, rule, ratio, manualValue } from "./indicator-fixtures";
import type { supabase } from "@/integrations/supabase/client";

const loadData = vi.hoisted(() => vi.fn());
vi.mock("@/lib/data", () => ({ loadIndicatorData: loadData }));
const actor = "00000000-0000-4000-8000-000000000001";
const sourceUser = "00000000-0000-4000-8000-000000000002";
const target = { indicatorId: "00000000-0000-4000-8000-000000000003", month: "2025-12-01" };
const user: User = { id: sourceUser, app_metadata: {}, user_metadata: {}, aud: "authenticated", created_at: "2026-12-14T12:00:00Z", identities: [{ id: actor, user_id: sourceUser, identity_id: actor, provider: "custom:sprintart", identity_data: { sub: actor } }] };
const client = {} as typeof supabase;
const secret = "test-sprintart-secret-with-more-than-32-bytes";
beforeEach(() => {
  vi.stubEnv("SPRINTART_INTEGRATION_SECRET", secret);
  vi.stubEnv("SPRINTART_URL", "https://sprintart.example.test");
  vi.stubEnv("SPRINTART_SUPABASE_URL", "https://sprintart.supabase.co");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ projects: [] }))));
  loadData.mockResolvedValue({ overrides: [], indicators: [indicator(target.indicatorId, { name: "Receita", unit: "moeda" })], periods: [{ month: target.month }], measurements: [measurement(target.indicatorId, 4643.04, target.month)], rules: [] });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
describe("Indicator project authorization", () => {
  it("loads saved project markers with a short read-only authorization and no indicator calculation", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ targets: [target] })));
    expect(await indicatorProjectPresence(user)).toEqual({ status: "ready", targets: [target] });
    const request = JSON.parse(vi.mocked(fetch).mock.calls[0]![1]!.body as string);
    expect(request.action).toBe("presence");
    const { payload } = await jwtVerify(request.contextToken, new TextEncoder().encode(secret), { issuer: "odontoart-indicadores", audience: "sprintart-project-presence" });
    expect(payload).toMatchObject({ sub: actor, sourceUserId: sourceUser, permissions: ["projects:presence"] });
    expect(payload.exp! - payload.iat!).toBe(300);
    expect(payload).not.toHaveProperty("origin");
    expect(loadData).not.toHaveBeenCalled();
  });
  it("distinguishes a missing Sprint Art login and failed presence query from an empty project list", async () => {
    expect(await indicatorProjectPresence({ ...user, identities: [] })).toEqual({ status: "requires_login" });
    expect(fetch).not.toHaveBeenCalled();
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: "Banco indisponível", requestId: "req-1" }), { status: 503 }));
    await expect(indicatorProjectPresence(user)).rejects.toThrow("Banco indisponível (referência req-1)");
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ targets: null })));
    await expect(indicatorProjectPresence(user)).rejects.toThrow();
  });
  it("signs the real user and freshly calculated source, without trusting client values", async () => {
    const result = await indicatorProjectContext(client, user, target);
    expect(loadData).toHaveBeenCalledWith(client);
    expect(result.origin).toMatchObject({ ...target, numericValue: 4643.04, indicatorName: "Receita", periodLabel: "dez/25", status: "available" });
    const { payload } = await jwtVerify(result.token, new TextEncoder().encode(secret), { issuer: "odontoart-indicadores", audience: "sprintart-projects" });
    expect(payload).toMatchObject({ sub: actor, sourceUserId: sourceUser, origin: result.origin, permissions: ["projects:create", "projects:list"] });
    expect(payload.exp! - payload.iat!).toBe(1800);
  });
  it("preserves pending data and never converts missing sources into zero", async () => {
    loadData.mockResolvedValue({ overrides: [], indicators: [indicator("a", { name: "Cancelamentos" }), indicator("b", { name: "Base ativa" }), indicator(target.indicatorId)], periods: [{ month: target.month }], measurements: [measurement("a", 5, target.month)], rules: [rule(target.indicatorId, ratio())] });
    const result = await indicatorProjectContext(client, user, target);
    expect(result.origin).toMatchObject({ status: "pending", numericValue: null, textValue: null, displayValue: "Aguardando dados" });
    expect(result.origin.diagnosis).toContain("Base ativa");
    expect(result.origin.diagnosis).not.toMatch(/=[A-Z]+\d+/);
  });
  it("sends the current explicit monthly value to Sprint Art while keeping the automatic rule", async () => {
    loadData.mockResolvedValue({ overrides: [manualValue(target.indicatorId, 5000, target.month)], indicators: [indicator(target.indicatorId, { name: "Receita", unit: "moeda" })], periods: [{ month: target.month }], measurements: [], rules: [rule(target.indicatorId, { type: "unresolved", reason: "missing_origin" })] });
    const result = await indicatorProjectContext(client, user, target);
    expect(result.origin).toMatchObject({ numericValue: 5000, status: "available", displayValue: expect.stringContaining("5.000,00") });
    const { payload } = await jwtVerify(result.token, new TextEncoder().encode(secret), { issuer: "odontoart-indicadores", audience: "sprintart-projects" });
    expect(payload['origin']).toEqual(result.origin);
  });
  it("requires a verified Sprint Art identity rather than an email match", async () => {
    expect(sprintartUserId(user)).toBe(actor);
    for (const identities of [[], [{ provider: "email", identity_data: { sub: actor } }], [{ provider: "custom:sprintart", identity_data: { sub: "invalid" } }], [...user.identities!, ...user.identities!]]) {
      await expect(indicatorProjectContext(client, { ...user, identities } as User, target)).rejects.toThrow();
    }
    expect(loadData).not.toHaveBeenCalled();
  });
  it("fails with diagnostic context if the source or Sprint Art is unavailable", async () => {
    loadData.mockRejectedValueOnce(new Error("Falha ao carregar medições: origem indisponível."));
    await expect(indicatorProjectContext(client, user, target)).rejects.toThrow("origem indisponível");
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: "Sem permissão para consultar projetos." }), { status: 403 }));
    await expect(indicatorProjectContext(client, user, target)).rejects.toThrow("Sem permissão");
  });
});
describe("Project navigation and iframe isolation", () => {
  it("accepts only the active window, origin and channel", () => {
    const frame = {} as Window;
    const event = { source: frame, origin: "https://sprintart.example.test", data: { version: 1, channel: "channel", type: "created" } } as MessageEvent;
    expect(isProjectFrameMessage(event, frame, event.origin, "channel")).toBe(true);
    expect(isProjectFrameMessage({ ...event, source: {} as Window }, frame, event.origin, "channel")).toBe(false);
    expect(isProjectFrameMessage({ ...event, origin: "https://other.example.test" }, frame, event.origin, "channel")).toBe(false);
    expect(isProjectFrameMessage(event, frame, event.origin, "other-channel")).toBe(false);
    expect(isProjectFrameMessage(event, null, event.origin, "channel")).toBe(false);
  });
  it("opens the selected project without putting credentials in the URL", () => {
    expect(projectUrl("https://sprintart.example.test", actor)).toBe(`https://sprintart.example.test/projetos?project=${actor}`);
    expect(() => projectUrl("https://sprintart.example.test", "invalid")).toThrow();
  });
});
