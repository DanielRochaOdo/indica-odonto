import { z } from "zod";
import type { Indicator, IndicatorRule } from "./indicators";
import { MONTH_NAMES, monthLabel } from "./format";

export type PeriodSelection =
  | { kind: "relative"; offset: number }
  | { kind: "fixed"; month: string }
  | { kind: "year_month"; month: number; yearOffset: number };

export type Expression =
  | { type: "constant"; value: number }
  /** A lost origin from the imported scope is an explicit configuration error, never a value. */
  | { type: "unresolved"; reason: "missing_origin" }
  | { type: "indicator"; indicatorId: string; period: PeriodSelection }
  | { type: "annual"; indicatorId: string; yearOffset: number }
  | {
      type: "operation";
      operator: "add" | "subtract" | "multiply" | "divide" | "power";
      left: Expression;
      right: Expression;
    }
  | { type: "aggregate"; operation: "sum" | "average" | "min" | "max"; inputs: Expression[] };

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/);
const periodSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("relative"), offset: z.number().int() }).strict(),
  z.object({ kind: z.literal("fixed"), month: monthSchema }).strict(),
  z
    .object({
      kind: z.literal("year_month"),
      month: z.number().int().min(1).max(12),
      yearOffset: z.number().int(),
    })
    .strict(),
]);
export const expressionSchema: z.ZodType<Expression> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("constant"), value: z.number().finite() }).strict(),
    z.object({ type: z.literal("unresolved"), reason: z.literal("missing_origin") }).strict(),
    z
      .object({
        type: z.literal("indicator"),
        indicatorId: z.string().min(1),
        period: periodSchema,
      })
      .strict(),
    z
      .object({
        type: z.literal("annual"),
        indicatorId: z.string().min(1),
        yearOffset: z.number().int(),
      })
      .strict(),
    z
      .object({
        type: z.literal("operation"),
        operator: z.enum(["add", "subtract", "multiply", "divide", "power"]),
        left: expressionSchema,
        right: expressionSchema,
      })
      .strict(),
    z
      .object({
        type: z.literal("aggregate"),
        operation: z.enum(["sum", "average", "min", "max"]),
        inputs: z.array(expressionSchema),
      })
      .strict(),
  ]),
);
export const ruleSchema: z.ZodType<IndicatorRule> = z
  .object({
    indicator_id: z.string().min(1),
    cadence: z.enum(["monthly", "annual"]),
    period: z.string(),
    expression: expressionSchema.nullable(),
  })
  .strict()
  .refine(
    (rule) =>
      rule.period === "" ||
      (rule.cadence === "monthly"
        ? monthSchema.safeParse(rule.period).success
        : /^\d{4}$/.test(rule.period)),
    { message: "Período da apuração inválido." },
  );

export function ruleFor(
  rules: IndicatorRule[],
  id: string,
  cadence: IndicatorRule["cadence"],
  period: string,
): IndicatorRule | undefined {
  // A dated rule is a business exception; precedence is explicit, never error recovery.
  return (
    rules.find(
      (rule) => rule.indicator_id === id && rule.cadence === cadence && rule.period === period,
    ) ??
    rules.find((rule) => rule.indicator_id === id && rule.cadence === cadence && rule.period === "")
  );
}

export function referenceMonth(selection: PeriodSelection, context: string): string {
  if (selection.kind === "fixed") return selection.month;
  const year = Number(context.slice(0, 4));
  if (selection.kind === "year_month")
    return (
      String(year + selection.yearOffset).padStart(4, "0") +
      "-" +
      String(selection.month).padStart(2, "0") +
      "-01"
    );
  const date = new Date(context + "T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + selection.offset);
  return date.toISOString().slice(0, 10);
}

export function hasUnresolvedOrigin(expression: Expression): boolean {
  if (expression.type === "unresolved") return true;
  if (expression.type === "operation")
    return hasUnresolvedOrigin(expression.left) || hasUnresolvedOrigin(expression.right);
  if (expression.type === "aggregate") return expression.inputs.some(hasUnresolvedOrigin);
  return false;
}

export function describeRule(
  expression: Expression,
  indicators: Indicator[],
  context?: string,
): string {
  const name = (id: string) => {
    const indicator = indicators.find((item) => item.id === id);
    if (!indicator) throw new Error("Indicador de origem não cadastrado: " + id);
    return indicator.name;
  };
  switch (expression.type) {
    case "constant":
      return String(expression.value);
    case "unresolved":
      return "Origem da comparação não definida";
    case "indicator": {
      const selection = expression.period;
      const period = context
        ? monthLabel(referenceMonth(selection, context))
        : selection.kind === "fixed"
          ? monthLabel(selection.month)
          : selection.kind === "year_month"
            ? MONTH_NAMES[selection.month - 1] +
              (selection.yearOffset
                ? " (ano " + (selection.yearOffset > 0 ? "+" : "") + selection.yearOffset + ")"
                : " do ano")
            : selection.offset === 0
              ? "mesmo mês"
              : selection.offset === -1
                ? "mês anterior"
                : "mês " + (selection.offset > 0 ? "+" : "") + selection.offset;
      return name(expression.indicatorId) + " (" + period + ")";
    }
    case "annual":
      return (
        "Total anual de " +
        name(expression.indicatorId) +
        (context
          ? " (" + (Number(context.slice(0, 4)) + expression.yearOffset) + ")"
          : expression.yearOffset
            ? " (ano " + expression.yearOffset + ")"
            : "")
      );
    case "operation": {
      const labels = {
        add: "somado a",
        subtract: "menos",
        multiply: "multiplicado por",
        divide: "dividido por",
        power: "elevado a",
      };
      return (
        "(" +
        describeRule(expression.left, indicators, context) +
        ") " +
        labels[expression.operator] +
        " (" +
        describeRule(expression.right, indicators, context) +
        ")"
      );
    }
    case "aggregate": {
      const labels = { sum: "Soma", average: "Média", min: "Menor valor", max: "Maior valor" };
      return (
        labels[expression.operation] +
        " de " +
        expression.inputs.map((input) => describeRule(input, indicators, context)).join("; ")
      );
    }
  }
}
