import type { IndicatorData, IndicatorRule } from "./indicators";
import {
  calculationError,
  spreadsheetError,
  type CalculationError,
  type CalculationLocation,
} from "./calculation-errors";
import { describeRule, referenceMonth, ruleFor, type Expression } from "./indicator-rules";

export interface ComputedValue {
  num: number | null;
  text: string | null;
  calculated: boolean;
  overridden: boolean;
  description: string | null;
  issue: CalculationError | null;
}
export interface Computed {
  values: Map<string, ComputedValue>;
  /** Annual results are keyed by indicator ID and calendar year. */
  totals: Map<string, ComputedValue>;
  issues: CalculationError[];
}
interface Evaluation {
  value: number | string | null;
  issue: CalculationError | null;
  sources: CalculationLocation[];
  touched: number;
  filled: number;
}
const result = (value: Evaluation["value"], issue: CalculationError | null = null): Evaluation => ({
  value,
  issue,
  sources: [],
  touched: 0,
  filled: 0,
});

/** Business calculations only: identifiers, measurements and calendar periods. */
function calculator(data: IndicatorData) {
  const byId = new Map(data.indicators.map((indicator) => [indicator.id, indicator]));
  if (byId.size !== data.indicators.length)
    throw new Error("Há indicadores com identificadores duplicados.");
  const measurements = new Map<string, IndicatorData["measurements"][number]>();
  const overrides = new Map<string, IndicatorData["overrides"][number]>();
  const periods = new Set(data.periods.map((period) => period.month));
  const years = [...new Set(data.periods.map((period) => period.month.slice(0, 4)))];
  if (!Array.isArray(data.overrides)) throw new Error("Os valores manuais dos indicadores não foram carregados.");
  for (const entry of data.overrides) {
    const key = entry.indicator_id + "|" + entry.month;
    if (overrides.has(key) || !byId.has(entry.indicator_id) || !periods.has(entry.month))
      throw new Error("Valor manual duplicado ou sem indicador/período: " + key);
    if ((entry.num_value !== null) === (entry.text_value !== null) ||
      (entry.num_value !== null && !Number.isFinite(entry.num_value)) ||
      (entry.text_value !== null && (!entry.text_value.trim() || entry.text_value.trim().startsWith("=") || spreadsheetError(entry.text_value))))
      throw new Error("Valor manual inválido no indicador/período: " + key);
    overrides.set(key, entry);
  }
  for (const entry of data.measurements) {
    const key = entry.indicator_id + "|" + entry.month;
    if (measurements.has(key) || !byId.has(entry.indicator_id) || !periods.has(entry.month))
      throw new Error("Lançamento duplicado ou sem indicador/período: " + key);
    measurements.set(key, entry);
  }
  const ruleKeys = new Set<string>();
  for (const rule of data.rules) {
    const key = rule.indicator_id + "|" + rule.cadence + "|" + rule.period;
    if (ruleKeys.has(key) || !byId.has(rule.indicator_id))
      throw new Error("Apuração duplicada ou sem indicador: " + key);
    ruleKeys.add(key);
  }
  const memo = new Map<string, ComputedValue>();
  const active = new Set<string>();
  const location = (id: string, period: string): CalculationLocation => {
    const indicator = byId.get(id);
    if (!indicator) throw new Error("Indicador de origem não cadastrado: " + id);
    return { indicatorId: id, indicatorName: indicator.name, period };
  };

  function evaluate(expression: Expression, context: string): Evaluation {
    switch (expression.type) {
      case "constant":
        return result(expression.value);
      case "unresolved":
        return result(
          null,
          calculationError(
            "invalid_rule",
            "A definição original perdeu um indicador de origem. Informe o indicador e o período em Configurar apuração. O resultado permanece bloqueado até essa correção.",
          ),
        );
      case "indicator":
      case "annual": {
        const period =
          expression.type === "indicator"
            ? referenceMonth(expression.period, context)
            : String(Number(context.slice(0, 4)) + expression.yearOffset);
        const source = location(expression.indicatorId, period);
        const value = calculate(
          expression.indicatorId,
          expression.type === "indicator" ? "monthly" : "annual",
          period,
        );
        return {
          value: value.num ?? value.text,
          issue: value.issue,
          sources: [source],
          touched: 1,
          filled: value.num !== null || value.text !== null || value.issue !== null ? 1 : 0,
        };
      }
      case "aggregate":
      case "operation": {
        const items =
          expression.type === "aggregate"
            ? expression.inputs.map((input) => evaluate(input, context))
            : [evaluate(expression.left, context), evaluate(expression.right, context)];
        const sources = items.flatMap((item) => item.sources);
        const base = {
          sources,
          touched: items.reduce((sum, item) => sum + item.touched, 0),
          filled: items.reduce((sum, item) => sum + item.filled, 0),
        };
        const failed = items.find((item) => item.issue);
        if (failed) return { ...base, value: null, issue: failed.issue };
        const finish = (value: number | null): Evaluation => ({
          ...base,
          value: value !== null && !Number.isFinite(value) ? null : value,
          issue:
            value !== null && !Number.isFinite(value)
              ? calculationError(
                  "non_finite_result",
                  "Os dados excedem o limite numérico da apuração.",
                  sources,
                )
              : null,
        });
        if (expression.type === "aggregate") {
          const values = items
            .map((item) => item.value)
            .filter((value): value is number => typeof value === "number");
          switch (expression.operation) {
            case "sum":
              return finish(
                values.length
                  ? values.reduce((sum, value) => sum + value, 0)
                  : items.some((item) => item.value !== null)
                    ? 0
                    : null,
              );
            case "average":
              return values.length
                ? finish(values.reduce((sum, value) => sum + value, 0) / values.length)
                : {
                    ...base,
                    value: null,
                    issue: calculationError(
                      "missing_data",
                      "A média aguarda pelo menos um valor numérico.",
                      sources,
                    ),
                  };
            case "min":
              return finish(values.length ? Math.min(...values) : null);
            case "max":
              return finish(values.length ? Math.max(...values) : null);
          }
        }
        const left = items[0]!,
          right = items[1]!;
        if (typeof left.value === "string" || typeof right.value === "string")
          return {
            ...base,
            value: null,
            issue: calculationError(
              "invalid_value",
              "A apuração precisa de números, mas um dos registros contém texto.",
              sources,
            ),
          };
        // Preserve the existing rule for partially filled arithmetic; entirely empty periods remain empty below.
        const a = left.value ?? 0,
          b = right.value ?? 0;
        switch (expression.operator) {
          case "add":
            return finish(a + b);
          case "subtract":
            return finish(a - b);
          case "multiply":
            return finish(a * b);
          case "power":
            return finish(Math.pow(a, b));
          case "divide":
            if (right.value === null)
              return {
                ...base,
                value: null,
                issue: calculationError(
                  "missing_data",
                  "Aguardando o preenchimento do indicador usado como base desta apuração.",
                  right.sources,
                ),
              };
            if (b === 0)
              return {
                ...base,
                value: null,
                issue: calculationError(
                  "zero_base",
                  "A base informada é zero. Não há proporção a apurar neste período.",
                  right.sources,
                ),
              };
            return finish(a / b);
        }
      }
    }
  }

  function calculate(id: string, cadence: IndicatorRule["cadence"], period: string): ComputedValue {
    // An unregistered period has no observed data; do not extrapolate recursive rules outside the calendar.
    if (cadence === "monthly" ? !periods.has(period) : !years.includes(period))
      return { num: null, text: null, calculated: false, overridden: false, description: null, issue: null };
    const key = cadence + "|" + id + "|" + period;
    if (memo.has(key)) return memo.get(key)!;
    const at = location(id, period);
    const rule = ruleFor(data.rules, id, cadence, period);
    const unconfigured =
      !rule &&
      cadence === "monthly" &&
      data.rules.some((item) => item.indicator_id === id && item.cadence === cadence);
    const calculated = rule?.expression != null || unconfigured;
    const description = rule?.expression
      ? describeRule(
          rule.expression,
          data.indicators,
          cadence === "monthly" ? period : period + "-01-01",
        )
      : null;
    const override = cadence === "monthly" ? overrides.get(id + "|" + period) : undefined;
    if (override) {
      const value = { num: override.num_value, text: override.text_value, calculated, overridden: true, description, issue: null };
      memo.set(key, value);
      return value;
    }
    if (active.has(key))
      return {
        num: null,
        text: null,
        calculated,
        overridden: false,
        description,
        issue: {
          ...calculationError(
            "circular_dependency",
            "A apuração depende do próprio resultado. Revise os indicadores de origem.",
          ),
          path: [at],
        },
      };
    active.add(key);
    try {
      const entry = cadence === "monthly" ? measurements.get(id + "|" + period) : undefined;
      let evaluated: Evaluation;
      if (unconfigured) {
        evaluated = result(
          null,
          calculationError(
            "invalid_rule",
            "A apuração deste indicador varia entre períodos e ainda não foi definida para este mês.",
          ),
        );
      } else if (calculated && entry && (entry.num_value !== null || entry.text_value !== null)) {
        evaluated = result(
          null,
          calculationError(
            "invalid_rule",
            "Há um lançamento direto para um resultado calculado. Revise a configuração da apuração.",
          ),
        );
      } else if (rule?.expression) {
        evaluated = evaluate(rule.expression, cadence === "monthly" ? period : period + "-01-01");
        if (
          evaluated.touched > 0 &&
          evaluated.filled === 0 &&
          (!evaluated.issue || evaluated.issue.severity === "pending")
        )
          evaluated = { ...evaluated, value: null, issue: null };
      } else if (entry?.num_value != null && entry.text_value) {
        evaluated = result(
          null,
          calculationError(
            "invalid_value",
            "O registro contém número e texto ao mesmo tempo. Corrija o lançamento.",
          ),
        );
      } else if (entry?.num_value != null) {
        evaluated = Number.isFinite(entry.num_value)
          ? result(entry.num_value)
          : result(
              null,
              calculationError("non_finite_result", "O lançamento não é um número finito."),
            );
      } else if (entry?.text_value) {
        const error = spreadsheetError(entry.text_value);
        evaluated = error ? result(null, error) : result(entry.text_value);
      } else {
        evaluated = result(null);
      }
      const value: ComputedValue = {
        num: typeof evaluated.value === "number" ? evaluated.value : null,
        text: typeof evaluated.value === "string" ? evaluated.value : null,
        calculated,
        overridden: false,
        description,
        issue: evaluated.issue ? { ...evaluated.issue, path: [at, ...evaluated.issue.path] } : null,
      };
      memo.set(key, value);
      return value;
    } finally {
      active.delete(key);
    }
  }
  return { calculate, years };
}

/** Evaluate only the requested month and the results it depends on. */
export function computeMonth(data: IndicatorData, indicatorId: string, month: string): ComputedValue {
  if (!data.indicators.some((indicator) => indicator.id === indicatorId) || !data.periods.some((period) => period.month === month))
    throw new Error("O indicador ou o mês não está disponível para apuração.");
  return calculator(data).calculate(indicatorId, "monthly", month);
}

export function compute(data: IndicatorData): Computed {
  const { calculate, years } = calculator(data);
  const values = new Map<string, ComputedValue>(),
    totals = new Map<string, ComputedValue>();
  const issues: CalculationError[] = [];
  for (const indicator of data.indicators) {
    for (const period of data.periods) {
      const value = calculate(indicator.id, "monthly", period.month);
      values.set(indicator.id + "|" + period.month, value);
      if (value.issue) issues.push(value.issue);
    }
    for (const year of years) {
      const total = calculate(indicator.id, "annual", year);
      totals.set(indicator.id + "|" + year, total);
      if (total.issue) issues.push(total.issue);
    }
  }
  return { values, totals, issues };
}
