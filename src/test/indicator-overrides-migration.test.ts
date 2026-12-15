// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const indicator = "00000000-0000-4000-8000-000000000001";
const actor = "00000000-0000-4000-8000-000000000002";
const otherActor = "00000000-0000-4000-8000-000000000003";
const month = "2026-11-01";
describe("Monthly manual value migration", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec("CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE anon; CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$; GRANT USAGE ON SCHEMA auth TO authenticated;");
    await db.exec(await readFile("supabase/migrations/20261118000000_initial_schema.sql", "utf8"));
    await db.query("INSERT INTO public.indicators(id,name,sheet_row) VALUES ($1,'Resultado',1)", [indicator]);
    await db.exec("INSERT INTO public.periods(month,sheet_col) VALUES ('2026-11-01','N'),('2026-12-01','O');");
    await db.exec(await readFile("supabase/migrations/20261214000000_indicator_domain_rules.sql", "utf8"));
    await db.query("INSERT INTO public.indicator_rules VALUES ($1,'monthly','','{\"type\":\"constant\",\"value\":10}')", [indicator]);
    await db.exec(await readFile("supabase/migrations/20261215000000_indicator_value_overrides.sql", "utf8"));
  }, 60_000);
  beforeEach(async () => {
    await db.exec("RESET ROLE; DELETE FROM public.indicator_value_overrides;");
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [actor]);
  });
  afterAll(async () => { await db.close(); });
  const insert = () => db.query<{ created_at: string; updated_at: string; created_by: string; updated_by: string }>(
    "INSERT INTO public.indicator_value_overrides(indicator_id,month,num_value,created_by,updated_by) VALUES ($1,$2,25,$3,$3) RETURNING created_at::text,updated_at::text,created_by,updated_by", [indicator, month, otherActor],
  );
  it("records the authenticated actor, keeps the rule and restores the original result by deleting only the adjustment", async () => {
    await db.exec("SET ROLE authenticated;");
    const saved = (await insert()).rows[0]!;
    expect(saved.created_by).toBe(actor);
    expect(saved.updated_by).toBe(actor);
    expect((await db.query("SELECT expression FROM public.indicator_rules WHERE indicator_id=$1", [indicator])).rows).toEqual([{ expression: { type: "constant", value: 10 } }]);
    expect((await db.query("SELECT * FROM public.indicator_measurements WHERE indicator_id=$1", [indicator])).rows).toEqual([]);
    await db.query("DELETE FROM public.indicator_value_overrides WHERE indicator_id=$1 AND month=$2 AND updated_at=$3", [indicator, month, saved.updated_at]);
    expect((await db.query("SELECT * FROM public.indicator_value_overrides")).rows).toEqual([]);
    expect((await db.query("SELECT expression FROM public.indicator_rules WHERE indicator_id=$1", [indicator])).rows).toEqual([{ expression: { type: "constant", value: 10 } }]);
  });
  it("stamps updates and rejects stale updates and deletions", async () => {
    const original = (await insert()).rows[0]!;
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [otherActor]);
    const updated = (await db.query<{ created_at: string; updated_at: string; created_by: string; updated_by: string }>("UPDATE public.indicator_value_overrides SET num_value=50,created_by=$1,updated_at='2000-01-01' WHERE indicator_id=$2 AND month=$3 RETURNING created_at::text,updated_at::text,created_by,updated_by", [otherActor, indicator, month])).rows[0]!;
    expect(updated.created_by).toBe(actor);
    expect(updated.created_at).toBe(original.created_at);
    expect(updated.updated_by).toBe(otherActor);
    expect(updated.updated_at).not.toBe(original.updated_at);
    expect((await db.query("UPDATE public.indicator_value_overrides SET num_value=99 WHERE indicator_id=$1 AND month=$2 AND updated_at=$3 RETURNING num_value", [indicator, month, original.updated_at])).rows).toEqual([]);
    expect((await db.query("DELETE FROM public.indicator_value_overrides WHERE indicator_id=$1 AND month=$2 AND updated_at=$3 RETURNING num_value", [indicator, month, original.updated_at])).rows).toEqual([]);
    expect((await db.query("SELECT num_value FROM public.indicator_value_overrides")).rows).toEqual([{ num_value: 50 }]);
  });
  it("rejects missing values, infinities, unknown periods, changed keys and duplicate adjustments", async () => {
    for (const [value, text] of [[null, null], [1, "texto"], [Infinity, null], [null, "=1/0"], [null, "#DIV/0!"], [null, " "]] as const)
      await expect(db.query("INSERT INTO public.indicator_value_overrides(indicator_id,month,num_value,text_value) VALUES ($1,$2,$3,$4)", [indicator, month, value, text])).rejects.toThrow(/check constraint/);
    await expect(db.query("INSERT INTO public.indicator_value_overrides(indicator_id,month,num_value) VALUES ($1,'2030-01-01',1)", [indicator])).rejects.toThrow(/foreign key/);
    await insert();
    await expect(insert()).rejects.toThrow(/duplicate key/);
    await expect(db.query("UPDATE public.indicator_value_overrides SET month='2026-12-01' WHERE indicator_id=$1", [indicator])).rejects.toThrow(/não podem ser alterados/);
  });
  it("denies anonymous reads and unauthenticated writes", async () => {
    await db.exec("SET ROLE anon;");
    await expect(db.query("SELECT * FROM public.indicator_value_overrides")).rejects.toThrow(/permission denied/);
    await db.exec("RESET ROLE;");
    await db.query("SELECT set_config('request.jwt.claim.sub','',false)");
    await expect(insert()).rejects.toThrow(/Entre no sistema/);
  });
});
