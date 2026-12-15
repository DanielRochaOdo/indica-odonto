import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadIndicatorNote, loadIndicatorNotePresence, saveIndicatorNote, type IndicatorNote } from "@/lib/indicator-notes";

const db = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  single: vi.fn(),
  maybeSingle: vi.fn(),
  order: vi.fn(),
  range: vi.fn(),
  abortSignal: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
const note: IndicatorNote = {
  indicator_id: "indicator",
  month: "2026-11-01",
  content: "Informação existente",
  created_at: "2026-12-14T12:00:00+00:00",
  updated_at: "2026-12-14T12:00:00+00:00",
};
beforeEach(() => {
  vi.resetAllMocks();
  for (const name of ["from", "select", "eq", "insert", "update", "delete", "order", "abortSignal"] as const)
    db[name].mockReturnValue(db);
  db.single.mockResolvedValue({ data: note, error: null });
  db.maybeSingle.mockResolvedValue({ data: note, error: null });
});

describe("Information persistence by indicator and month", () => {
  it("loads markers beyond the first page and exposes a failed page instead of partial results", async () => {
    const page = Array.from({ length: 1000 }, (_, n) => ({ indicator_id: `id-${n}`, month: note.month }));
    const last = { indicator_id: "last", month: note.month };
    db.range.mockResolvedValueOnce({ data: page, error: null }).mockResolvedValueOnce({ data: [last], error: null });
    expect(await loadIndicatorNotePresence()).toHaveLength(1001);
    expect(db.select).toHaveBeenCalledWith("indicator_id,month");
    expect(db.range).toHaveBeenLastCalledWith(1000, 1999);
    db.range.mockResolvedValueOnce({ data: page, error: null }).mockResolvedValueOnce({ data: null, error: { message: "Conexão perdida" } });
    await expect(loadIndicatorNotePresence()).rejects.toThrow(/registro 1000: Conexão perdida/);
  });
  it("loads exactly the chosen indicator and month and distinguishes an absent note", async () => {
    const signal = new AbortController().signal;
    expect(await loadIndicatorNote(note.indicator_id, note.month, signal)).toEqual(note);
    expect(db.abortSignal).toHaveBeenCalledWith(signal);
    expect(db.from).toHaveBeenCalledWith("indicator_notes");
    expect(db.eq).toHaveBeenCalledWith("indicator_id", note.indicator_id);
    expect(db.eq).toHaveBeenCalledWith("month", note.month);
    db.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    expect(await loadIndicatorNote(note.indicator_id, note.month)).toBeNull();
  });
  it("preserves failed-read context instead of treating it as an empty note", async () => {
    const failure = { code: "42501", message: "Acesso negado" };
    db.maybeSingle.mockResolvedValue({ data: null, error: failure });
    await expect(loadIndicatorNote(note.indicator_id, note.month)).rejects.toMatchObject({
      cause: failure,
    });
  });
  it("creates a note without writing a measurement or a business rule", async () => {
    await saveIndicatorNote(note.indicator_id, note.month, null, "  Justificativa\nDetalhes  ");
    expect(db.from).toHaveBeenCalledWith("indicator_notes");
    expect(db.insert).toHaveBeenCalledWith({
      indicator_id: note.indicator_id,
      month: note.month,
      content: "Justificativa\nDetalhes",
    });
    expect(db.update).not.toHaveBeenCalled();
  });
  it("updates only the version originally loaded for the correct month", async () => {
    const updated = { ...note, content: "Revisada", updated_at: "2026-12-14T13:00:00+00:00" };
    db.maybeSingle.mockResolvedValueOnce({ data: updated, error: null });
    expect(await saveIndicatorNote(note.indicator_id, note.month, note, "Revisada")).toEqual(
      updated,
    );
    expect(db.update).toHaveBeenCalledWith({ content: "Revisada" });
    expect(db.eq).toHaveBeenCalledWith("indicator_id", note.indicator_id);
    expect(db.eq).toHaveBeenCalledWith("month", note.month);
    expect(db.eq).toHaveBeenCalledWith("updated_at", note.updated_at);
  });
  it.each(["Texto alterado", ""])(
    "rejects concurrent changes before editing or clearing (%s)",
    async (value) => {
      db.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
      await expect(saveIndicatorNote(note.indicator_id, note.month, note, value)).rejects.toThrow(
        /alteradas por outra pessoa/,
      );
    },
  );
  it("does not overwrite a note another person created while the modal was open", async () => {
    const failure = { code: "23505", message: "duplicate key" };
    db.single.mockResolvedValueOnce({ data: null, error: failure });
    await expect(
      saveIndicatorNote(note.indicator_id, note.month, null, "Nova informação"),
    ).rejects.toMatchObject({
      message: expect.stringContaining("alteradas por outra pessoa"),
      cause: failure,
    });
    expect(db.update).not.toHaveBeenCalled();
  });
  it("clears an existing note explicitly and does not write untouched content", async () => {
    expect(await saveIndicatorNote(note.indicator_id, note.month, note, "")).toBeNull();
    expect(db.delete).toHaveBeenCalledOnce();
    db.from.mockClear();
    expect(await saveIndicatorNote(note.indicator_id, note.month, null, "   ")).toBeNull();
    expect(await saveIndicatorNote(note.indicator_id, note.month, note, note.content)).toEqual(
      note,
    );
    expect(db.from).not.toHaveBeenCalled();
  });
  it("rejects a note loaded for a different month before making a write", async () => {
    await expect(saveIndicatorNote(note.indicator_id, "2026-12-01", note, "Texto")).rejects.toThrow(
      /não pertencem/,
    );
    expect(db.from).not.toHaveBeenCalled();
  });
});
