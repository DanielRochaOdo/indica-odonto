import type { WorkSheet } from "xlsx";
import type { Indicator, Measurement } from "./indicators";
import type { ComputedValue } from "./compute";
import { describeCalculationError, spreadsheetError } from "./calculation-errors";
import { errorMessage } from "./errors";
import { parseGoalNumber, validateGoal, type Goal } from "./goals";
import { monthLabel, parseInput } from "./format";

type Get = (id: string, m: string) => ComputedValue | undefined;

function assertSheetValues(sheet: WorkSheet, name: string): void {
  for (const [address, cell] of Object.entries(sheet)) {
    if (address.startsWith("!")) continue;
    if (cell.t === "e" || (typeof cell.v === "string" && spreadsheetError(cell.v)))
      throw new Error(
        `Aba ${name}, célula ${address}: erro na origem (${cell.w ?? cell.v})${cell.f ? `; fórmula =${cell.f}` : ""}. Corrija o arquivo antes de importar.`,
      );
    if (cell.f && cell.v == null)
      throw new Error(
        `Aba ${name}, célula ${address}: fórmula sem resultado. Recalcule e salve o arquivo antes de importar.`,
      );
    if (typeof cell.v === "number" && !Number.isFinite(cell.v))
      throw new Error(`Aba ${name}, célula ${address}: número não finito.`);
  }
}

const fmt = (unit: string, decimals: number) => {
  const d = decimals > 0 ? "." + "0".repeat(decimals) : "";
  switch (unit) {
    case "moeda":
      return '"R$" #,##0.00';
    case "percentual":
      return "0" + d + "%";
    case "inteiro":
      return "#,##0";
    case "horas":
      return "[h]:mm";
    case "decimal":
      return "#,##0" + d;
    default:
      return "General";
  }
};

/** Export the visible rows/months in the same layout as the dashboard table. Column A holds a hidden ID used on import. */
export async function exportExcel(
  rows: Indicator[],
  months: string[],
  get: Get,
  totals: Map<string, ComputedValue>,
) {
  const years = [...new Set(months.map((month) => month.slice(0, 4)))];
  for (const indicator of rows) {
    if (indicator.kind === "sector") continue;
    for (const value of [
      ...months.map((month) => get(indicator.id, month)),
      ...years.map((year) => totals.get(indicator.id + "|" + year)),
    ]) {
      if (value?.issue)
        throw new Error(`Exportação bloqueada. ${describeCalculationError(value.issue)}`, {
          cause: value.issue,
        });
    }
  }
  const XLSX = await import("xlsx");
  const header = [
    "ID",
    "Indicador",
    ...months.map(monthLabel),
    ...years.map((year) => "Total " + year),
    "RMR",
    "RID",
    "RGR",
    "Empresa",
  ];
  const aoa: (string | number | null)[][] = [header];
  for (const i of rows) {
    const label = " ".repeat(i.indent * 4) + i.name;
    if (i.kind === "sector") {
      aoa.push([i.id, label]);
      continue;
    }
    const isGroup = i.kind === "group";
    aoa.push([
      i.id,
      label,
      ...months.map((m) => {
        const v = get(i.id, m);
        return v?.num ?? v?.text ?? null;
      }),
      ...years.map((year) => totals.get(i.id + "|" + year)?.num ?? null),
      ...(["rmr", "rid", "rgr"] as const).map((k) => (isGroup ? "" : i[k] ? "Sim" : "Não")),
      i.companies.join(" / "),
    ]);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  rows.forEach((i, r) => {
    for (let c = 0; c < months.length + years.length; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r: r + 1, c: c + 2 })];
      if (cell && cell.t === "n") cell.z = fmt(i.unit, i.decimals);
      const month = months[c];
      if (cell && month && get(i.id, month)?.overridden)
        cell.c = [{ a: "Indicadores", t: "Valor manual aplicado somente neste mês. A apuração automática e seus dados de origem foram preservados no sistema." }];
    }
  });
  ws["!cols"] = [
    { hidden: true, wch: 10 },
    { wch: 60 },
    ...months.map(() => ({ wch: 14 })),
    ...years.map(() => ({ wch: 14 })),
    { wch: 6 },
    { wch: 6 },
    { wch: 6 },
    { wch: 22 },
  ];
  // Month keys in a hidden first row-independent sheet so import maps columns exactly.
  const meta = XLSX.utils.aoa_to_sheet([["coluna", "mes"], ...months.map((m, k) => [k + 2, m])]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Indicadores");
  XLSX.utils.book_append_sheet(wb, meta, "_meses");
  wb.Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 1 }] };
  XLSX.writeFile(wb, `indicadores-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/** Import only source measurements. Calculated results and empty entries remain untouched. */
export async function readImport(
  file: File,
  indicators: Indicator[],
  allMonths: string[],
  get: Get,
): Promise<Measurement[]> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer());
  const ws = wb.Sheets["Indicadores"];
  if (!ws)
    throw new Error("Aba 'Indicadores' não encontrada. Use uma planilha exportada pelo painel.");
  assertSheetValues(ws, "Indicadores");
  const aoa = XLSX.utils.sheet_to_json<(string | number | null)[]>(ws, {
    header: 1,
    defval: null,
    raw: true,
  });
  const colMonth = new Map<number, string>();
  const meta = wb.Sheets["_meses"];
  if (!meta)
    throw new Error(
      "Aba '_meses' não encontrada. Exporte novamente o arquivo pelo painel para identificar os períodos.",
    );
  assertSheetValues(meta, "_meses");
  XLSX.utils
    .sheet_to_json<(string | number)[]>(meta, { header: 1 })
    .slice(1)
    .forEach(([c, m], index) => {
      if (
        typeof c !== "number" ||
        !Number.isInteger(c) ||
        c < 2 ||
        typeof m !== "string" ||
        !allMonths.includes(m) ||
        colMonth.has(c) ||
        [...colMonth.values()].includes(m) ||
        aoa[0]?.[c] !== monthLabel(m)
      )
        throw new Error(
          `Aba _meses, linha ${index + 2}: coluna ou período inválido, duplicado ou incompatível com o cabeçalho.`,
        );
      colMonth.set(c, m);
    });
  if (!colMonth.size) throw new Error("Aba _meses sem períodos válidos para importar.");
  const byId = new Map(indicators.map((i) => [i.id, i]));
  const out: Measurement[] = [];
  const seen = new Set<string>();
  for (const [index, row] of aoa.slice(1).entries()) {
    if (row.every((value) => value == null || value === "")) continue;
    const ind = byId.get(String(row[0] ?? ""));
    if (!ind)
      throw new Error(
        `Aba Indicadores, linha ${index + 2}: indicador não encontrado (${row[0] ?? "ID ausente"}).`,
      );
    if (seen.has(ind.id))
      throw new Error(`Aba Indicadores, linha ${index + 2}: indicador duplicado (${ind.name}).`);
    seen.add(ind.id);
    if (ind.kind === "sector") continue;
    for (const [c, m] of colMonth) {
      const raw = row[c];
      if (raw === null || raw === undefined || raw === "") continue;
      const cur = get(ind.id, m);
      if (cur?.calculated || cur?.overridden) continue;
      if (typeof raw === "string" && raw.trim().startsWith("="))
        throw new Error(
          `Indicador ${ind.name}, ${monthLabel(m)}: informe o valor observado, não uma fórmula.`,
        );
      let parsed;
      try {
        parsed = typeof raw === "number" ? { num: raw } : parseInput(String(raw), ind.unit);
      } catch (error) {
        throw new Error(
          `Aba Indicadores, célula ${XLSX.utils.encode_cell({ r: index + 1, c })}, ${ind.name}, ${m}: ${errorMessage(error)}`,
          { cause: error },
        );
      }
      if (!parsed) continue;
      if ("num" in parsed) {
        if (cur?.num != null && Math.abs(cur.num - parsed.num) < 1e-9) continue;
        out.push({
          indicator_id: ind.id,
          month: m,
          num_value: parsed.num,
          text_value: null,
        });
      } else {
        if (cur?.text === parsed.text) continue;
        out.push({
          indicator_id: ind.id,
          month: m,
          num_value: null,
          text_value: parsed.text,
        });
      }
    }
  }
  return out;
}

const DIR_SYM: Record<string, string> = { up: "≥", down: "≤", near: "≈" };
const SYM_DIR: Record<string, Goal["direction"]> = {
  "≥": "up",
  ">=": "up",
  "≤": "down",
  "<=": "down",
  "≈": "near",
  "=": "near",
};

/** Export goals for the visible indicators. Rows without a goal are included so they can be filled in. */
export async function exportGoals(rows: Indicator[], goals: Goal[]) {
  for (const goal of goals) validateGoal(goal);
  const XLSX = await import("xlsx");
  const aoa: (string | number | null)[][] = [
    [
      "ID",
      "Indicador",
      "Período (vazio, AAAA ou AAAA-MM)",
      "Empresa (vazio = todas)",
      "Meta",
      "Sentido (≥ ≤ ≈)",
      "Faixa amarela (%)",
      "Observação",
    ],
  ];
  for (const i of rows) {
    if (i.kind !== "indicator") continue;
    const list = goals.filter((g) => g.indicator_id === i.id);
    if (!list.length) aoa.push([i.id, i.name, "", "", null, "≥", 5, ""]);
    for (const g of list)
      aoa.push([
        i.id,
        i.name,
        g.period,
        g.company,
        g.target,
        DIR_SYM[g.direction]!,
        +(g.tolerance * 100).toFixed(2),
        g.note ?? "",
      ]);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = [
    { hidden: true, wch: 10 },
    { wch: 60 },
    { wch: 18 },
    { wch: 18 },
    { wch: 14 },
    { wch: 10 },
    { wch: 12 },
    { wch: 40 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Metas");
  XLSX.writeFile(wb, `metas-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/** Read a goals workbook exported by the dashboard. Rows with an empty goal value are ignored. */
export async function readGoalsImport(file: File, indicators: Indicator[]) {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer());
  const ws = wb.Sheets["Metas"];
  if (!ws)
    throw new Error("Aba 'Metas' não encontrada. Use uma planilha exportada em 'Exportar metas'.");
  assertSheetValues(ws, "Metas");
  const aoa = XLSX.utils.sheet_to_json<(string | number | null)[]>(ws, {
    header: 1,
    defval: null,
    raw: true,
  });
  const byId = new Map(indicators.map((i) => [i.id, i]));
  const out = new Map<string, Omit<Goal, "id">>();
  for (const [index, r] of aoa.slice(1).entries()) {
    if (r[4] == null || r[4] === "") continue;
    const ind = byId.get(String(r[0] ?? ""));
    if (!ind)
      throw new Error(
        `Aba Metas, linha ${index + 2}: indicador não encontrado (${r[0] ?? "ID ausente"}).`,
      );
    try {
      const direction = SYM_DIR[String(r[5] ?? "").trim()];
      if (!direction) throw new Error("Informe o sentido da meta: ≥, ≤ ou ≈.");
      const g = {
        indicator_id: ind.id,
        period: String(r[2] ?? "").trim(),
        company: String(r[3] ?? "").trim(),
        target: parseGoalNumber(r[4], ind.unit, "Meta"),
        direction,
        tolerance: parseGoalNumber(r[6] ?? "", "decimal", "Faixa amarela") / 100,
        note: r[7] ? String(r[7]) : null,
      };
      validateGoal(g);
      const key = `${g.indicator_id}|${g.period}|${g.company}`;
      if (out.has(key))
        throw new Error("Meta duplicada para o mesmo indicador, período e empresa.");
      out.set(key, g);
    } catch (error) {
      throw new Error(`Aba Metas, linha ${index + 2}, ${ind.name}: ${errorMessage(error)}`, {
        cause: error,
      });
    }
  }
  return [...out.values()];
}
