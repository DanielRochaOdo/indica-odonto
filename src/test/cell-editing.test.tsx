import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Measurement, Indicator, IndicatorRule, IndicatorValueOverride } from "@/lib/indicators";
import { manualValue, rule, source } from "./indicator-fixtures";
import { Route } from "@/routes/_authenticated/index";
import * as formatting from "@/lib/format";
import { loadIndicatorNotePresence } from "@/lib/indicator-notes";
import { loadIndicatorProjectPresence } from "@/lib/sprintart.functions";

const { upsert, remove, eq, loadAll, loadOverrideEditor } = vi.hoisted(() => ({
  upsert: vi.fn(),
  remove: vi.fn(),
  eq: vi.fn(),
  loadAll: vi.fn(),
  loadOverrideEditor: vi.fn(),
}));
vi.mock("@/lib/data", () => ({ loadAll, loadGoals: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/indicator-overrides", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/indicator-overrides")>(), loadOverrideEditor,
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ upsert, delete: remove }) },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/indicator-notes", () => ({
  loadIndicatorNotePresence: vi.fn().mockResolvedValue([]),
  loadIndicatorNote: vi.fn().mockResolvedValue(null),
  saveIndicatorNote: vi.fn(),
}));
vi.mock("@/lib/sprintart.functions", () => ({
  loadIndicatorProjectPresence: vi.fn().mockResolvedValue({ status: "ready", targets: [] }),
  loadIndicatorProjectContext: vi.fn().mockResolvedValue({
    token: "signed-context", sprintartUrl: "https://sprintart.example.test", projects: [],
    origin: { indicatorName: "Primeiro indicador", displayValue: "3,66%", periodLabel: "nov/26" },
  }),
}));
// jsdom has no layout; give the real chart a fixed container size for rendering.
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <actual.ResponsiveContainer width={600} height={240}>
        {children as React.ReactElement}
      </actual.ResponsiveContainer>
    ),
  };
});

const month = "2026-11-01";
const indicator: Indicator = {
  id: "first",
  position: 0,
  kind: "indicator",
  name: "Primeiro indicador",
  sector: "Teste",
  grp: null,
  bold: true,
  indent: 0,
  unit: "percentual",
  decimals: 2,
  companies: ["Odontoart"],
  rmr: false,
  rid: true,
  rgr: false,
};

function setup(
  measurements: Measurement[] = [
    { indicator_id: "first", month, num_value: 0.0366, text_value: null },
  ],
  rules: IndicatorRule[] = [],
  extraIndicators: Indicator[] = [],
  overrides: IndicatorValueOverride[] = [],
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const data = {
    indicators: [
      indicator,
      { ...indicator, id: "second", position: 1, name: "Segundo indicador" },
      ...extraIndicators,
    ],
    periods: [{ month }],
    measurements,
    rules,
    overrides,
  };
  loadAll.mockResolvedValue(data);
  loadOverrideEditor.mockImplementation(async (id: string, period: string) => ({
    indicator: data.indicators.find((item) => item.id === id),
    initial: data.overrides.find((item) => item.indicator_id === id && item.month === period) ?? null,
  }));
  client.setQueryData(["all"], data);
  client.setQueryData(["goals"], []);
  vi.spyOn(client, "invalidateQueries").mockResolvedValue();
  const Dashboard = Route.options.component as React.ComponentType;
  render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  );
  const firstRow = screen.getByRole("row", { name: /Primeiro indicador/ });
  const secondRow = screen.getByRole("row", { name: /Segundo indicador/ });
  return {
    client,
    firstRow,
    secondRow,
    firstCell: within(firstRow).getAllByRole("cell")[1]!,
    secondCell: within(secondRow).getAllByRole("cell")[1]!,
  };
}

// A real double-click sends two click events before dblclick.
function doubleClick(cell: HTMLElement) {
  fireEvent.click(cell, { detail: 1 });
  fireEvent.click(cell, { detail: 2 });
  fireEvent.doubleClick(cell, { detail: 2 });
}

beforeEach(() => {
  vi.mocked(loadIndicatorNotePresence).mockResolvedValue([]);
  vi.mocked(loadIndicatorProjectPresence).mockResolvedValue({ status: "ready", targets: [] });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  upsert.mockResolvedValue({ error: null });
  remove.mockReturnValue({ eq });
  eq.mockReturnValue({
    eq,
    then: (resolve: (result: { error: null }) => void) => resolve({ error: null }),
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("Editing dashboard cells", () => {
  it("opens the manual editor on an unselected row without rendering unrelated values or reloading the panel", async () => {
    const { secondCell, secondRow, firstCell } = setup([
      { indicator_id: "first", month, num_value: 0.0366, text_value: null },
      { indicator_id: "unrelated", month, num_value: 9876, text_value: null },
    ], [rule("second", source("first"))], [{ ...indicator, id: "unrelated", name: "Sem alteração", position: 3 }]);
    await waitFor(() => expect(within(firstCell).getByRole("button", { name: /Projetos de/ })).toHaveAttribute("title", "Criar projeto ou consultar projetos vinculados"));
    const formatValue = vi.spyOn(formatting, "formatValue");
    loadOverrideEditor.mockReturnValue(new Promise(() => {}));
    loadAll.mockClear();
    doubleClick(secondCell);
    expect(screen.getByRole("dialog")).toHaveTextContent("Valor manual · Segundo indicador");
    expect(secondRow).toHaveAttribute("aria-selected", "true");
    expect(loadAll).not.toHaveBeenCalled();
    expect(loadOverrideEditor).toHaveBeenCalledExactlyOnceWith("second", month, expect.any(AbortSignal));
    expect(formatValue.mock.calls.some(([value]) => value === 9876)).toBe(false);
    formatValue.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(formatValue).not.toHaveBeenCalled();
  });
  it("highlights persisted notes and projects only on their indicator/month and clears removed notes", async () => {
    vi.mocked(loadIndicatorNotePresence).mockResolvedValue([{ indicator_id: "second", month }]);
    vi.mocked(loadIndicatorProjectPresence).mockResolvedValue({ status: "ready", targets: [{ indicatorId: "first", month }] });
    const { firstCell, secondCell, client } = setup();
    const firstProject = within(firstCell).getByRole("button", { name: /Projetos de/ });
    const secondProject = within(secondCell).getByRole("button", { name: /Projetos de/ });
    const firstNote = within(firstCell).getByRole("button", { name: /Informações de/ });
    const secondNote = within(secondCell).getByRole("button", { name: /Informações de/ });
    await waitFor(() => {
      expect(firstProject).toHaveClass("text-orange-600");
      expect(secondNote).toHaveClass("text-orange-600");
    });
    expect(secondProject).not.toHaveClass("text-orange-600");
    expect(firstNote).not.toHaveClass("text-orange-600");
    vi.mocked(loadIndicatorNotePresence).mockResolvedValue([]);
    await act(async () => { await client.refetchQueries({ queryKey: ["indicator-note-presence"] }); });
    await waitFor(() => expect(secondNote).not.toHaveClass("text-orange-600"));
    expect(firstProject).toHaveClass("text-orange-600");
  });
  it("exposes failed marker refreshes without leaving a stale project highlight", async () => {
    vi.mocked(loadIndicatorProjectPresence).mockResolvedValue({ status: "ready", targets: [{ indicatorId: "first", month }] });
    const { firstCell, client } = setup();
    const button = within(firstCell).getByRole("button", { name: /Projetos de/ });
    await waitFor(() => expect(button).toHaveClass("text-orange-600"));
    vi.mocked(loadIndicatorProjectPresence).mockRejectedValue(new Error("Sprint Art indisponível"));
    await act(async () => { await client.refetchQueries({ queryKey: ["indicator-project-presence"] }); });
    expect(await screen.findByRole("alert")).toHaveTextContent("Sprint Art indisponível");
    expect(button).not.toHaveClass("text-orange-600");
    expect(button).toHaveAttribute("title", expect.stringContaining("ainda não foi confirmada"));
  });
  it("opens projects without rendering the grid, and shows the created project link in the panel", async () => {
    const formatValue = vi.spyOn(formatting, "formatValue");
    const { firstCell, secondCell, secondRow } = setup();
    await waitFor(() => expect(within(firstCell).getByRole("button", { name: /Projetos de/ })).toHaveAttribute("title", "Criar projeto ou consultar projetos vinculados"));
    fireEvent.click(secondCell);
    formatValue.mockClear();
    doubleClick(within(firstCell).getByRole("button", { name: "Projetos de Primeiro indicador em nov/26" }));
    const frame = await screen.findByTitle("Criar projeto no Sprint Art") as HTMLIFrameElement;
    expect(screen.getByRole("dialog")).toHaveTextContent("Primeiro indicador · 3,66% | nov/26");
    expect(frame.src).not.toContain("signed-context");
    const channel = new URL(frame.src).searchParams.get("channel");
    const project = { id: "00000000-0000-4000-8000-000000000001", titulo: "Projeto vinculado", status: "Planejamento", created_at: "2026-12-14T12:00:00Z" };
    act(() => window.dispatchEvent(new MessageEvent("message", { source: frame.contentWindow, origin: "https://untrusted.example.test", data: { version: 1, channel, type: "created", project } })));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    act(() => window.dispatchEvent(new MessageEvent("message", { source: frame.contentWindow, origin: "https://sprintart.example.test", data: { version: 1, channel, type: "created", project } })));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Projeto vinculado" })).toHaveAttribute("href", `https://sprintart.example.test/projetos?project=${project.id}`);
    expect(formatValue).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
    expect(secondRow).toHaveAttribute("aria-selected", "true");
  });
  it("opens and closes monthly information without rendering the grid again or writing data", async () => {
    const formatValue = vi.spyOn(formatting, "formatValue");
    const { firstCell, secondCell, secondRow } = setup();
    await waitFor(() => expect(within(firstCell).getByRole("button", { name: /Informações de/ })).toHaveAttribute("title", "Adicionar ou editar informações do período"));
    fireEvent.click(secondCell);
    expect(secondRow).toHaveAttribute("aria-selected", "true");
    formatValue.mockClear();
    const information = within(firstCell).getByRole("button", {
      name: "Informações de Primeiro indicador em nov/26",
    });
    doubleClick(information);
    expect(await screen.findByRole("dialog")).toHaveTextContent("Informações · Primeiro indicador");
    expect(
      await screen.findByRole("textbox", { name: "Informações do período" }),
    ).toBeInTheDocument();
    expect(within(firstCell).queryByRole("textbox")).not.toBeInTheDocument();
    expect(upsert).not.toHaveBeenCalled();
    expect(formatValue).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(formatValue).not.toHaveBeenCalled();
    expect(secondRow).toHaveAttribute("aria-selected", "true");
  });

  it("opens an explicit monthly manual value editor while preserving the automatic rule", async () => {
    const { secondCell } = setup(undefined, [
      rule("second", {
        type: "operation",
        operator: "multiply",
        left: source("first"),
        right: { type: "constant", value: 2 },
      }),
    ]);
    expect(secondCell).toHaveTextContent("7,32%");
    doubleClick(secondCell);
    expect(await screen.findByRole("textbox")).toHaveValue("7,32");
    const description = within(screen.getByRole("dialog")).getByText(/Primeiro indicador \(nov\/26\).*multiplicado por/);
    expect(description).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Fórmula:|=[A-Z]\d+/);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("allows an explicit manual value when source data is pending, with the diagnosis preserved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { secondCell } = setup(
      undefined,
      [
        rule("second", {
          type: "operation",
          operator: "divide",
          left: source("first"),
          right: source("base"),
        }),
      ],
      [{ ...indicator, id: "base", name: "Base ativa Orto" }],
    );
    expect(secondCell).toHaveTextContent("Aguardando dados");
    expect(secondCell).toHaveTextContent("Base ativa Orto (nov/26)");
    expect(secondCell).not.toHaveTextContent("Erro no cálculo");
    doubleClick(secondCell);
    expect(await screen.findByRole("textbox")).toHaveValue("");
    expect(screen.getByRole("dialog")).toHaveTextContent("Base ativa Orto (nov/26)");
    expect(upsert).not.toHaveBeenCalled();
  });
  it("opens the manual editor from Revisar apuração when the month has no configured rule", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { secondCell } = setup(undefined, [rule("second", source("first"), "monthly", "2026-12-01")]);
    doubleClick(within(secondCell).getByText("Revisar apuração"));
    expect(await screen.findByRole("textbox")).toHaveValue("");
    expect(screen.getByRole("dialog")).toHaveTextContent("ainda não foi definida para este mês");
    expect(upsert).not.toHaveBeenCalled();
  });
  it("identifies a persisted manual value and opens it from its marker", async () => {
    const { firstRow } = setup(undefined, [], [], [manualValue("first", 0.125, month)]);
    expect(firstRow).toHaveTextContent("12,50%");
    const marker = within(firstRow).getByRole("button", { name: "Manual" });
    fireEvent.click(firstRow);
    expect(screen.getAllByText("Manual")).toHaveLength(2);
    fireEvent.click(marker);
    expect(await screen.findByRole("textbox")).toHaveValue("12,5");
    expect(screen.getByRole("button", { name: "Usar cálculo automático" })).toBeEnabled();
    expect(upsert).not.toHaveBeenCalled();
  });
  it("preserves the draft and exposes the cause when persistence fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = { message: "Acesso negado", code: "42501" };
    upsert.mockResolvedValueOnce({ error: failure });
    const { secondCell } = setup();
    doubleClick(secondCell);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "12,5" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    await waitFor(() =>
      expect(within(secondCell).getByRole("alert")).toHaveTextContent("Acesso negado"),
    );
    expect(screen.getByRole("textbox")).toHaveValue("12,5");
    expect(screen.getByRole("textbox")).toBeEnabled();
    expect(log).toHaveBeenCalledWith(
      "[Indicadores] Erro ao salvar valor",
      expect.objectContaining({ indicatorId: "second", month, error: failure }),
    );
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("textbox")).not.toBeInTheDocument());
    expect(upsert).toHaveBeenCalledTimes(2);
  });

  it("rejects a spreadsheet formula and lets the user enter a source value", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { secondCell } = setup();
    doubleClick(secondCell);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "=1/0" } });
    fireEvent.blur(screen.getByRole("textbox"));
    await waitFor(() =>
      expect(within(secondCell).getByRole("alert")).toHaveTextContent(
        "Lançamentos não aceitam fórmulas",
      ),
    );
    expect(upsert).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toHaveValue("=1/0");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "50" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(1));
  });

  it("shows an actionable calculation diagnosis instead of a spreadsheet error string", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { firstCell } = setup([
      { indicator_id: "first", month, num_value: null, text_value: "#DIV/0!" },
    ]);
    expect(firstCell).toHaveTextContent("Revisar dados");
    expect(firstCell).toHaveTextContent("O registro de origem contém um erro importado");
    expect(firstCell).not.toHaveTextContent("#DIV/0!");
    const disclosure = within(firstCell).getByText("Revisar dados");
    expect(disclosure.tagName).toBe("SUMMARY");
    expect(disclosure).toHaveAttribute("aria-label", expect.stringContaining("Primeiro indicador"));
    expect(screen.getByRole("alert")).toHaveTextContent("1 apuração(ões)");
    expect(log).toHaveBeenCalledWith(
      "[Indicadores] Falha na apuração",
      expect.objectContaining({ error: expect.objectContaining({ code: "source_error" }) }),
    );
    doubleClick(disclosure);
    expect(within(firstCell).getByRole("textbox")).toHaveValue("#DIV/0!");
  });

  it("exposes a failed goals refresh instead of showing cached goals as current", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = setup();
    act(() => {
      client
        .getQueryCache()
        .find({ queryKey: ["goals"] })!
        .setState({ status: "error", error: new Error("Falha de conexão com metas") });
    });
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Erro ao carregar metas: Falha de conexão com metas",
      ),
    );
    expect(screen.queryByRole("region", { name: "Tabela de indicadores" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeInTheDocument();
  });
  it("selects a value on the first click and keeps that selection through a double-click", () => {
    const { secondCell } = setup();
    const summary = screen.getByRole("region", { name: "Resumo do indicador" });
    expect(within(summary).getByRole("button", { name: "Ver gráfico" })).toBeDisabled();
    fireEvent.click(secondCell, { detail: 1 });
    expect(within(summary).getByRole("heading")).toHaveTextContent("Segundo indicador");
    expect(within(summary).getByRole("button", { name: "Ver gráfico" })).toBeEnabled();
    fireEvent.click(secondCell, { detail: 2 });
    fireEvent.doubleClick(secondCell);
    expect(within(secondCell).getByRole("textbox")).toHaveFocus();
    expect(within(summary).getByRole("heading")).toHaveTextContent("Segundo indicador");
  });

  it("selects the edited indicator without resetting the draft on input clicks", () => {
    const { firstRow, secondCell } = setup();
    fireEvent.click(within(firstRow).getByText("Primeiro indicador"));
    doubleClick(secondCell);
    const input = within(secondCell).getByRole("textbox");
    fireEvent.change(input, { target: { value: "0,13" } });
    doubleClick(input);
    expect(input).toHaveValue("0,13");
    expect(
      within(screen.getByRole("region", { name: "Resumo do indicador" })).getByRole("heading"),
    ).toHaveTextContent("Segundo indicador");
  });

  it("opens the chart after selecting a value and keeps it open when selecting another row", () => {
    const { firstCell, secondCell, firstRow, secondRow } = setup();
    fireEvent.click(firstCell);
    expect(firstRow).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "Ver gráfico" }));
    expect(screen.getByRole("button", { name: "Ocultar gráfico" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(document.getElementById("indicator-analysis")).toBeInTheDocument();
    fireEvent.click(secondCell);
    expect(firstRow).toHaveAttribute("aria-selected", "false");
    expect(secondRow).toHaveAttribute("aria-selected", "true");
    expect(
      within(screen.getByRole("region", { name: "Resumo do indicador" })).getByRole("heading"),
    ).toHaveTextContent("Segundo indicador");
    expect(screen.getByRole("button", { name: "Ocultar gráfico" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    doubleClick(secondCell);
    expect(within(secondCell).getByRole("textbox")).toHaveFocus();
    expect(document.getElementById("indicator-analysis")).toBeInTheDocument();
  });

  it("keeps the indicator selected when its name is clicked repeatedly", () => {
    const { firstRow } = setup();
    const name = within(firstRow).getByText("Primeiro indicador");
    doubleClick(name);
    expect(firstRow).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Ver gráfico" })).toBeEnabled();
  });

  it("saves Enter once to the intended indicator and month", async () => {
    const { secondCell } = setup();
    doubleClick(secondCell);
    const input = within(secondCell).getByRole("textbox");
    fireEvent.change(input, { target: { value: "0,13" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(1));
    expect(upsert).toHaveBeenCalledWith({
      indicator_id: "second",
      month,
      num_value: 0.0013,
      text_value: null,
    });
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("cancels with Escape without saving on blur", async () => {
    const { firstCell } = setup();
    doubleClick(firstCell);
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "9,99" } });
    await act(async () => {
      fireEvent.keyDown(input, { key: "Escape" });
      fireEvent.blur(input);
    });
    expect(upsert).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(firstCell).toHaveTextContent("3,66%");
  });

  it("does not save or delete cells opened and closed without changes", async () => {
    const { firstCell, secondCell } = setup();
    doubleClick(firstCell);
    await act(async () => {
      fireEvent.blur(screen.getByRole("textbox"));
    });
    doubleClick(secondCell);
    await act(async () => {
      fireEvent.blur(screen.getByRole("textbox"));
    });
    expect(upsert).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("saves a changed value on blur and still allows intentional clearing", async () => {
    const { firstCell, secondCell } = setup();
    doubleClick(secondCell);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "1" } });
    fireEvent.blur(screen.getByRole("textbox"));
    await waitFor(() =>
      expect(upsert).toHaveBeenCalledWith({
        indicator_id: "second",
        month,
        num_value: 0.01,
        text_value: null,
      }),
    );
    doubleClick(firstCell);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "" } });
    fireEvent.blur(screen.getByRole("textbox"));
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
    expect(eq).toHaveBeenCalledWith("indicator_id", "first");
    expect(eq).toHaveBeenCalledWith("month", month);
  });
});
