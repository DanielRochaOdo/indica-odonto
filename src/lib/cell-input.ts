import { parseInput } from "./format";
import { ruleFor } from "./indicator-rules";
import type { Measurement, Indicator, IndicatorData } from "./indicators";

/** Only source measurements are editable. Calculations are domain configuration. */
export function prepareMeasurement(
  indicator: Indicator,
  month: string,
  text: string,
  data: IndicatorData,
): Measurement | null {
  if (
    !data.indicators.some((item) => item.id === indicator.id) ||
    !data.periods.some((period) => period.month === month)
  )
    throw new Error("Indicador ou período não encontrado. Atualize o painel antes de salvar.");
  const rule = ruleFor(data.rules, indicator.id, "monthly", month);
  if (
    rule?.expression ||
    (!rule &&
      data.rules.some((item) => item.indicator_id === indicator.id && item.cadence === "monthly"))
  )
    throw new Error(
      indicator.name + " é calculado automaticamente. Edite os indicadores de origem.",
    );
  const input = text.trim();
  if (input.startsWith("="))
    throw new Error(
      "Informe o valor observado deste indicador. Lançamentos não aceitam fórmulas de planilha.",
    );
  const parsed = parseInput(input, indicator.unit);
  if (!parsed) return null;
  return {
    indicator_id: indicator.id,
    month,
    num_value: "num" in parsed ? parsed.num : null,
    text_value: "text" in parsed ? parsed.text : null,
  };
}
