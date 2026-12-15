// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const inputId = "00000000-0000-4000-8000-000000000001";
const calculatedId = "00000000-0000-4000-8000-000000000002";
const month = "2026-11-01";

describe("Monthly indicator information migration", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec("CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE anon;");
    await db.exec(await readFile("supabase/migrations/20261118000000_initial_schema.sql", "utf8"));
    await db.query(
      "INSERT INTO public.indicators(id,name,sheet_row) VALUES ($1,'Receita',1),($2,'Receita calculada',2)",
      [inputId, calculatedId],
    );
    await db.exec(
      "INSERT INTO public.periods(month,sheet_col) VALUES ('2026-11-01','N'),('2026-12-01','O');",
    );
    await db.query(
      "INSERT INTO public.cells(indicator_id,month,num_value,formula) VALUES ($1,$3,10,NULL),($2,$3,NULL,'=N1*2')",
      [inputId, calculatedId, month],
    );
    await db.exec(
      await readFile("supabase/migrations/20261214000000_indicator_domain_rules.sql", "utf8"),
    );
    await db.exec(await readFile("supabase/migrations/20261214010000_indicator_notes.sql", "utf8"));
  }, 60_000);
  beforeEach(async () => {
    await db.exec("DELETE FROM public.indicator_notes;");
  });
  afterAll(async () => {
    await db.close();
  });

  it("allows authenticated users to annotate a calculated result without changing its inputs", async () => {
    await db.exec("SET ROLE authenticated;");
    try {
      await db.query(
        "INSERT INTO public.indicator_notes(indicator_id,month,content) VALUES ($1,$2,'Justificativa do mês')",
        [calculatedId, month],
      );
      expect(
        (
          await db.query(
            "SELECT content FROM public.indicator_notes WHERE indicator_id=$1 AND month=$2",
            [calculatedId, month],
          )
        ).rows,
      ).toEqual([{ content: "Justificativa do mês" }]);
      expect(
        (
          await db.query(
            "SELECT num_value FROM public.indicator_measurements WHERE indicator_id=$1 AND month=$2",
            [inputId, month],
          )
        ).rows,
      ).toEqual([{ num_value: 10 }]);
      expect(
        (
          await db.query(
            "SELECT count(*)::int AS count FROM public.indicator_measurements WHERE indicator_id=$1",
            [calculatedId],
          )
        ).rows,
      ).toEqual([{ count: 0 }]);
    } finally {
      await db.exec("RESET ROLE;");
    }
  });
  it("keeps months separate and rejects duplicate, empty and unregistered-month notes", async () => {
    await db.query(
      "INSERT INTO public.indicator_notes(indicator_id,month,content) VALUES ($1,$2,'Novembro'),($1,'2026-12-01','Dezembro')",
      [inputId, month],
    );
    await expect(
      db.query(
        "INSERT INTO public.indicator_notes(indicator_id,month,content) VALUES ($1,$2,'Duplicada')",
        [inputId, month],
      ),
    ).rejects.toThrow(/duplicate key/);
    await expect(
      db.query(
        "INSERT INTO public.indicator_notes(indicator_id,month,content) VALUES ($1,$2,E' \n\t')",
        [calculatedId, month],
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.query(
        "INSERT INTO public.indicator_notes(indicator_id,month,content) VALUES ($1,'2027-01-01','Sem período')",
        [inputId],
      ),
    ).rejects.toThrow(/foreign key constraint/);
    expect(
      (await db.query("SELECT month::text,content FROM public.indicator_notes ORDER BY month"))
        .rows,
    ).toEqual([
      { month, content: "Novembro" },
      { month: "2026-12-01", content: "Dezembro" },
    ]);
  });
  it("versions updates on the database and lets stale writes be rejected without overwriting", async () => {
    const original = (
      await db.query<{ created_at: string; updated_at: string }>(
        "INSERT INTO public.indicator_notes(indicator_id,month,content) VALUES ($1,$2,'Original') RETURNING created_at::text,updated_at::text",
        [inputId, month],
      )
    ).rows[0]!;
    const updated = (
      await db.query<{ created_at: string; updated_at: string }>(
        "UPDATE public.indicator_notes SET content='Atualizada',created_at='2000-01-01',updated_at='2000-01-01' WHERE indicator_id=$1 AND month=$2 AND updated_at=$3::timestamptz RETURNING created_at::text,updated_at::text",
        [inputId, month, original.updated_at],
      )
    ).rows[0]!;
    expect(updated.created_at).toBe(original.created_at);
    expect(updated.updated_at).not.toBe(original.updated_at);
    expect(
      (
        await db.query(
          "UPDATE public.indicator_notes SET content='Obsoleta' WHERE indicator_id=$1 AND month=$2 AND updated_at=$3::timestamptz RETURNING content",
          [inputId, month, original.updated_at],
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await db.query("SELECT content FROM public.indicator_notes WHERE indicator_id=$1", [
          inputId,
        ])
      ).rows,
    ).toEqual([{ content: "Atualizada" }]);
  });
  it("denies anonymous access to saved information", async () => {
    await db.query(
      "INSERT INTO public.indicator_notes(indicator_id,month,content) VALUES ($1,$2,'Restrita')",
      [inputId, month],
    );
    await db.exec("SET ROLE anon;");
    try {
      await expect(db.query("SELECT * FROM public.indicator_notes")).rejects.toThrow(
        /permission denied/,
      );
      await expect(
        db.query(
          "INSERT INTO public.indicator_notes(indicator_id,month,content) VALUES ($1,$2,'Não autorizada')",
          [calculatedId, month],
        ),
      ).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec("RESET ROLE;");
    }
  });
  it("removes only information belonging to a deleted period", async () => {
    await db.query(
      "INSERT INTO public.indicator_notes(indicator_id,month,content) VALUES ($1,$2,'Novembro'),($1,'2026-12-01','Dezembro')",
      [inputId, month],
    );
    await db.exec("BEGIN;");
    try {
      await db.query("DELETE FROM public.periods WHERE month=$1", [month]);
      expect((await db.query("SELECT content FROM public.indicator_notes")).rows).toEqual([
        { content: "Dezembro" },
      ]);
    } finally {
      await db.exec("ROLLBACK;");
    }
  });
});
