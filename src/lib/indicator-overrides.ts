import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { Indicator, IndicatorValueOverride } from "./indicators";
import { parseInput } from "./format";
import { errorMessage } from "./errors";
import { spreadsheetError } from "./calculation-errors";

export const overrideSchema = z.object({
  indicator_id: z.string().uuid(), month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/),
  num_value: z.number().finite().nullable(), text_value: z.string().trim().min(1).nullable(),
  created_at: z.string().datetime({ offset: true }), updated_at: z.string().datetime({ offset: true }),
  created_by: z.string().uuid(), updated_by: z.string().uuid(),
}).refine((row) => (row.num_value !== null) !== (row.text_value !== null), "Informe somente número ou texto.")
  .refine((row) => row.text_value === null || (!row.text_value.startsWith("=") && !spreadsheetError(row.text_value)), "Valor manual inválido.");

export const overrideColumns = "indicator_id,month,num_value,text_value,created_at,updated_at,created_by,updated_by";
const conflict = "O valor manual foi alterado por outra pessoa. Seu preenchimento foi mantido. Copie-o e reabra a edição para conferir a versão atual.";

/** null is an explicit request to restore the automatic result, never a failed/empty read. */
export async function saveIndicatorOverride(
  indicator: Indicator, month: string, initial: IndicatorValueOverride | null, text: string | null,
): Promise<IndicatorValueOverride | null> {
  if (initial && (initial.indicator_id !== indicator.id || initial.month !== month))
    throw new Error("O valor manual carregado pertence a outro indicador ou mês.");
  if (text === null && !initial) throw new Error("Não há valor manual para remover neste mês.");
  if (text?.trim().startsWith("=")) throw new Error("Informe um valor manual, sem fórmula de planilha.");
  const parsed = text === null ? null : parseInput(text, indicator.unit);
  if (text !== null && !parsed) throw new Error("Informe o valor manual antes de salvar.");
  const value = parsed ? { num_value: "num" in parsed ? parsed.num : null, text_value: "text" in parsed ? parsed.text : null } : null;
  if (!initial) {
    if (!value) throw new Error("Valor manual não informado.");
    const { data, error } = await supabase.from("indicator_value_overrides")
      .insert({ indicator_id: indicator.id, month, ...value }).select(overrideColumns).single();
    if (error) throw new Error(error.code === "23505" ? conflict : "Não foi possível salvar o valor manual: " + errorMessage(error), { cause: error });
    if (!data) throw new Error("O banco não confirmou a criação do valor manual.");
    return overrideSchema.parse(data);
  }
  const operation = value ? supabase.from("indicator_value_overrides").update(value) : supabase.from("indicator_value_overrides").delete();
  const { data, error } = await operation.eq("indicator_id", indicator.id).eq("month", month)
    .eq("updated_at", initial.updated_at).select(overrideColumns).maybeSingle();
  if (error) throw new Error("Não foi possível alterar o valor manual: " + errorMessage(error), { cause: error });
  if (!data) throw new Error(conflict);
  return value ? overrideSchema.parse(data) : null;
}
