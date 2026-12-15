import { supabase } from "@/integrations/supabase/client";
import type { Measurement, Indicator, IndicatorData, IndicatorRule, IndicatorValueOverride, Period } from "./indicators";
import { overrideColumns, overrideSchema } from "./indicator-overrides";
import { ruleSchema } from "./indicator-rules";
import { validateGoal, type Goal } from "./goals";
import { errorMessage } from "./errors";

/** Stable ordering is required so pagination cannot skip records with the same indicator. */
export async function loadRows<T>(
  table: "indicators" | "periods" | "indicator_measurements" | "indicator_rules" | "goals" | "indicator_notes" | "indicator_value_overrides",
  order: string[],
  columns: string,
  client: typeof supabase = supabase,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let query = client.from(table).select(columns);
    for (const column of order) query = query.order(column);
    const { data, error } = await query.range(from, from + 999);
    if (error)
      throw new Error(
        "Falha ao carregar " + table + " a partir do registro " + from + ": " + error.message,
        { cause: error },
      );
    if (!data)
      throw new Error(
        "Resposta sem dados ao carregar " + table + " a partir do registro " + from + ".",
      );
    out.push(...(data as unknown as T[]));
    if (data.length < 1000) break;
  }
  return out;
}

export function loadAll(): Promise<IndicatorData> {
  return loadIndicatorData(supabase);
}

export async function loadIndicatorData(client: typeof supabase): Promise<IndicatorData> {
  const [indicators, periods, measurements, storedRules, storedOverrides] = await Promise.all([
    loadRows<Indicator>(
      "indicators",
      ["position", "id"],
      "id,position,kind,name,sector,grp,bold,indent,unit,decimals,companies,rmr,rid,rgr",
      client,
    ),
    loadRows<Period>("periods", ["month"], "month", client),
    loadRows<Measurement>(
      "indicator_measurements",
      ["indicator_id", "month"],
      "indicator_id,month,num_value,text_value",
      client,
    ),
    loadRows<IndicatorRule>(
      "indicator_rules",
      ["indicator_id", "cadence", "period"],
      "indicator_id,cadence,period,expression",
      client,
    ),
    loadRows<IndicatorValueOverride>("indicator_value_overrides", ["indicator_id", "month"], overrideColumns, client),
  ]);
  const rules = storedRules.map((rule) => {
    const parsed = ruleSchema.safeParse(rule);
    if (!parsed.success)
      throw new Error("Apuração inválida no cadastro do indicador " + rule.indicator_id + ".", {
        cause: parsed.error,
      });
    return parsed.data;
  });
  const overrides = storedOverrides.map((row) => {
    const parsed = overrideSchema.safeParse(row);
    if (!parsed.success) throw new Error(`Valor manual inválido no indicador ${row.indicator_id}, período ${row.month}.`, { cause: parsed.error });
    return parsed.data;
  });
  return { indicators, periods, measurements, rules, overrides };
}

export async function loadGoals(): Promise<Goal[]> {
  const goals = await loadRows<Goal>("goals", ["indicator_id", "id"], "*");
  for (const goal of goals) {
    try {
      validateGoal(goal);
    } catch (error) {
      throw new Error(
        `Meta inválida: ${goal.id}. Indicador: ${goal.indicator_id}. ${errorMessage(error)}`,
        { cause: error },
      );
    }
  }
  return goals;
}
