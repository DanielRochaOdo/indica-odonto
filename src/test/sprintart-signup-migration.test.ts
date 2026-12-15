// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, expect, it } from "vitest";

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE supabase_auth_admin; GRANT USAGE ON SCHEMA public TO supabase_auth_admin;");
  await db.exec(await readFile("supabase/migrations/20261214030000_sprintart_existing_users.sql", "utf8"));
}, 60_000);
afterAll(async () => { await db.close(); });
it("blocks only new Sprint Art accounts and leaves existing registration methods intact", async () => {
  await db.exec("SET ROLE supabase_auth_admin;");
  for (const provider of ["custom:sprintart", "email", "google", null]) {
    const result = await db.query<{ result: { error?: { http_code: number } } }>(
      "SELECT public.hook_sprintart_existing_users($1) AS result", [JSON.stringify({ user: { app_metadata: { provider } } })],
    );
    expect(result.rows[0]!.result).toEqual(provider === "custom:sprintart" ? expect.objectContaining({ error: expect.objectContaining({ http_code: 403 }) }) : provider === null ? expect.objectContaining({ error: expect.objectContaining({ http_code: 400 }) }) : {});
  }
  await db.exec("RESET ROLE;");
});
it("allows only Supabase Auth to execute the hook", async () => {
  for (const role of ["anon", "authenticated"]) {
    await db.exec("SET ROLE " + role);
    await expect(db.query("SELECT public.hook_sprintart_existing_users('{}')")).rejects.toThrow("permission denied");
    await db.exec("RESET ROLE;");
  }
});
