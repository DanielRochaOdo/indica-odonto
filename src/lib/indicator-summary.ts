import type { Computed } from "./compute";
import type { Indicator, Period } from "./indicators";
import type { CalculationError } from "./calculation-errors";
import { variation } from "./format";

export interface IndicatorSummary {
  month: string | null;
  cur: number | null;
  prevMonth: string | null;
  prev: number | null;
  varPct: number | null;
  issue: CalculationError | null;
  previousIssue: CalculationError | null;
}

export function indicatorSummary(
  indicator: Indicator,
  periods: Period[],
  visibleMonths: string[],
  computed: Computed,
): IndicatorSummary {
  const allMonths = periods.map((p) => p.month);
  for (let index = visibleMonths.length - 1; index >= 0; index--) {
    const month = visibleMonths[index]!;
    const value = computed.values.get(`${indicator.id}|${month}`);
    // Empty months keep the existing rule. Failed months must not show an older result.
    if (value?.issue)
      return {
        month,
        cur: null,
        prevMonth: null,
        prev: null,
        varPct: null,
        issue: value.issue,
        previousIssue: null,
      };
    if (value?.num == null) continue;
    const prevMonth = allMonths[allMonths.indexOf(month) - 1] ?? null;
    const previous = prevMonth ? computed.values.get(`${indicator.id}|${prevMonth}`) : undefined;
    const prev = previous?.num ?? null;
    return {
      month,
      cur: value.num,
      prevMonth,
      prev,
      varPct: variation(value.num, prev),
      issue: null,
      previousIssue: previous?.issue ?? null,
    };
  }
  return {
    month: null,
    cur: null,
    prevMonth: null,
    prev: null,
    varPct: null,
    issue: null,
    previousIssue: null,
  };
}
