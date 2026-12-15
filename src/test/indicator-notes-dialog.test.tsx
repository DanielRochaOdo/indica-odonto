import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IndicatorNoteDialog } from "@/components/IndicatorNoteDialog";
import type { IndicatorNote } from "@/lib/indicator-notes";
import { indicator } from "./indicator-fixtures";

const api = vi.hoisted(() => ({ loadIndicatorNote: vi.fn(), saveIndicatorNote: vi.fn() }));
vi.mock("@/lib/indicator-notes", () => api);
const record = indicator("income", { name: "Receita mensal" });
const month = "2026-11-01";
const note: IndicatorNote = {
  indicator_id: record.id,
  month,
  content: "Texto salvo",
  created_at: "2026-12-14T12:00:00Z",
  updated_at: "2026-12-14T12:00:00Z",
};
function setup(cached = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (cached) client.setQueryData(["indicator-note", record.id, month], note);
  const close = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <IndicatorNoteDialog indicator={record} month={month} onClose={close} />
    </QueryClientProvider>,
  );
  return { client, close };
}
beforeEach(() => {
  api.loadIndicatorNote.mockResolvedValue(note);
  api.saveIndicatorNote.mockResolvedValue(note);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("Information modal saves only after OK", () => {
  it("loads saved information and never saves while typing, leaving the field or cancelling", async () => {
    const { close } = setup();
    const field = await screen.findByRole("textbox", { name: "Informações do período" });
    expect(field).toHaveValue(note.content);
    expect(api.loadIndicatorNote).toHaveBeenCalledWith(record.id, month);
    fireEvent.change(field, { target: { value: "Novo texto\nDetalhes" } });
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.blur(field);
    expect(api.saveIndicatorNote).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(close).toHaveBeenCalledOnce();
    expect(api.saveIndicatorNote).not.toHaveBeenCalled();
  });
  it("waits for confirmed persistence before closing and updates the cached saved version", async () => {
    let complete!: (value: IndicatorNote) => void;
    api.saveIndicatorNote.mockImplementation(
      () =>
        new Promise<IndicatorNote>((resolve) => {
          complete = resolve;
        }),
    );
    const { close, client } = setup();
    const field = await screen.findByRole("textbox", { name: "Informações do período" });
    fireEvent.change(field, { target: { value: "Revisado" } });
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(api.saveIndicatorNote).toHaveBeenCalledWith(record.id, month, note, "Revisado");
    expect(field).toBeDisabled();
    expect(screen.getByRole("button", { name: "Salvando..." })).toBeDisabled();
    expect(close).not.toHaveBeenCalled();
    const saved = { ...note, content: "Revisado", updated_at: "2026-12-14T13:00:00Z" };
    await act(async () => complete(saved));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(client.getQueryData(["indicator-note", record.id, month])).toEqual(saved);
  });
  it("keeps the draft and exposes the cause when OK cannot save", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    api.saveIndicatorNote.mockRejectedValueOnce(new Error("Acesso negado"));
    const { close } = setup();
    const field = await screen.findByRole("textbox", { name: "Informações do período" });
    fireEvent.change(field, { target: { value: "Texto que deve permanecer" } });
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Acesso negado");
    expect(field).toHaveValue("Texto que deve permanecer");
    expect(field).toBeEnabled();
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(api.saveIndicatorNote).toHaveBeenCalledTimes(2);
  });
  it("blocks editing cached content when the fresh read fails and offers an explicit retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    api.loadIndicatorNote.mockRejectedValueOnce(new Error("Falha de conexão"));
    setup(true);
    expect(await screen.findByRole("alert")).toHaveTextContent("Falha de conexão");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "OK" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByRole("textbox")).toHaveValue(note.content);
    expect(api.saveIndicatorNote).not.toHaveBeenCalled();
  });
  it("opens a confirmed missing note as empty and closes with Escape without saving", async () => {
    api.loadIndicatorNote.mockResolvedValue(null);
    const { close } = setup();
    const field = await screen.findByRole("textbox");
    expect(field).toHaveValue("");
    fireEvent.change(field, { target: { value: "Rascunho" } });
    fireEvent.keyDown(field, { key: "Escape" });
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(api.saveIndicatorNote).not.toHaveBeenCalled();
  });
});
