import type {
  Measurement,
  Indicator,
  IndicatorData,
  IndicatorRule,
  Period,
  IndicatorValueOverride,
} from "@/lib/indicators";
import type { Expression } from "@/lib/indicator-rules";

export function indicator(id: string, overrides: Partial<Indicator> = {}): Indicator {
  return {
    id,
    position: 0,
    kind: "indicator",
    name: "Indicador " + id,
    sector: "Gestão",
    grp: null,
    bold: false,
    indent: 0,
    unit: "numero",
    decimals: 2,
    companies: [],
    rmr: false,
    rid: false,
    rgr: false,
    ...overrides,
  };
}
export const periods: Period[] = [{ month: "2026-01-01" }, { month: "2026-02-01" }];
export function measurement(
  id: string,
  value: number | string | null,
  month = periods[0]!.month,
): Measurement {
  return {
    indicator_id: id,
    month,
    num_value: typeof value === "number" ? value : null,
    text_value: typeof value === "string" ? value : null,
  };
}
export function source(id: string, offset = 0): Expression {
  return { type: "indicator", indicatorId: id, period: { kind: "relative", offset } };
}
export function manualValue(id: string, value: number, month = periods[0]!.month): IndicatorValueOverride {
  return { ...measurement(id, value, month), created_at: "2026-12-15T12:00:00Z", updated_at: "2026-12-15T12:00:00Z", created_by: "00000000-0000-4000-8000-000000000001", updated_by: "00000000-0000-4000-8000-000000000001" };
}
export function ratio(numerator = "a", base = "b"): Expression {
  return { type: "operation", operator: "divide", left: source(numerator), right: source(base) };
}
export function rule(
  id: string,
  expression: Expression | null,
  cadence: IndicatorRule["cadence"] = "monthly",
  period = "",
): IndicatorRule {
  return { indicator_id: id, cadence, period, expression };
}
export function dataset(
  measurements: Measurement[] = [],
  rules: IndicatorRule[] = [rule("ratio", ratio())],
): IndicatorData {
  return {
    indicators: [
      indicator("a", { name: "Cancelamentos" }),
      indicator("b", { name: "Base ativa" }),
      indicator("ratio", { name: "Taxa de cancelamento", unit: "percentual" }),
    ],
    periods,
    measurements,
    rules,
    overrides: [],
  };
}
