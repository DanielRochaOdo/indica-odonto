import { describe, expect, it } from "vitest";
import { compute } from "@/lib/compute";
import { describeCalculationError } from "@/lib/calculation-errors";
import { indicatorSummary } from "@/lib/indicator-summary";
import { prepareMeasurement } from "@/lib/cell-input";
import { describeRule, expressionSchema } from "@/lib/indicator-rules";
import { dataset, measurement, periods, ratio, rule, source } from "./indicator-fixtures";

describe("Business indicator calculations", () => {
  it("calculates by identity and month, independent of ordering or names", () => {
    const data = dataset([measurement("a", 15), measurement("b", 30)]);
    expect(compute(data).values.get("ratio|2026-01-01")).toMatchObject({
      num: 0.5,
      calculated: true,
      issue: null,
    });
    data.indicators.reverse();
    data.indicators[0]!.name = "Nome atualizado";
    expect(compute(data).values.get("ratio|2026-01-01")?.num).toBe(0.5);
  });
  it("automatically recalculates when a source is imported or a new month is added", () => {
    const data = dataset([measurement("a", 15), measurement("b", 30)]);
    data.measurements[1]!.num_value = 60;
    expect(compute(data).values.get("ratio|2026-01-01")?.num).toBe(0.25);
    const next = {
      ...data,
      periods: [...periods, { month: "2026-03-01" }],
      measurements: [
        ...data.measurements,
        measurement("a", 3, "2026-03-01"),
        measurement("b", 10, "2026-03-01"),
      ],
    };
    expect(compute(next).values.get("ratio|2026-03-01")?.num).toBe(0.3);
  });
  it("preserves empty periods, zero measurements and partial arithmetic", () => {
    expect(compute(dataset()).values.get("ratio|2026-01-01")).toMatchObject({
      num: null,
      issue: null,
      calculated: true,
    });
    expect(
      compute(dataset([measurement("a", 0), measurement("b", 10)])).values.get("ratio|2026-01-01")
        ?.num,
    ).toBe(0);
    const sum = rule("ratio", {
      type: "operation",
      operator: "add",
      left: source("a"),
      right: source("b"),
    });
    expect(
      compute(dataset([measurement("a", 10)], [sum])).values.get("ratio|2026-01-01")?.num,
    ).toBe(10);
  });
  it("identifies a missing business input by name and month", () => {
    const value = compute(dataset([measurement("a", 10)])).values.get("ratio|2026-01-01")!;
    expect(value.issue).toMatchObject({
      code: "missing_data",
      severity: "pending",
      sources: [{ indicatorId: "b", indicatorName: "Base ativa", period: "2026-01-01" }],
    });
    expect(describeCalculationError(value.issue!)).toContain("Base ativa (jan/26)");
    expect(describeCalculationError(value.issue!)).not.toMatch(
      /Fórmula|denominador|=[A-Z]|2026-01-01/,
    );
  });
  it("treats a zero base as unavailable without inventing a percentage", () => {
    const value = compute(dataset([measurement("a", 10), measurement("b", 0)])).values.get(
      "ratio|2026-01-01",
    )!;
    expect(value).toMatchObject({ num: null, issue: { code: "zero_base", severity: "pending" } });
    expect(describeCalculationError(value.issue!)).toContain("Base ativa (jan/26)");
  });
  it("preserves normal text in aggregates and propagates invalid source data", () => {
    const sum = rule("ratio", {
      type: "aggregate",
      operation: "sum",
      inputs: [source("a"), source("b")],
    });
    expect(
      compute(dataset([measurement("a", 10), measurement("b", "Observação")], [sum])).values.get(
        "ratio|2026-01-01",
      )?.num,
    ).toBe(10);
    const computed = compute(dataset([measurement("a", "#DIV/0!"), measurement("b", 5)], [sum]));
    expect(computed.values.get("ratio|2026-01-01")).toMatchObject({
      num: null,
      issue: { code: "source_error" },
    });
  });
  it("propagates dependency failures through annual totals", () => {
    const total = rule(
      "ratio",
      {
        type: "aggregate",
        operation: "sum",
        inputs: [
          {
            type: "indicator",
            indicatorId: "ratio",
            period: { kind: "year_month", month: 1, yearOffset: 0 },
          },
          {
            type: "indicator",
            indicatorId: "ratio",
            period: { kind: "year_month", month: 2, yearOffset: 0 },
          },
        ],
      },
      "annual",
    );
    const computed = compute(
      dataset([measurement("a", 10), measurement("b", 0)], [rule("ratio", ratio()), total]),
    );
    expect(computed.totals.get("ratio|2026")).toMatchObject({
      num: null,
      issue: { code: "zero_base" },
    });
  });
  it("detects monthly, annual and mixed dependency cycles", () => {
    const monthly = compute(dataset([], [rule("a", source("b")), rule("b", source("a"))]));
    expect(monthly.values.get("a|2026-01-01")?.issue?.code).toBe("circular_dependency");
    const annual = compute(
      dataset(
        [],
        [
          rule("a", { type: "annual", indicatorId: "b", yearOffset: 0 }, "annual"),
          rule("b", { type: "annual", indicatorId: "a", yearOffset: 0 }, "annual"),
        ],
      ),
    );
    expect(annual.totals.get("a|2026")?.issue?.code).toBe("circular_dependency");
    const mixed = compute(
      dataset(
        [],
        [
          rule("a", { type: "annual", indicatorId: "a", yearOffset: 0 }),
          rule(
            "a",
            {
              type: "indicator",
              indicatorId: "a",
              period: { kind: "year_month", month: 1, yearOffset: 0 },
            },
            "annual",
          ),
        ],
      ),
    );
    expect(mixed.totals.get("a|2026")?.issue?.code).toBe("circular_dependency");
  });
  it("bounds previous-month relationships to the registered calendar", () => {
    const computed = compute(dataset([], [rule("a", source("a", -1))]));
    expect(computed.issues).toEqual([]);
    expect(computed.values.get("a|2026-02-01")?.num).toBeNull();
  });
  it("does not overwrite an explicit historical manual exception", () => {
    const data = dataset(
      [measurement("ratio", 0.7), measurement("a", 10), measurement("b", 20)],
      [rule("ratio", ratio()), rule("ratio", null, "monthly", "2026-01-01")],
    );
    expect(compute(data).values.get("ratio|2026-01-01")).toMatchObject({
      num: 0.7,
      calculated: false,
    });
  });
  it("does not infer a new relationship when historical rules disagree", () => {
    const data = dataset([], [rule("ratio", ratio(), "monthly", "2026-01-01")]);
    expect(compute(data).values.get("ratio|2026-02-01")).toMatchObject({
      calculated: true,
      num: null,
      issue: { code: "invalid_rule" },
    });
  });
  it("rejects conflicting measurements, duplicate records and non-finite source values", () => {
    expect(
      compute(dataset([measurement("ratio", 9)])).values.get("ratio|2026-01-01")?.issue?.code,
    ).toBe("invalid_rule");
    expect(() => compute(dataset([measurement("a", 1), measurement("a", 2)]))).toThrow(/duplicado/);
    expect(
      compute(dataset([measurement("a", Infinity)])).values.get("a|2026-01-01")?.issue?.code,
    ).toBe("non_finite_result");
  });
  it("validates configured expressions and presents named business relationships", () => {
    expect(expressionSchema.safeParse({ type: "formula", value: "=O98/O205" }).success).toBe(false);
    const data = dataset();
    expect(describeRule(ratio(), data.indicators, "2026-01-01")).toBe(
      "(Cancelamentos (jan/26)) dividido por (Base ativa (jan/26))",
    );
  });

  it("keeps a lost origin visible through empty aggregates and dependent results", () => {
    const data = dataset(
      [],
      [
        rule(
          "ratio",
          {
            type: "aggregate",
            operation: "sum",
            inputs: [{ type: "unresolved", reason: "missing_origin" }],
          },
          "annual",
        ),
        rule("a", { type: "annual", indicatorId: "ratio", yearOffset: 0 }, "annual"),
      ],
    );
    const computed = compute(data);
    for (const id of ["ratio", "a"]) {
      expect(computed.totals.get(id + "|2026")).toMatchObject({
        num: null,
        text: null,
        calculated: true,
        issue: { code: "invalid_rule", severity: "error" },
      });
    }
    expect(computed.totals.get("a|2026")!.issue!.path.map((item) => item.indicatorId)).toEqual([
      "a",
      "ratio",
    ]);
  });
});

describe("Summary and source entry", () => {
  it("does not substitute a previous result when the latest month is pending", () => {
    const data = dataset([
      measurement("a", 10),
      measurement("b", 20),
      measurement("a", 2, periods[1]!.month),
    ]);
    expect(
      indicatorSummary(
        data.indicators[2]!,
        periods,
        periods.map((item) => item.month),
        compute(data),
      ),
    ).toMatchObject({ month: periods[1]!.month, cur: null, issue: { code: "missing_data" } });
  });
  it("keeps the last observed value when later periods have no inputs", () => {
    const data = dataset([measurement("a", 10), measurement("b", 20)]);
    expect(
      indicatorSummary(
        data.indicators[2]!,
        periods,
        periods.map((item) => item.month),
        compute(data),
      ),
    ).toMatchObject({ month: periods[0]!.month, cur: 0.5, issue: null });
  });
  it("prevents formulas and direct changes to calculated indicators while preserving units and clearing", () => {
    const data = dataset();
    expect(() => prepareMeasurement(data.indicators[0]!, periods[0]!.month, "=1/2", data)).toThrow(
      /não aceitam fórmulas/,
    );
    expect(() => prepareMeasurement(data.indicators[2]!, periods[0]!.month, "30", data)).toThrow(
      /automaticamente/,
    );
    expect(
      prepareMeasurement(
        { ...data.indicators[0]!, unit: "percentual" },
        periods[0]!.month,
        "12,5",
        data,
      )?.num_value,
    ).toBe(0.125);
    expect(prepareMeasurement(data.indicators[0]!, periods[0]!.month, "", data)).toBeNull();
  });
});
