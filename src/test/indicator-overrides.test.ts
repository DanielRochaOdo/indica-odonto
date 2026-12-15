import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadOverrideEditor, saveIndicatorOverride } from "@/lib/indicator-overrides";
import { compute, computeMonth } from "@/lib/compute";
import { prepareRule } from "@/lib/rule-input";
import type { IndicatorValueOverride } from "@/lib/indicators";
import { dataset, indicator, measurement, rule, source } from "./indicator-fixtures";

const db = vi.hoisted(() => ({ from: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), eq: vi.fn(), select: vi.fn(), abortSignal: vi.fn(), single: vi.fn(), maybeSingle: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
const actor = "00000000-0000-4000-8000-000000000001";
const initial: IndicatorValueOverride = { indicator_id: actor, month: "2026-01-01", num_value: 0.125, text_value: null, created_at: "2026-12-15T12:00:00Z", updated_at: "2026-12-15T12:00:00Z", created_by: actor, updated_by: actor };
const target = indicator(actor, { unit: "percentual" });
beforeEach(() => {
  vi.resetAllMocks();
  for (const key of ["from", "insert", "update", "delete", "eq", "select", "abortSignal"] as const) db[key].mockReturnValue(db);
  db.single.mockResolvedValue({ data: initial, error: null });
  db.maybeSingle.mockResolvedValue({ data: initial, error: null });
});

describe("Explicit manual values", () => {
  it.each(["value", "pending", "zero", "manual", "cycle", "annual"])("keeps the same result when calculating only a requested month: %s", (state) => {
    const data = dataset([measurement("a", 10), ...(state === "pending" ? [] : [measurement("b", state === "zero" ? 0 : 20)])]);
    if (state === "manual") data.overrides = [{ ...initial, indicator_id: "ratio" }];
    if (state === "cycle") data.rules = [rule("ratio", source("ratio"))];
    if (state === "annual") data.rules = [rule("ratio", { type: "annual", indicatorId: "a", yearOffset: 0 }), rule("a", source("b"), "annual")];
    const all = compute(data);
    for (const item of data.indicators) for (const period of data.periods)
      expect(computeMonth(data, item.id, period.month)).toEqual(all.values.get(item.id + "|" + period.month));
  });
  it("reads only the chosen indicator/month with an abortable request and the current saved version", async () => {
    const signal = new AbortController().signal;
    db.maybeSingle.mockResolvedValueOnce({ data: { ...target, indicator_value_overrides: [initial] }, error: null })
      .mockResolvedValueOnce({ data: { month: initial.month }, error: null });
    const loaded = await loadOverrideEditor(target.id, initial.month, signal);
    expect(loaded).toEqual({ indicator: { id: target.id, name: target.name, unit: target.unit, decimals: target.decimals }, initial });
    expect(db.from.mock.calls.map(([table]) => table)).toEqual(["indicators", "periods"]);
    expect(db.eq).toHaveBeenCalledWith("indicator_value_overrides.month", initial.month);
    expect(db.eq).toHaveBeenCalledWith("id", target.id);
    expect(db.abortSignal).toHaveBeenCalledWith(signal);
  });
  it("accepts a confirmed absence of a manual value", async () => {
    db.maybeSingle.mockResolvedValueOnce({ data: { ...target, indicator_value_overrides: [] }, error: null })
      .mockResolvedValueOnce({ data: { month: initial.month }, error: null });
    expect((await loadOverrideEditor(target.id, initial.month, new AbortController().signal)).initial).toBeNull();
  });
  it("does not interpret an error or a removed period as an absent manual value", async () => {
    db.maybeSingle.mockResolvedValueOnce({ data: null, error: { message: "Sem acesso" } })
      .mockResolvedValueOnce({ data: { month: initial.month }, error: null });
    await expect(loadOverrideEditor(target.id, initial.month, new AbortController().signal)).rejects.toThrow("Sem acesso");
    db.maybeSingle.mockResolvedValueOnce({ data: { ...target, indicator_value_overrides: [] }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    await expect(loadOverrideEditor(target.id, initial.month, new AbortController().signal)).rejects.toThrow("não está mais disponível");
  });
  it("rejects a manual row from another month", async () => {
    db.maybeSingle.mockResolvedValueOnce({ data: { ...target, indicator_value_overrides: [{ ...initial, month: "2026-02-01" }] }, error: null })
      .mockResolvedValueOnce({ data: { month: initial.month }, error: null });
    await expect(loadOverrideEditor(target.id, initial.month, new AbortController().signal)).rejects.toThrow("outro indicador ou mês");
  });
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
