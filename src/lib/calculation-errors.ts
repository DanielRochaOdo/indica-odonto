import { monthLabel } from "./format";

export type CalculationCode =
  | "missing_data"
  | "zero_base"
  | "invalid_rule"
  | "circular_dependency"
  | "invalid_value"
  | "non_finite_result"
  | "source_error";
export interface CalculationLocation {
  indicatorId: string;
  indicatorName: string;
  period: string;
}
export interface CalculationError {
  kind: "error";
  severity: "pending" | "error";
  code: CalculationCode;
  message: string;
  sources: CalculationLocation[];
  path: CalculationLocation[];
}
export function calculationError(
  code: CalculationCode,
  message: string,
  sources: CalculationLocation[] = [],
): CalculationError {
  return {
    kind: "error",
    severity: code === "missing_data" || code === "zero_base" ? "pending" : "error",
    code,
    message,
    sources,
    path: [],
  };
}
export function spreadsheetError(value: string): CalculationError | null {
  if (
    !/^#(?:DIV\/0!|N\/A|N\/D|VALUE!|VALOR!|REF!|NAME\?|NOME\?|NUM!|NÚM!|NULL!|NULO!|SPILL!|CALC!|GETTING_DATA)$/.test(
      value.trim().toUpperCase(),
    )
  )
    return null;
  return calculationError(
    "source_error",
    "O registro de origem contém um erro importado. Informe o dado correto deste indicador.",
  );
}
export function describeCalculationError(issue: CalculationError): string {
  const label = (item: CalculationLocation) =>
    item.indicatorName +
    " (" +
    (item.period.length === 4 ? item.period : monthLabel(item.period)) +
    ")";
  const location = issue.path[0];
  const sources = [
    ...new Map(
      issue.sources.map((source) => [source.indicatorId + "|" + source.period, source]),
    ).values(),
  ];
  return (
    (location ? label(location) + ": " : "") +
    issue.message +
    (sources.length ? " Dados de origem: " + sources.map(label).join("; ") + "." : "")
  );
}
