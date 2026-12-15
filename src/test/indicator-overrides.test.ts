import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveIndicatorOverride } from "@/lib/indicator-overrides";
import { compute } from "@/lib/compute";
import { prepareRule } from "@/lib/rule-input";
import type { IndicatorValueOverride } from "@/lib/indicators";
import { dataset, indicator, measurement, rule, source } from "./indicator-fixtures";

const db = vi.hoisted(() => ({ from: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), eq: vi.fn(), select: vi.fn(), single: vi.fn(), maybeSingle: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
const actor = "00000000-0000-4000-8000-000000000001";
const initial: IndicatorValueOverride = { indicator_id: actor, month: "2026-01-01", num_value: 0.125, text_value: null, created_at: "2026-12-15T12:00:00Z", updated_at: "2026-12-15T12:00:00Z", created_by: actor, updated_by: actor };
const target = indicator(actor, { unit: "percentual" });
beforeEach(() => {
  vi.resetAllMocks();
  for (const key of ["from", "insert", "update", "delete", "eq", "select"] as const) db[key].mockReturnValue(db);
  db.single.mockResolvedValue({ data: initial, error: null });
  db.maybeSingle.mockResolvedValue({ data: initial, error: null });
});

describe("Explicit manual values", () => {
  it("changes only the chosen month and its dependent results, preserving source data and rules", () => {
    const data = dataset([measurement("a", 10), measurement("b", 20), measurement("a", 30, "2026-02-01"), measurement("b", 40, "2026-02-01")]);
    data.indicators.push(indicator("dependent"));
    data.rules.push(rule("dependent", { type: "operation", operator: "multiply", left: source("ratio"), right: { type: "constant", value: 2 } }));
    data.rules.push(rule("ratio", { type: "aggregate", operation: "sum", inputs: [source("ratio"), source("ratio", 1)] }, "annual"));
    const original = structuredClone(data);
    data.overrides.push({ ...initial, indicator_id: "ratio", num_value: 0.25 });
    const changed = compute(data);
    expect(changed.values.get("ratio|2026-01-01")).toMatchObject({ num: 0.25, overridden: true, calculated: true, issue: null });
    expect(changed.values.get("ratio|2026-02-01")?.num).toBe(0.75);
    expect(changed.values.get("dependent|2026-01-01")?.num).toBe(0.5);
    expect(changed.totals.get("ratio|2026")?.num).toBe(1);
    expect(data.rules).toEqual(original.rules);
    expect(data.measurements).toEqual(original.measurements);
    data.overrides = [];
    expect(compute(data)).toEqual(compute(original));
  });
  it.each(["pending", "zero", "unconfigured", "unresolved"])("permits a manual zero for %s and restores the original diagnosis when removed", (state) => {
    const data = dataset([measurement("a", 10), ...(state === "zero" ? [measurement("b", 0)] : [])]);
    if (state === "unconfigured") data.rules = [rule("ratio", source("a"), "monthly", "2026-02-01")];
    if (state === "unresolved") data.rules = [rule("ratio", { type: "unresolved", reason: "missing_origin" })];
    const original = compute(data).values.get("ratio|2026-01-01");
    expect(original?.issue).not.toBeNull();
    data.overrides = [{ ...initial, indicator_id: "ratio", num_value: 0 }];
    expect(compute(data).values.get("ratio|2026-01-01")).toMatchObject({ num: 0, overridden: true, issue: null });
    data.overrides = [];
    expect(compute(data).values.get("ratio|2026-01-01")).toEqual(original);
  });
  it("does not let manual values hide a newly introduced circular rule", () => {
    const data = dataset();
    data.overrides = data.periods.map(({ month }) => ({ ...initial, indicator_id: "ratio", month, num_value: 10 }));
    expect(() => prepareRule(rule("ratio", source("ratio")), data)).toThrow(/próprio resultado/);
  });
  it("does not accept duplicate or invalid manual records", () => {
    const data = dataset();
    data.overrides = [{ ...initial, indicator_id: "ratio" }, { ...initial, indicator_id: "ratio" }];
    expect(() => compute(data)).toThrow(/duplicado/);
    data.overrides = [{ ...initial, indicator_id: "ratio", num_value: Infinity }];
    expect(() => compute(data)).toThrow(/Valor manual inválido/);
  });
  it("creates an explicit percentage adjustment without changing measurements or rules", async () => {
    expect(await saveIndicatorOverride(target, initial.month, null, "12,5%")).toEqual(initial);
    expect(db.from).toHaveBeenCalledExactlyOnceWith("indicator_value_overrides");
    expect(db.insert).toHaveBeenCalledWith({ indicator_id: actor, month: initial.month, num_value: 0.125, text_value: null });
    expect(db.update).not.toHaveBeenCalled();
  });
  it("uses the loaded version for both updates and explicit removal", async () => {
    await saveIndicatorOverride(target, initial.month, initial, "25%");
    expect(db.eq).toHaveBeenCalledWith("updated_at", initial.updated_at);
    expect(db.update).toHaveBeenCalledWith({ num_value: 0.25, text_value: null });
    expect(await saveIndicatorOverride(target, initial.month, initial, null)).toBeNull();
    expect(db.delete).toHaveBeenCalledOnce();
  });
  it("exposes concurrent insert, update and removal failures without overwriting data", async () => {
    db.single.mockResolvedValue({ data: null, error: { code: "23505" } });
    await expect(saveIndicatorOverride(target, initial.month, null, "10")).rejects.toThrow(/outra pessoa/);
    db.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(saveIndicatorOverride(target, initial.month, initial, "10")).rejects.toThrow(/outra pessoa/);
    await expect(saveIndicatorOverride(target, initial.month, initial, null)).rejects.toThrow(/outra pessoa/);
  });
  it.each(["", "   ", "=1/0", "#DIV/0!"])("rejects invalid manual input %s before persistence", async (text) => {
    await expect(saveIndicatorOverride(target, initial.month, null, text)).rejects.toThrow();
    expect(db.from).not.toHaveBeenCalled();
  });
});
