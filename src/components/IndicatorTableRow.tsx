import { memo } from "react";
import { Info, Pencil, Plus } from "lucide-react";
import type { Indicator, IndicatorData } from "@/lib/indicators";
import type { Computed } from "@/lib/compute";
import { goalFor, goalStatus, type Goal, type Status } from "@/lib/goals";
import { formatValue, monthLabel, toEditString } from "@/lib/format";
import { describeCalculationError } from "@/lib/calculation-errors";
import { CalculationIssue } from "./CalculationIssue";
import { CellEditor } from "./CellEditor";
import type { IndicatorOverrideTarget } from "./IndicatorOverrideDialog";
import type { IndicatorProjectTarget } from "@/lib/sprintart-contract";

export type EditingIndicatorCell = { id: string; month: string; text: string };
type MonthTarget = { indicator: Indicator; month: string };
export interface IndicatorRowContext {
  data: IndicatorData | undefined;
  computed: Computed | null;
  visibleMonths: string[];
  visibleYears: string[];
  goals: Goal[];
  goalCompany: string | null;
  notesAt: Set<string> | null;
  projectsAt: Set<string> | null;
  notePresence: { isFetching: boolean };
  projectPresence: { isFetching: boolean };
  saveCell: {
    isPending: boolean;
    mutateAsync: (value: { ind: Indicator; month: string; text: string }) => Promise<void>;
  };
  setSelected: (id: string) => void;
  setEditing: (value: EditingIndicatorCell | null) => void;
  onEditIndicator: (indicator: Indicator) => void;
  onOpenNote: (target: MonthTarget) => void;
  onOpenProject: (target: IndicatorProjectTarget) => void;
  onOpenOverride: (target: IndicatorOverrideTarget) => void;
}

/** Selecting one row must not rebuild the values and controls of all other rows. */
export const IndicatorTableRow = memo(function IndicatorTableRow({
  indicator: i,
  active,
  editing,
  context,
}: {
  indicator: Indicator;
  active: boolean;
  editing: EditingIndicatorCell | null;
  context: IndicatorRowContext;
}) {
  const {
    data,
    computed,
    visibleMonths,
    visibleYears,
    goals,
    goalCompany,
    notesAt,
    projectsAt,
    notePresence,
    projectPresence,
    saveCell,
    setSelected,
    setEditing,
    onEditIndicator,
    onOpenNote,
    onOpenProject,
    onOpenOverride,
  } = context;
  const get = (id: string, month: string) => computed?.values.get(id + "|" + month);
  const goalAt = (id: string, month: string) => goalFor(goals, id, month, goalCompany);
  const isGroup = i.kind === "group";
  return (
    <tr
      key={i.id}
      id={`indicator-row-${i.id}`}
      tabIndex={-1}
      onClick={() => setSelected(i.id)}
      aria-selected={active}
      className={`group cursor-pointer border-t border-border ${active ? "bg-highlight" : isGroup ? "bg-muted" : "hover:bg-accent/60"}`}
    >
      <td
        className={`sticky left-0 z-10 max-w-44 break-words px-3 py-0.5 sm:max-w-[360px] ${active ? "bg-highlight" : isGroup ? "bg-muted" : "bg-card group-hover:bg-accent"} ${i.bold || isGroup ? "font-semibold" : ""}`}
        style={{ paddingLeft: 12 + i.indent * 18 }}
      >
        <span className="flex items-center justify-between gap-2">
          <span className="min-w-0">{i.name}</span>
          {data?.rules.some(
            (rule) =>
              rule.indicator_id === i.id && rule.cadence === "monthly" && rule.expression !== null,
          ) && (
            <span className="shrink-0 rounded bg-secondary px-1 text-[10px] font-normal text-muted-foreground">
              Automático
            </span>
          )}
          <button
            aria-label="Editar indicador"
            className="shrink-0 opacity-0 group-hover:opacity-100"
            onClick={(e) => {
              e.stopPropagation();
              onEditIndicator(i);
            }}
          >
            <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
          </button>
        </span>
      </td>
      {visibleMonths.map((m) => {
        const v = get(i.id, m);
        const isEditing = editing?.id === i.id && editing.month === m;
        return (
          <td
            key={m}
            className={`indicator-value relative whitespace-nowrap px-1.5 py-0.5 text-right tabular-nums ${i.bold ? "font-bold" : "font-semibold"}`}
            title={
              v?.calculated || v?.overridden
                ? `${v.issue ? describeCalculationError(v.issue) : "Apuração automática: " + (v.description ?? "não definida")}. Clique duas vezes para informar um valor manual neste mês.`
                : v?.issue
                  ? describeCalculationError(v.issue)
                  : "Clique duas vezes para editar"
            }
            onDoubleClick={(e) => {
              e.stopPropagation();
              setSelected(i.id);
              if (v?.calculated || v?.overridden) {
                onOpenOverride({ indicator: i, month: m, data: data! });
                return;
              }
              if (!v?.calculated && !isEditing && !saveCell.isPending)
                setEditing({
                  id: i.id,
                  month: m,
                  text:
                    v?.num != null
                      ? toEditString(v.num, i.unit)
                      : (v?.text ??
                        data?.measurements.find((c) => c.indicator_id === i.id && c.month === m)
                          ?.text_value ??
                        ""),
                });
            }}
          >
            {/* Preserve the cell's dimensions while the editor overlays its value. */}
            <div
              className={isEditing ? "invisible" : undefined}
              aria-hidden={isEditing || undefined}
            >
              <div className="inline-flex items-center gap-1">
                {!isGroup && (
                  <button
                    type="button"
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-sm focus-visible:ring-1 focus-visible:ring-ring ${projectsAt?.has(`${i.id}|${m}`) ? PRESENT_MARKER_COLOR : "text-muted-foreground hover:text-primary"}`}
                    aria-label={`Projetos de ${i.name} em ${monthLabel(m)}`}
                    aria-busy={projectPresence.isFetching}
                    title={
                      projectsAt === null
                        ? "A presença de projetos ainda não foi confirmada. Clique para consultar."
                        : projectsAt.has(`${i.id}|${m}`)
                          ? "Há projetos vinculados a este indicador e período"
                          : "Criar projeto ou consultar projetos vinculados"
                    }
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpenProject({ indicatorId: i.id, month: m });
                    }}
                    onDoubleClick={(event) => event.stopPropagation()}
                  >
                    <Plus
                      className="h-3.5 w-3.5"
                      strokeWidth={projectsAt?.has(`${i.id}|${m}`) ? 3 : 2}
                    />
                  </button>
                )}
                {v?.issue ? (
                  <CalculationIssue issue={v.issue} />
                ) : v?.num != null ? (
                  formatValue(v.num, i.unit, i.decimals)
                ) : (
                  (v?.text ??
                  (v?.calculated ? (
                    <span className="text-xs font-normal text-muted-foreground">
                      Aguardando dados
                    </span>
                  ) : (
                    ""
                  )))
                )}
                {v?.overridden && (
                  <button
                    type="button"
                    className="rounded border border-orange-500/50 px-1 text-[10px] font-semibold text-orange-600 dark:text-orange-400"
                    title="Valor manual aplicado somente neste mês. Clique para editar ou usar o cálculo automático."
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpenOverride({ indicator: i, month: m, data: data! });
                    }}
                    onDoubleClick={(event) => event.stopPropagation()}
                  >
                    Manual
                  </button>
                )}
                {!isGroup && (
                  <span className="inline-grid h-[1.2em] min-h-5 shrink-0 grid-rows-2 items-center justify-items-center">
                    <button
                      type="button"
                      className={`flex h-full w-4 items-center justify-center rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${notesAt?.has(`${i.id}|${m}`) ? PRESENT_MARKER_COLOR : "text-muted-foreground hover:text-primary"}`}
                      aria-label={`Informações de ${i.name} em ${monthLabel(m)}`}
                      aria-busy={notePresence.isFetching}
                      title={
                        notesAt === null
                          ? "A presença de informações ainda não foi confirmada. Clique para consultar."
                          : notesAt.has(`${i.id}|${m}`)
                            ? "Há informações salvas neste período"
                            : "Adicionar ou editar informações do período"
                      }
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpenNote({ indicator: i, month: m });
                      }}
                      onDoubleClick={(event) => event.stopPropagation()}
                    >
                      <Info
                        className={INDICATOR_MARKER_SIZE}
                        strokeWidth={notesAt?.has(`${i.id}|${m}`) ? 3 : 2}
                        aria-hidden="true"
                      />
                    </button>
                    {v?.num != null && !v.issue ? (
                      <IndicatorStatusDot s={goalStatus(v.num, goalAt(i.id, m))} />
                    ) : (
                      <span />
                    )}
                  </span>
                )}
              </div>
            </div>
            {isEditing && (
              <CellEditor
                initialValue={editing.text}
                label={`Editar ${i.name} em ${monthLabel(m)}`}
                onSave={async (text) => {
                  await saveCell.mutateAsync({ ind: i, month: m, text });
                  setEditing(null);
                }}
                onCancel={() => setEditing(null)}
              />
            )}
          </td>
        );
      })}
      {visibleYears.map((year) => {
        const total = computed?.totals.get(i.id + "|" + year);
        return (
          <td
            key={year}
            className="indicator-value whitespace-nowrap px-1.5 py-0.5 text-right font-semibold tabular-nums"
            title={total?.description ?? undefined}
          >
            {total?.issue ? (
              <CalculationIssue issue={total.issue} />
            ) : (
              formatValue(total?.num, i.unit, i.decimals)
            )}
          </td>
        );
      })}
      <td className="whitespace-nowrap px-3 py-0.5 text-muted-foreground">
        {i.companies.join(" / ")}
      </td>
    </tr>
  );
});

export const STATUS_BG: Record<Status, string> = {
  green: "bg-goal-green",
  yellow: "bg-goal-yellow",
  red: "bg-goal-red",
  none: "bg-goal-none",
};
export const STATUS_LABEL: Record<Status, string> = {
  green: "meta atingida",
  yellow: "próximo da meta",
  red: "fora da meta",
  none: "sem meta",
};
const INDICATOR_MARKER_SIZE = "h-[0.45em] min-h-2 w-[0.45em] min-w-2";
const PRESENT_MARKER_COLOR =
  "text-orange-600 hover:text-orange-500 dark:text-orange-500 dark:hover:text-orange-400";
export function IndicatorStatusDot({ s }: { s: Status }) {
  return (
    <span
      aria-label={STATUS_LABEL[s]}
      title={STATUS_LABEL[s]}
      className={`inline-block ${INDICATOR_MARKER_SIZE} shrink-0 rounded-full ${STATUS_BG[s]}`}
    />
  );
}
