import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { IndicatorOverrideDialog } from "@/components/IndicatorOverrideDialog";
import { dataset, manualValue, measurement } from "./indicator-fixtures";

const api = vi.hoisted(() => ({ loadOverrideEditor: vi.fn(), saveIndicatorOverride: vi.fn() }));
vi.mock("@/lib/indicator-overrides", () => api);
const month = "2026-01-01";
const data = dataset([measurement("a", 10), measurement("b", 0)]);
const indicator = data.indicators[2]!;
function setup(cached = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (cached) client.setQueryData(["indicator-override-editor", indicator.id, month], { indicator, initial: manualValue(indicator.id, 0.9) });
  const invalidate = vi.spyOn(client, "invalidateQueries").mockResolvedValue();
  const close = vi.fn();
  render(<QueryClientProvider client={client}><IndicatorOverrideDialog indicator={indicator} month={month} data={data} onClose={close} /></QueryClientProvider>);
  return { close, invalidate };
}
beforeEach(() => { api.loadOverrideEditor.mockResolvedValue({ indicator, initial: null }); api.saveIndicatorOverride.mockResolvedValue(manualValue(indicator.id, 0.25)); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.resetAllMocks(); });

it("opens immediately while loading and permits cancel without any write", async () => {
  api.loadOverrideEditor.mockImplementation((_id, _month, signal: AbortSignal) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason))));
  const { close } = setup();
  expect(screen.getByRole("dialog")).toHaveTextContent("Substitui o cálculo somente neste mês");
  expect(screen.getByRole("status")).toHaveTextContent("Conferindo");
  fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
  expect(close).toHaveBeenCalledOnce();
  expect(api.saveIndicatorOverride).not.toHaveBeenCalled();
});
it("requires the explicit save button, preserving the original diagnosis", async () => {
  const { close, invalidate } = setup();
  const input = await screen.findByRole("textbox");
  expect(screen.getByRole("dialog")).toHaveTextContent("base");
  fireEvent.change(input, { target: { value: "25%" } });
  fireEvent.blur(input);
  expect(api.saveIndicatorOverride).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Salvar valor manual" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(api.saveIndicatorOverride).toHaveBeenCalledExactlyOnceWith(indicator, month, null, "25%");
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["all"] });
});
it("retains the draft and exposes a save failure, blocking close only while saving", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  let reject!: (error: Error) => void;
  api.saveIndicatorOverride.mockImplementation(() => new Promise((_resolve, fail) => { reject = fail; }));
  const { close } = setup();
  const input = await screen.findByRole("textbox");
  fireEvent.change(input, { target: { value: "25%" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar valor manual" }));
  expect(screen.getByRole("button", { name: "Fechar" })).toBeDisabled();
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(close).not.toHaveBeenCalled();
  await act(async () => reject(new Error("Valor alterado por outra pessoa.")));
  expect(screen.getByRole("alert")).toHaveTextContent("outra pessoa");
  expect(input).toHaveValue("25%");
  expect(input).toBeEnabled();
  expect(close).not.toHaveBeenCalled();
});
it("restores automatic calculation only through its explicit button", async () => {
  const initial = manualValue(indicator.id, 0.125);
  api.loadOverrideEditor.mockResolvedValue({ indicator, initial });
  const { close } = setup();
  expect(await screen.findByRole("textbox")).toHaveValue("12,5");
  expect(api.saveIndicatorOverride).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Usar cálculo automático" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(api.saveIndicatorOverride).toHaveBeenCalledExactlyOnceWith(indicator, month, initial, null);
});
it("does not show cached values after a failed fresh read", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  api.loadOverrideEditor.mockRejectedValue(new Error("Não foi possível consultar os valores manuais."));
  setup(true);
  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível consultar");
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(api.saveIndicatorOverride).not.toHaveBeenCalled();
});

it("loads the current manual version even when a cached version exists", async () => {
  const current = manualValue(indicator.id, 0.35);
  api.loadOverrideEditor.mockResolvedValue({ indicator, initial: current });
  setup(true);
  expect(await screen.findByRole("textbox")).toHaveValue("35");
  fireEvent.click(screen.getByRole("button", { name: "Salvar valor manual" }));
  await waitFor(() => expect(api.saveIndicatorOverride).toHaveBeenCalledWith(indicator, month, current, "35"));
});

it("requires refreshing the panel if the unit changed before editing", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  api.loadOverrideEditor.mockResolvedValue({ indicator: { ...indicator, unit: "moeda" }, initial: null });
  setup();
  expect(await screen.findByRole("alert")).toHaveTextContent("A unidade deste indicador foi alterada");
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});

it("aborts its read when the dialog unmounts", async () => {
  let signal!: AbortSignal;
  api.loadOverrideEditor.mockImplementation((_id, _month, requestSignal: AbortSignal) => { signal = requestSignal; return new Promise(() => {}); });
  setup();
  expect(signal.aborted).toBe(false);
  cleanup();
  expect(signal.aborted).toBe(true);
});
