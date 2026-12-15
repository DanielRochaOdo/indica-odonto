import { compute } from "./compute";
import { describeCalculationError } from "./calculation-errors";
import { describeRule, hasUnresolvedOrigin, ruleFor, ruleSchema } from "./indicator-rules";
import type { IndicatorData, IndicatorRule } from "./indicators";

/** Validate the proposed business relationship, keeping all dated exceptions intact. */
export function prepareRule(candidate: IndicatorRule, data: IndicatorData): IndicatorRule {
  const parsed = ruleSchema.safeParse(candidate);
  if (!parsed.success)
    throw new Error("Revise os indicadores de origem, os valores e os períodos da apuração.", {
      cause: parsed.error,
    });
  if (parsed.data.expression) {
    if (hasUnresolvedOrigin(parsed.data.expression))
      throw new Error("Defina todas as origens e seus períodos antes de salvar a apuração.");
    describeRule(parsed.data.expression, data.indicators);
  }
  const rules = [
    ...data.rules.filter(
      (rule) =>
        rule.indicator_id !== candidate.indicator_id ||
        rule.cadence !== candidate.cadence ||
        rule.period !== candidate.period,
    ),
    parsed.data,
  ];
  // A temporary manual value must not make a circular rule appear valid.
  const issues = compute({ ...data, rules, overrides: [] }).issues;
  const issue = issues.find(
    (item) =>
      item.code === "circular_dependency" &&
      item.path.some(
        (location) =>
          location.indicatorId === candidate.indicator_id &&
          ruleFor(
            rules,
            location.indicatorId,
            location.period.length === 4 ? "annual" : "monthly",
            location.period,
          ) === parsed.data,
      ),
  );
  if (issue) throw new Error(describeCalculationError(issue), { cause: issue });
  return parsed.data;
}
