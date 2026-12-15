import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { exportExcel, exportGoals, readGoalsImport, readImport } from "@/lib/excel";
import { compute } from "@/lib/compute";
import { measurement, indicator, periods, rule, manualValue } from "./indicator-fixtures";

vi.mock("xlsx", async (importOriginal) => ({
  ...(await importOriginal<typeof import("xlsx")>()),
  writeFile: vi.fn(),
}));

const rows = [indicator("a", { unit: "percentual" }), indicator("b")];
const months = periods.map((period) => period.month);

function workbookFile(book: XLSX.WorkBook): File {
  return {
    name: "indicadores.xlsx",
    arrayBuffer: async () => XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
  } as File;
}

function valueBook(value: string | number | null, id = "a"): XLSX.WorkBook {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([
      ["ID", "Indicador", "jan/26", "fev/26"],
      [id, "Indicador", value, null],
    ]),
    "Indicadores",
  );
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([
      ["coluna", "mes"],
      [2, months[0]],
      [3, months[1]],
    ]),
    "_meses",
  );
  return book;
}

function goalBook(overrides: Record<number, string | number | null> = {}): XLSX.WorkBook {
  const row: (string | number | null)[] = [
    "a",
    "Indicador a",
    "2026-01",
    "",
    0.25,
    "≥",
    5,
    "Teste",
  ];
  for (const [index, value] of Object.entries(overrides)) row[Number(index)] = value;
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([
      ["ID", "Indicador", "Período", "Empresa", "Meta", "Sentido", "Faixa", "Observação"],
      row,
    ]),
    "Metas",
  );
  return book;
}

beforeEach(() => vi.clearAllMocks());

describe("Indicator workbook boundary", () => {
  it("preserves numeric Excel fractions and localized percentage inputs", async () => {
    expect(await readImport(workbookFile(valueBook(0.125)), rows, months, () => undefined)).toEqual(
      [{ indicator_id: "a", month: months[0], num_value: 0.125, text_value: null }],
    );
    expect(
      (await readImport(workbookFile(valueBook("12,5")), rows, months, () => undefined))[0]
        ?.num_value,
    ).toBe(0.125);
  });

  it("leaves empty, unchanged and existing formula cells untouched", async () => {
    expect(await readImport(workbookFile(valueBook(null)), rows, months, () => undefined)).toEqual(
      [],
    );
    expect(
      await readImport(workbookFile(valueBook(0.125)), rows, months, () => ({
        num: 0.125,
        text: null,
        calculated: false,
        overridden: false,
        description: null,
        issue: null,
      })),
    ).toEqual([]);
    expect(
      await readImport(workbookFile(valueBook(0.5)), rows, months, () => ({
        num: 0.125,
        text: null,
        calculated: true,
        overridden: false,
        description: "Apuração automática",
        issue: null,
      })),
    ).toEqual([]);
  });

  it("rejects Excel error cells before the XLSX reader can turn them into empty values", async () => {
    const book = valueBook(2);
    book.Sheets["Indicadores"]!["C2"] = { t: "e", v: 0x07, f: "1/0" };
    await expect(readImport(workbookFile(book), rows, months, () => undefined)).rejects.toThrow(
      /Indicadores, célula C2.*#DIV\/0!.*1\/0/,
    );
    await expect(
      readImport(workbookFile(valueBook("#DIV/0!")), rows, months, () => undefined),
    ).rejects.toThrow(/C2.*#DIV\/0!/);
  });

  it("rejects missing, ambiguous and unknown period mappings", async () => {
    const missing = valueBook(1);
    delete missing.Sheets["_meses"];
    missing.SheetNames = ["Indicadores"];
    await expect(readImport(workbookFile(missing), rows, months, () => undefined)).rejects.toThrow(
      /_meses/,
    );
    const unknown = valueBook(1);
    unknown.Sheets["_meses"]!["B2"] = { t: "s", v: "2030-01-01" };
    await expect(readImport(workbookFile(unknown), rows, months, () => undefined)).rejects.toThrow(
      /período inválido/,
    );
    const duplicate = valueBook(1);
    duplicate.Sheets["_meses"]!["A3"] = { t: "n", v: 2 };
    await expect(
      readImport(workbookFile(duplicate), rows, months, () => undefined),
    ).rejects.toThrow(/duplicado/);
  });

  it("rejects unknown indicators and repeated rows instead of partially importing them", async () => {
    await expect(
      readImport(workbookFile(valueBook(1, "deleted-id")), rows, months, () => undefined),
    ).rejects.toThrow(/indicador não encontrado/);
    const duplicate = valueBook(1);
    XLSX.utils.sheet_add_aoa(duplicate.Sheets["Indicadores"]!, [["a", "Indicador", 2]], {
      origin: "A3",
    });
    await expect(
      readImport(workbookFile(duplicate), rows, months, () => undefined),
    ).rejects.toThrow(/indicador duplicado/);
  });

  it("round-trips exported numeric values without changing units", async () => {
    const computed = compute({
      overrides: [],
      indicators: rows,
      periods,
      measurements: [measurement("a", 0.125), measurement("b", 3)],
      rules: [],
    });
    await exportExcel(
      rows,
      months,
      (id, month) => computed.values.get(`${id}|${month}`),
      computed.totals,
    );
    const book = vi.mocked(XLSX.writeFile).mock.calls[0]![0];
    expect(book.Sheets["Indicadores"]!["C2"]?.v).toBe(0.125);
    expect(book.Sheets["Indicadores"]!["C2"]?.z).toBe("0.00%");
    const changes = await readImport(workbookFile(book), rows, months, () => undefined);
    expect(changes.map((change) => change.num_value)).toEqual([0.125, 3]);
  });
  it("identifies a manual value in the export and does not replace it through spreadsheet import", async () => {
    const data = { indicators: rows, periods, measurements: [measurement("a", 0.25)], rules: [], overrides: [manualValue("a", 0.125)] };
    const computed = compute(data);
    const get = (id: string, month: string) => computed.values.get(`${id}|${month}`);
    await exportExcel(rows, months, get, computed.totals);
    const cell = vi.mocked(XLSX.writeFile).mock.calls[0]![0].Sheets["Indicadores"]!["C2"]!;
    expect(cell.v).toBe(0.125);
    expect(cell.c?.[0]?.t).toContain("Valor manual aplicado somente neste mês");
    expect(await readImport(workbookFile(valueBook(0.9)), rows, months, get)).toEqual([]);
    expect(data.measurements[0]!.num_value).toBe(0.25);
  });

  it("blocks export of invalid monthly results and invalid totals", async () => {
    for (const computed of [
      compute({
        overrides: [],
        indicators: rows,
        periods,
        measurements: [measurement("a", "#DIV/0!")],
        rules: [],
      }),
      compute({
        overrides: [],
        indicators: rows,
        periods,
        measurements: [],
        rules: [
          rule(
            "a",
            {
              type: "operation",
              operator: "divide",
              left: { type: "constant", value: 1 },
              right: { type: "constant", value: 0 },
            },
            "annual",
          ),
        ],
      }),
    ]) {
      await expect(
        exportExcel(
          rows,
          months,
          (id, month) => computed.values.get(`${id}|${month}`),
          computed.totals,
        ),
      ).rejects.toThrow(/Exportação bloqueada/);
    }
    expect(XLSX.writeFile).not.toHaveBeenCalled();
  });
});

describe("Goal workbook boundary", () => {
  it("preserves target, direction, period, company and zero tolerance", async () => {
    expect(
      await readGoalsImport(workbookFile(goalBook({ 3: "Odontoart", 5: "≤", 6: 0 })), rows),
    ).toEqual([
      {
        indicator_id: "a",
        period: "2026-01",
        company: "Odontoart",
        target: 0.25,
        direction: "down",
        tolerance: 0,
        note: "Teste",
      },
    ]);
  });
  it.each([{ 4: "inválido" }, { 5: "" }, { 5: "?" }, { 6: "" }, { 6: "abc" }, { 2: "2026-13" }])(
    "rejects invalid goal fields with row and indicator context: %o",
    async (overrides) => {
      await expect(readGoalsImport(workbookFile(goalBook(overrides)), rows)).rejects.toThrow(
        /Aba Metas, linha 2, Indicador a/,
      );
    },
  );
  it("keeps rows without targets untouched and exports explicit defaults in the template", async () => {
    expect(await readGoalsImport(workbookFile(goalBook({ 4: null })), rows)).toEqual([]);
    await exportGoals(rows, []);
    const book = vi.mocked(XLSX.writeFile).mock.calls[0]![0];
    expect(book.Sheets["Metas"]!["F2"]?.v).toBe("≥");
    expect(book.Sheets["Metas"]!["G2"]?.v).toBe(5);
  });
  it("does not silently overwrite a duplicated goal in the same file", async () => {
    const book = goalBook();
    XLSX.utils.sheet_add_aoa(
      book.Sheets["Metas"]!,
      [["a", "Indicador a", "2026-01", "", 1, "≥", 5]],
      { origin: "A3" },
    );
    await expect(readGoalsImport(workbookFile(book), rows)).rejects.toThrow(/Meta duplicada/);
  });
});
