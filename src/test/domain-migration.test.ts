// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compute } from "@/lib/compute";
import { describeCalculationError } from "@/lib/calculation-errors";
import { ruleSchema } from "@/lib/indicator-rules";
import type { IndicatorData, IndicatorRule } from "@/lib/indicators";

const ids = {
  cancellations: "00000000-0000-4000-8000-000000000098",
  active: "00000000-0000-4000-8000-000000000205",
  ratio: "00000000-0000-4000-8000-000000000300",
};
const initial = await readFile("supabase/migrations/20261118000000_initial_schema.sql", "utf8");
const migration = await readFile(
  "supabase/migrations/20261214000000_indicator_domain_rules.sql",
  "utf8",
);

async function initialize(db: PGlite) {
  await db.exec("CREATE ROLE authenticated; CREATE ROLE service_role;");
  await db.exec(initial);
  await db.query(
    "INSERT INTO public.indicators(id,name,sheet_row,total_formula) VALUES ($1,'Cancelamentos Orto',98,'=SUM(N98:O98)'),($2,'Base ativa Orto',205,'=SUM(N205:O205)'),($3,'Cancelamento sobre base ativa Orto',300,'=P98/P205')",
    [ids.cancellations, ids.active, ids.ratio],
  );
  await db.exec(
    "INSERT INTO public.periods(month,sheet_col) VALUES ('2026-11-01','N'),('2026-12-01','O');",
  );
  await db.query(
    "INSERT INTO public.cells(indicator_id,month,num_value) VALUES ($1,'2026-11-01',10),($2,'2026-11-01',20),($1,'2026-12-01',15),($2,'2026-12-01',30)",
    [ids.cancellations, ids.active],
  );
  await db.query(
    "INSERT INTO public.cells(indicator_id,month,num_value,formula) VALUES ($1,'2026-11-01',999,'=N98/N205'),($1,'2026-12-01',999,'=O98/O205')",
    [ids.ratio],
  );
}

async function dataset(db: PGlite): Promise<IndicatorData> {
  return {
    overrides: [],
    indicators: (
      await db.query<IndicatorData["indicators"][number]>(
        "SELECT id,position,kind,name,sector,grp,bold,indent,unit,decimals,companies,rmr,rid,rgr FROM public.indicators",
      )
    ).rows,
    periods: (
      await db.query<IndicatorData["periods"][number]>(
        "SELECT month::text FROM public.periods ORDER BY month",
      )
    ).rows,
    measurements: (
      await db.query<IndicatorData["measurements"][number]>(
        "SELECT indicator_id,month::text,num_value,text_value FROM public.indicator_measurements",
      )
    ).rows,
    rules: (await db.query<IndicatorRule>("SELECT * FROM public.indicator_rules")).rows.map(
      (rule) => ruleSchema.parse(rule),
    ),
  };
}

describe("Coordinate-free domain migration", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await initialize(db);
    await db.exec(migration);
  }, 60_000);
  afterAll(async () => {
    await db.close();
  });

  it("converts relationships to IDs, preserves results and leaves the original snapshot intact", async () => {
    const data = await dataset(db);
    const rule = data.rules.find(
      (item) => item.indicator_id === ids.ratio && item.cadence === "monthly",
    )!;
    expect(rule.period).toBe("");
    expect(rule.expression).toEqual({
      type: "operation",
      operator: "divide",
      left: {
        type: "indicator",
        indicatorId: ids.cancellations,
        period: { kind: "relative", offset: 0 },
      },
      right: {
        type: "indicator",
        indicatorId: ids.active,
        period: { kind: "relative", offset: 0 },
      },
    });
    expect(JSON.stringify(data.rules)).not.toMatch(/N98|O98|N205|O205|SUM|formula|sheet/);
    expect(data.measurements.some((entry) => entry.indicator_id === ids.ratio)).toBe(false);
    const computed = compute(data);
    expect(computed.values.get(ids.ratio + "|2026-11-01")?.num).toBe(0.5);
    expect(computed.totals.get(ids.ratio + "|2026")?.num).toBe(0.5);
    expect(
      (
        await db.query<{ num_value: number }>(
          "SELECT num_value FROM public.cells WHERE indicator_id=$1",
          [ids.ratio],
        )
      ).rows[0]?.num_value,
    ).toBe(999);
  });

  it("calculates a newly registered month without copying a formula or assigning a column", async () => {
    await db.exec("INSERT INTO public.periods(month) VALUES ('2027-01-01');");
    await db.query(
      "INSERT INTO public.indicator_measurements(indicator_id,month,num_value) VALUES ($1,'2027-01-01',6),($2,'2027-01-01',30)",
      [ids.cancellations, ids.active],
    );
    expect(compute(await dataset(db)).values.get(ids.ratio + "|2027-01-01")).toMatchObject({
      num: 0.2,
      calculated: true,
      issue: null,
    });
  });

  it("names the missing business input without exposing a formula or coordinate", async () => {
    const data = await dataset(db);
    data.measurements = data.measurements.filter(
      (entry) => !(entry.indicator_id === ids.active && entry.month === "2026-11-01"),
    );
    const issue = compute(data).values.get(ids.ratio + "|2026-11-01")!.issue!;
    expect(issue).toMatchObject({ code: "missing_data", severity: "pending" });
    const message = describeCalculationError(issue);
    expect(message).toContain("Base ativa Orto (nov/26)");
    expect(message).not.toMatch(/N98|N205|Fórmula|denominador|2026-11-01/);
  });

  it("rejects direct writes to calculated results and deletion of their source indicators", async () => {
    await expect(
      db.query(
        "INSERT INTO public.indicator_measurements(indicator_id,month,num_value) VALUES ($1,'2026-11-01',1)",
        [ids.ratio],
      ),
    ).rejects.toThrow(/calculado automaticamente/);
    await expect(
      db.query("DELETE FROM public.indicators WHERE id=$1", [ids.active]),
    ).rejects.toThrow(/foreign key constraint/);
  });

  it("rejects malformed rules and duplicate source references keep a single dependency", async () => {
    await expect(
      db.query(
        "UPDATE public.indicator_rules SET expression=$1 WHERE indicator_id=$2 AND cadence='monthly'",
        [{ type: "operation", operator: "divide" }, ids.ratio],
      ),
    ).rejects.toThrow();
    const dependencies = await db.query(
      "SELECT source_indicator_id FROM public.indicator_rule_dependencies WHERE indicator_id=$1 AND cadence='monthly'",
      [ids.ratio],
    );
    expect(dependencies.rows).toHaveLength(2);
  });

  it.each([
    ["=2+3*4", 14],
    ["=(2+3)*4", 20],
    ["=-2^2", 4],
    ["=2^3^2", 64],
    ["=$N$98+N205", 30],
    ["=SUM(N98:O98)", 25],
    ["=SUM(N98;N205;5)", 35],
    ["=AVERAGE(N98:O98)", 12.5],
    ["=MIN(N98:O98)", 10],
    ["=MAX(N98:O98)", 15],
    ["=1E2/4", 25],
    ["=100%-N98/N205", 0.5],
    ["=50%*N205", 10],
    ["=1E2%", 1],
  ])("preserves the legacy calculation while converting %s", async (legacy, expected) => {
    const converted = await db.query<{ expression: IndicatorRule["expression"] }>(
      "SELECT pg_temp.convert_indicator_expression($1,'2026-11-01') AS expression",
      [legacy],
    );
    const data = await dataset(db);
    const target = data.rules.find(
      (item) => item.indicator_id === ids.ratio && item.cadence === "monthly",
    )!;
    target.expression = converted.rows[0]!.expression;
    expect(compute(data).values.get(ids.ratio + "|2026-11-01")?.num).toBe(expected);
  });

  it("enforces the same protection for authenticated users and preserves manual source entry", async () => {
    await db.exec("SET ROLE authenticated;");
    try {
      await expect(
        db.query("UPDATE public.cells SET num_value=0 WHERE indicator_id=$1", [ids.ratio]),
      ).rejects.toThrow(/permission denied/);
      await expect(
        db.query(
          "INSERT INTO public.indicator_measurements(indicator_id,month,num_value) VALUES ($1,'2026-11-01',1)",
          [ids.ratio],
        ),
      ).rejects.toThrow(/calculado automaticamente/);
      await db.query(
        "UPDATE public.indicator_measurements SET num_value=15 WHERE indicator_id=$1 AND month='2026-12-01'",
        [ids.cancellations],
      );
      expect((await db.query("SELECT * FROM public.indicator_rules")).rows.length).toBeGreaterThan(
        0,
      );
    } finally {
      await db.exec("RESET ROLE;");
    }
  });
});

it("rolls back the entire conversion on an unresolved legacy reference", async () => {
  const db = new PGlite();
  try {
    await initialize(db);
    await db.query("UPDATE public.cells SET formula='=O98/O999' WHERE indicator_id=$1", [
      ids.ratio,
    ]);
    await expect(db.exec(migration)).rejects.toThrow(/Cancelamento sobre base ativa Orto.*O999/);
    await db.exec("ROLLBACK;");
    expect(
      (await db.query("SELECT to_regclass('public.indicator_measurements') AS table_name")).rows,
    ).toEqual([{ table_name: null }]);
    expect(
      (await db.query("SELECT num_value FROM public.cells WHERE indicator_id=$1", [ids.ratio]))
        .rows,
    ).toHaveLength(2);
  } finally {
    await db.close();
  }
}, 60_000);

it.each(["confirmed", "no-witness", "conflicting-witness", "inconsistent-calendar"])(
  "converts growth before the imported history only with matching evidence (%s)",
  async (scenario) => {
    const db = new PGlite();
    const growthId = "00000000-0000-4000-8000-000000000211";
    const secondMonth = scenario === "inconsistent-calendar" ? "2026-01-01" : "2025-12-01";
    try {
      await initialize(db);
      await db.query(
        "INSERT INTO public.indicators(id,name,sheet_row) VALUES ($1,'Crescimento mensal',211)",
        [growthId],
      );
      await db.query(
        "INSERT INTO public.periods(month,sheet_col) VALUES ('2025-11-01','B'),($1,'C')",
        [secondMonth],
      );
      await db.query(
        "INSERT INTO public.cells(indicator_id,month,num_value) VALUES ($1,'2025-11-01',100),($1,$2,110)",
        [ids.active, secondMonth],
      );
      await db.query(
        "INSERT INTO public.cells(indicator_id,month,formula) VALUES ($1,'2025-11-01','=(B205/A205)-1')",
        [growthId],
      );
      if (scenario !== "no-witness") {
        await db.query("INSERT INTO public.cells(indicator_id,month,formula) VALUES ($1,$2,$3)", [
          growthId,
          secondMonth,
          scenario === "conflicting-witness" ? "=(C205/B205)-2" : "=(C205/B205)-1",
        ]);
      }
      if (scenario !== "confirmed") {
        await expect(db.exec(migration)).rejects.toThrow(/anterior ao histórico/);
        await db.exec("ROLLBACK;");
        expect(
          (await db.query("SELECT to_regclass('public.indicator_rules') AS table_name")).rows,
        ).toEqual([{ table_name: null }]);
        return;
      }
      await db.exec(migration);
      const data = await dataset(db);
      const computed = compute(data);
      expect(computed.values.get(growthId + "|2025-11-01")).toMatchObject({
        num: null,
        calculated: true,
        issue: {
          code: "missing_data",
          sources: [{ indicatorId: ids.active, period: "2025-10-01" }],
        },
      });
      expect(computed.values.get(growthId + "|2025-12-01")?.num).toBeCloseTo(0.1);
      expect(data.periods.some((period) => period.month === "2025-10-01")).toBe(false);
      expect(data.measurements.some((entry) => entry.indicator_id === growthId)).toBe(false);
      expect(
        (
          await db.query(
            "SELECT formula FROM public.cells WHERE indicator_id=$1 AND month='2025-11-01'",
            [growthId],
          )
        ).rows,
      ).toEqual([{ formula: "=(B205/A205)-1" }]);
    } finally {
      await db.close();
    }
  },
  60_000,
);

it("migrates a lost annual origin as an explicit blocked rule and requires a valid correction", async () => {
  const db = new PGlite();
  try {
    await initialize(db);
    await db.query("UPDATE public.indicators SET total_formula='=P98/#REF!' WHERE id=$1", [
      ids.ratio,
    ]);
    await db.exec(migration);
    const data = await dataset(db);
    const computed = compute(data);
    expect(computed.values.get(ids.ratio + "|2026-11-01")?.num).toBe(0.5);
    expect(computed.totals.get(ids.ratio + "|2026")).toMatchObject({
      num: null,
      text: null,
      calculated: true,
      issue: { code: "invalid_rule", severity: "error" },
    });
    const annual = data.rules.find(
      (item) => item.indicator_id === ids.ratio && item.cadence === "annual",
    )!;
    expect(annual.expression).toEqual({
      type: "operation",
      operator: "divide",
      left: { type: "annual", indicatorId: ids.cancellations, yearOffset: 0 },
      right: { type: "unresolved", reason: "missing_origin" },
    });
    const message = describeCalculationError(computed.totals.get(ids.ratio + "|2026")!.issue!);
    expect(message).toContain("Cancelamento sobre base ativa Orto (2026)");
    expect(message).toContain("Configurar apuração");
    expect(message).not.toMatch(/#REF!|P98|Fórmula/);
    await expect(
      db.query(
        "UPDATE public.indicator_rules SET expression=$1 WHERE indicator_id=$2 AND cadence='annual'",
        [annual.expression, ids.ratio],
      ),
    ).rejects.toThrow(/Defina todas as origens/);
    expect(
      (await db.query("SELECT total_formula FROM public.indicators WHERE id=$1", [ids.ratio])).rows,
    ).toEqual([{ total_formula: "=P98/#REF!" }]);
    await db.query(
      "UPDATE public.indicator_rules SET expression=$1 WHERE indicator_id=$2 AND cadence='annual'",
      [
        {
          type: "operation",
          operator: "divide",
          left: { type: "annual", indicatorId: ids.cancellations, yearOffset: 0 },
          right: { type: "annual", indicatorId: ids.active, yearOffset: 0 },
        },
        ids.ratio,
      ],
    );
    expect(compute(await dataset(db)).totals.get(ids.ratio + "|2026")).toMatchObject({
      num: 0.5,
      issue: null,
    });
  } finally {
    await db.close();
  }
}, 60_000);

it.each([false, true])(
  "preserves manual history and does not guess conflicting monthly rules (different=%s)",
  async (different) => {
    const db = new PGlite();
    try {
      await initialize(db);
      await db.exec("INSERT INTO public.periods(month,sheet_col) VALUES ('2026-10-01','M');");
      await db.query(
        "INSERT INTO public.cells(indicator_id,month,num_value) VALUES ($1,'2026-10-01',0.7)",
        [ids.ratio],
      );
      if (different)
        await db.query(
          "UPDATE public.cells SET formula='=O98/O205*2' WHERE indicator_id=$1 AND month='2026-12-01'",
          [ids.ratio],
        );
      await db.exec(migration);
      let data = await dataset(db);
      expect(compute(data).values.get(ids.ratio + "|2026-10-01")).toMatchObject({
        num: 0.7,
        calculated: false,
        issue: null,
      });
      expect(compute(data).values.get(ids.ratio + "|2026-12-01")?.num).toBe(different ? 1 : 0.5);
      expect(
        data.rules.some(
          (item) =>
            item.indicator_id === ids.ratio && item.cadence === "monthly" && item.period === "",
        ),
      ).toBe(!different);
      await db.exec("INSERT INTO public.periods(month) VALUES ('2027-01-01');");
      await db.query(
        "INSERT INTO public.indicator_measurements(indicator_id,month,num_value) VALUES ($1,'2027-01-01',10),($2,'2027-01-01',20)",
        [ids.cancellations, ids.active],
      );
      data = await dataset(db);
      const future = compute(data).values.get(ids.ratio + "|2027-01-01")!;
      if (different) {
        expect(future.issue?.code).toBe("invalid_rule");
        await expect(
          db.query(
            "INSERT INTO public.indicator_measurements(indicator_id,month,num_value) VALUES ($1,'2027-01-01',1)",
            [ids.ratio],
          ),
        ).rejects.toThrow(/ainda não foi definida/);
      } else expect(future.num).toBe(0.5);
    } finally {
      await db.close();
    }
  },
  60_000,
);
