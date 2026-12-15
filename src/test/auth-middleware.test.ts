// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const api = vi.hoisted(() => ({ getUser: vi.fn(), getClaims: vi.fn(), getRequest: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ createMiddleware: () => ({ server: (handler: unknown) => handler }) }));
vi.mock("@tanstack/react-start/server", () => ({ getRequest: api.getRequest }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { getUser: api.getUser, getClaims: api.getClaims } }) }));
const run = requireSupabaseAuth as unknown as (input: { next: ReturnType<typeof vi.fn> }) => Promise<unknown>;
const user = { id: "verified-user", identities: [{ provider: "custom:sprintart", identity_data: { sub: "verified-sprint-user" } }] };

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://indicators.example.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "public-test-key");
  api.getRequest.mockReturnValue(new Request("https://dashboard.example.test", { headers: { authorization: "Bearer header.payload.signature" } }));
  api.getUser.mockResolvedValue({ data: { user }, error: null });
});
afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });

describe("Verified identity shared with server functions", () => {
  it("validates once with Auth and passes the confirmed identity to the handler", async () => {
    const next = vi.fn().mockResolvedValue("ok");
    expect(await run({ next })).toBe("ok");
    expect(api.getUser).toHaveBeenCalledExactlyOnceWith("header.payload.signature");
    expect(api.getClaims).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith({ context: expect.objectContaining({ user, userId: user.id }) });
  });
  it("does not run the handler when Auth rejects the session and preserves the cause", async () => {
    const cause = { message: "Token expired", code: "bad_jwt" };
    api.getUser.mockResolvedValue({ data: { user: null }, error: cause });
    const next = vi.fn();
    await expect(run({ next })).rejects.toMatchObject({ cause });
    expect(next).not.toHaveBeenCalled();
  });
  it.each([null, "Basic bad", "Bearer not-a-jwt"])("rejects malformed authentication before accessing data: %s", async (authorization) => {
    api.getRequest.mockReturnValue(new Request("https://dashboard.example.test", { headers: authorization ? { authorization } : {} }));
    const next = vi.fn();
    await expect(run({ next })).rejects.toThrow("Unauthorized");
    expect(api.getUser).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });
});
