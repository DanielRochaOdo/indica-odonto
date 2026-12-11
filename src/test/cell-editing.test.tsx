import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Indicator } from "@/lib/data";
import { Route } from "@/routes/_authenticated/index";

const { upsert, remove, eq } = vi.hoisted(() => ({
  upsert: vi.fn(),
  remove: vi.fn(),
  eq: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ upsert, delete: remove }) },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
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
  sheet_row: null,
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
  total_formula: null,
};

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["all"], {
    indicators: [indicator, { ...indicator, id: "second", position: 1, name: "Segundo indicador" }],
    periods: [{ month, sheet_col: null }],
    cells: [{ indicator_id: "first", month, num_value: 0.0366, formula: null, text_value: null }],
  });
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
      formula: null,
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
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "=1/100" } });
    fireEvent.blur(screen.getByRole("textbox"));
    await waitFor(() =>
      expect(upsert).toHaveBeenCalledWith({
        indicator_id: "second",
        month,
        formula: "=1/100",
        num_value: null,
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
