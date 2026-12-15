import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { errorMessage } from "./errors";
import { loadRows } from "./data";

export type IndicatorNote = Tables<"indicator_notes">;
export function loadIndicatorNotePresence() {
  return loadRows<Pick<IndicatorNote, "indicator_id" | "month">>(
    "indicator_notes", ["indicator_id", "month"], "indicator_id,month",
  );
}
const columns = "indicator_id,month,content,created_at,updated_at";
const conflictMessage =
  "As informações foram alteradas por outra pessoa. Seu texto foi mantido neste modal. Copie-o e reabra as informações para revisar a versão atual antes de salvar.";

export async function loadIndicatorNote(
  indicatorId: string,
  month: string,
  signal?: AbortSignal,
): Promise<IndicatorNote | null> {
  const query = supabase
    .from("indicator_notes")
    .select(columns)
    .eq("indicator_id", indicatorId)
    .eq("month", month);
  if (signal) query.abortSignal(signal);
  const { data, error } = await query.maybeSingle();
  if (error)
    throw new Error("Não foi possível carregar as informações: " + errorMessage(error), {
      cause: error,
    });
  return data;
}

/** A missing note is a known empty state. Failed reads must never be passed as a missing note. */
export async function saveIndicatorNote(
  indicatorId: string,
  month: string,
  initial: IndicatorNote | null,
  value: string,
): Promise<IndicatorNote | null> {
  if (initial && (initial.indicator_id !== indicatorId || initial.month !== month))
    throw new Error("As informações carregadas não pertencem ao indicador e ao mês selecionados.");
  const content = value.trim();
  if (content === (initial?.content ?? "")) return initial;

  if (!initial) {
    const { data, error } = await supabase
      .from("indicator_notes")
      .insert({ indicator_id: indicatorId, month, content })
      .select(columns)
      .single();
    if (error)
      throw new Error(
        error.code === "23505"
          ? conflictMessage
          : "Não foi possível salvar as informações: " + errorMessage(error),
        { cause: error },
      );
    if (!data) throw new Error("O banco não confirmou a criação das informações.");
    return data;
  }

  const operation = content
    ? supabase.from("indicator_notes").update({ content })
    : supabase.from("indicator_notes").delete();
  const { data, error } = await operation
    .eq("indicator_id", indicatorId)
    .eq("month", month)
    .eq("updated_at", initial.updated_at)
    .select(columns)
    .maybeSingle();
  if (error)
    throw new Error("Não foi possível salvar as informações: " + errorMessage(error), {
      cause: error,
    });
  if (!data) throw new Error(conflictMessage);
  return content ? data : null;
}
