import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RuleDialog } from "@/components/RuleDialog";
import { dataset, ratio, rule, source } from "./indicator-fixtures";

const { upsert } = vi.hoisted(() => ({ upsert: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ upsert }) } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
beforeEach(() => {
  upsert.mockResolvedValue({ error: null });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("Named business rule configuration", () => {
  it("shows a lost origin and saves only after the user supplies its business definition", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const data = dataset(
      [],
      [
        rule(
          "ratio",
          {
            type: "operation",
            operator: "divide",
            left: { type: "annual", indicatorId: "a", yearOffset: 0 },
            right: { type: "unresolved", reason: "missing_origin" },
          },
          "annual",
        ),
      ],
    );
    render(
      <RuleDialog
        indicator={data.indicators[2]!}
        data={data}
        onClose={vi.fn()}
        onChanged={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    fireEvent.change(screen.getByLabelText("Apuração"), { target: { value: "annual" } });
    const comparison = within(screen.getByRole("group", { name: "Base de comparação" }));
    expect(comparison.getByLabelText("Forma de apuração")).toHaveValue("unresolved");
    expect(comparison.getByRole("alert")).toHaveTextContent("O resultado está bloqueado");
    fireEvent.click(screen.getByRole("button", { name: "Salvar apuração" }));
    await waitFor(() =>
      expect(
        screen.getByText("Defina todas as origens e seus períodos antes de salvar a apuração."),
      ).toBeInTheDocument(),
    );
    expect(upsert).not.toHaveBeenCalled();
    fireEvent.change(comparison.getByLabelText("Forma de apuração"), {
      target: { value: "annual" },
    });
    fireEvent.change(comparison.getByLabelText("Indicador de origem"), { target: { value: "b" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar apuração" }));
    await waitFor(() =>
      expect(upsert).toHaveBeenCalledWith(
        rule(
          "ratio",
          {
            type: "operation",
            operator: "divide",
            left: { type: "annual", indicatorId: "a", yearOffset: 0 },
            right: { type: "annual", indicatorId: "b", yearOffset: 0 },
          },
          "annual",
        ),
      ),
    );
  });

  it("starts a dated exception from the effective relationship without changing it to manual entry", async () => {
    const data = dataset();
    render(
      <RuleDialog
        indicator={data.indicators[2]!}
        data={data}
        onClose={vi.fn()}
        onChanged={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    fireEvent.change(screen.getByLabelText("Vigência"), { target: { value: "2026-01-01" } });
    expect(
      within(screen.getByRole("group", { name: "Valor apurado" })).getByLabelText(
        "Indicador de origem",
      ),
    ).toHaveValue("a");
    expect(
      within(screen.getByRole("group", { name: "Base de comparação" })).getByLabelText(
        "Indicador de origem",
      ),
    ).toHaveValue("b");
    fireEvent.click(screen.getByRole("button", { name: "Salvar apuração" }));
    await waitFor(() =>
      expect(upsert).toHaveBeenCalledWith(rule("ratio", ratio(), "monthly", "2026-01-01")),
    );
  });
  it("saves relationships selected by name without accepting cell coordinates", async () => {
    const data = dataset([], []);
    const changed = vi.fn().mockResolvedValue(undefined),
      closed = vi.fn();
    render(
      <RuleDialog
        indicator={data.indicators[2]!}
        data={data}
        onClose={closed}
        onChanged={changed}
      />,
    );
    fireEvent.change(screen.getByLabelText("Forma de apuração"), { target: { value: "divide" } });
    fireEvent.change(
      within(screen.getByRole("group", { name: "Valor apurado" })).getByLabelText(
        "Indicador de origem",
      ),
      { target: { value: "a" } },
    );
    fireEvent.change(
      within(screen.getByRole("group", { name: "Base de comparação" })).getByLabelText(
        "Indicador de origem",
      ),
      { target: { value: "b" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Salvar apuração" }));
    await waitFor(() => expect(upsert).toHaveBeenCalledWith(rule("ratio", ratio())));
    await waitFor(() => expect(closed).toHaveBeenCalledOnce());
    expect(changed).toHaveBeenCalledOnce();
  });

  it("rejects a circular relationship before writing and preserves the selections", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const data = dataset([], [rule("ratio", source("a"))]);
    render(
      <RuleDialog
        indicator={data.indicators[2]!}
        data={data}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText("Indicador de origem"), { target: { value: "ratio" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar apuração" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("próprio resultado"));
    expect(upsert).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Indicador de origem")).toHaveValue("ratio");
  });

  it("surfaces database rejection with the chosen business rule still available", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    upsert.mockResolvedValue({ error: { message: "Este indicador possui lançamentos diretos." } });
    const data = dataset();
    render(
      <RuleDialog
        indicator={data.indicators[2]!}
        data={data}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Salvar apuração" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("lançamentos diretos"));
    expect(screen.getByRole("group", { name: "Base de comparação" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar apuração" })).toBeEnabled();
  });
});
