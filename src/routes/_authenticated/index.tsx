import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { memo, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  ArrowDownRight,
  ArrowUpRight,
  Minus,
  Pencil,
  Plus,
  Trash2,
  CalendarPlus,
  LogOut,
  FileSpreadsheet,
  Target,
  Moon,
  Sun,
  ChartNoAxesCombined,
  ChevronUp,
  PanelTopOpen,
  Settings2,
  X,
  Info,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { loadAll, loadGoals } from "@/lib/data";
import { compute } from "@/lib/compute";
import type { Indicator } from "@/lib/indicators";
import { prepareMeasurement } from "@/lib/cell-input";
import { indicatorSummary } from "@/lib/indicator-summary";
import { describeCalculationError } from "@/lib/calculation-errors";
import { reportError, errorMessage } from "@/lib/errors";
import { CalculationIssue } from "@/components/CalculationIssue";
import { formatValue, monthLabel, MONTH_NAMES, toEditString } from "@/lib/format";
import { MultiSelect } from "@/components/MultiSelect";
import { CellEditor } from "@/components/CellEditor";
import { useAutoHideToolbar } from "@/hooks/use-auto-hide-toolbar";
import { IndicatorDialog, type IndicatorDraft } from "@/components/IndicatorDialog";
import { IndicatorSearchDialog } from "@/components/IndicatorSearchDialog";
import { IndicatorNoteDialog } from "@/components/IndicatorNoteDialog";
import { IndicatorOverrideDialog } from "@/components/IndicatorOverrideDialog";
import { IndicatorProjectsDialog } from "@/components/IndicatorProjectsDialog";
import { projectUrl, type IndicatorProjectTarget, type LinkedProject } from "@/lib/sprintart-contract";
import { loadIndicatorNotePresence } from "@/lib/indicator-notes";
import { loadIndicatorProjectPresence } from "@/lib/sprintart.functions";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { exportExcel, readImport, exportGoals, readGoalsImport } from "@/lib/excel";
import { achievement, goalFor, goalStatus, DIRECTIONS, type Status } from "@/lib/goals";
import { GoalsDialog } from "@/components/GoalsDialog";
import { RuleDialog } from "@/components/RuleDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/_authenticated/")({
  head: () => ({
    meta: [
      { title: "Painel de Indicadores — Odontoart e New Odonto" },
      {
        name: "description",
        content:
          "Acompanhamento mensal dos indicadores de gestão (RMR, RID, RGR) da Odontoart e New Odonto.",
      },
      { property: "og:title", content: "Painel de Indicadores — Odontoart e New Odonto" },
      {
        property: "og:description",
        content: "Acompanhamento mensal dos indicadores de gestão da Odontoart e New Odonto.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

const EMPTY_DRAFT: IndicatorDraft = {
  kind: "indicator",
  name: "",
  sector: "",
  grp: null,
  bold: false,
  indent: 0,
  unit: "numero",
  decimals: 2,
  companies: [],
  rmr: false,
  rid: false,
  rgr: false,
};

type IndicatorMonthTarget = { indicator: Indicator; month: string };

function Dashboard() {
  const queryClient = useQueryClient();
  const [noteFor, setNoteFor] = useState<IndicatorMonthTarget | null>(null);
  const [overrideFor, setOverrideFor] = useState<IndicatorMonthTarget | null>(null);
  const [projectFor, setProjectFor] = useState<IndicatorProjectTarget | null>(null);
  const [createdProject, setCreatedProject] = useState<{ project: LinkedProject; url: string } | null>(null);
  return (
    <>
      <DashboardContent onOpenNote={setNoteFor} onOpenProject={setProjectFor} onOpenOverride={setOverrideFor} />
      {overrideFor && <IndicatorOverrideDialog indicator={overrideFor.indicator} month={overrideFor.month} onClose={() => setOverrideFor(null)} />}
      {projectFor && <IndicatorProjectsDialog target={projectFor} onClose={() => setProjectFor(null)} onCreated={(project, url) => {
        void queryClient.invalidateQueries({ queryKey: ["indicator-project-presence"] });
        setCreatedProject({ project, url });
        setProjectFor(null);
      }} />}
      {createdProject && <div role="status" className="fixed bottom-4 right-4 z-40 flex max-w-[90vw] items-center gap-3 rounded-lg border bg-card p-4 text-sm shadow-lg">
        <span>Projeto criado: <a className="text-primary underline" href={projectUrl(createdProject.url, createdProject.project.id)} target="_blank" rel="noopener noreferrer">{createdProject.project.titulo}</a></span>
        <button aria-label="Fechar confirmação do projeto" onClick={() => setCreatedProject(null)}><X className="h-4 w-4" /></button>
      </div>}
      {noteFor && (
        <IndicatorNoteDialog
          indicator={noteFor.indicator}
          month={noteFor.month}
          onClose={() => setNoteFor(null)}
        />
      )}
    </>
  );
}

// Opening or closing information must not render the entire indicator grid again.
const DashboardContent = memo(function DashboardContent({
  onOpenNote,
  onOpenProject,
  onOpenOverride,
}: {
  onOpenNote: (target: IndicatorMonthTarget) => void;
  onOpenProject: (target: IndicatorProjectTarget) => void;
  onOpenOverride: (target: IndicatorMonthTarget) => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data, isLoading, error } = useQuery({
    queryKey: ["all"],
    queryFn: loadAll,
    staleTime: 60_000,
    retry: false,
  });
  const [fSector, setFSector] = useState<string[]>([]);
  const [fYear, setFYear] = useState<string[]>([]);
  const [fMonth, setFMonth] = useState<string[]>([]);
  const [fReport, setFReport] = useState<string[]>([]);
  const [fCompany, setFCompany] = useState<string[]>([]);
  const [fIndicators, setFIndicators] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [searchSelection, setSearchSelection] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; month: string; text: string } | null>(null);
  const [dialog, setDialog] = useState<{
    mode: "new" | "edit";
    draft: IndicatorDraft;
    id?: string;
  } | null>(null);
  const [toDelete, setToDelete] = useState<Indicator | null>(null);
  const [goalsFor, setGoalsFor] = useState<Indicator | null>(null);
  const [rulesFor, setRulesFor] = useState<Indicator | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [showChart, setShowChart] = useState(false);
  const { toolbarRef, scrollRef, hidden: toolbarHidden, show: showToolbar } = useAutoHideToolbar();
  const {
    data: goals = [],
    isLoading: goalsLoading,
    error: goalsError,
  } = useQuery({ queryKey: ["goals"], queryFn: loadGoals, staleTime: 60_000, retry: false });
  const notePresence = useQuery({ queryKey: ["indicator-note-presence"], queryFn: loadIndicatorNotePresence, enabled: !!data, staleTime: 0, gcTime: 0, retry: false });
  const projectPresence = useQuery({ queryKey: ["indicator-project-presence"], queryFn: () => loadIndicatorProjectPresence(), enabled: !!data, staleTime: 0, gcTime: 0, retry: false });
  const notesAt = useMemo(() => notePresence.data && !notePresence.error && !notePresence.isFetching
    ? new Set(notePresence.data.map((note) => `${note.indicator_id}|${note.month}`)) : null,
    [notePresence.data, notePresence.error, notePresence.isFetching]);
  const projectsAt = useMemo(() => projectPresence.data?.status === "ready" && !projectPresence.error && !projectPresence.isFetching
    ? new Set(projectPresence.data.targets.map((target) => `${target.indicatorId}|${target.month}`)) : null,
    [projectPresence.data, projectPresence.error, projectPresence.isFetching]);
  useEffect(() => {
    if (notePresence.error) reportError("Erro ao identificar indicadores com notas", notePresence.error);
    if (projectPresence.error) reportError("Erro ao identificar indicadores com projetos", projectPresence.error);
  }, [notePresence.error, projectPresence.error]);

  useEffect(() => {
    const savedTheme = localStorage.getItem("odontoart-theme");
    const nextTheme = savedTheme === "dark" ? "dark" : "light";
    setTheme(nextTheme);
    document.documentElement.classList.toggle("dark", nextTheme === "dark");
  }, []);

  const toggleTheme = () => {
    const nextTheme = theme === "light" ? "dark" : "light";
    setTheme(nextTheme);
    document.documentElement.classList.toggle("dark", nextTheme === "dark");
    localStorage.setItem("odontoart-theme", nextTheme);
  };

  const indicators = useMemo(() => data?.indicators ?? [], [data]);
  const periods = useMemo(() => data?.periods ?? [], [data]);
  const computed = useMemo(() => (data ? compute(data) : null), [data]);

  useEffect(() => {
    if (error) reportError("Erro ao carregar indicadores", error);
    if (goalsError) reportError("Erro ao carregar metas", goalsError);
  }, [error, goalsError]);
  useEffect(() => {
    for (const issue of computed?.issues ?? []) {
      if (issue.severity === "pending")
        console.info("[Indicadores] Dados pendentes", {
          issue,
          diagnosis: describeCalculationError(issue),
        });
      else reportError("Falha na apuração", issue, { diagnosis: describeCalculationError(issue) });
    }
  }, [computed]);
  const hasCalculationErrors =
    computed?.issues.some((issue) => issue.severity === "error") === true;

  const sectors = useMemo(() => [...new Set(indicators.map((i) => i.sector))], [indicators]);
  const years = useMemo(() => [...new Set(periods.map((p) => p.month.slice(0, 4)))], [periods]);
  const searchIndicators = indicators.filter((indicator) => fIndicators.includes(indicator.id));

  const visibleMonths = periods
    .filter((p) => {
      const y = p.month.slice(0, 4),
        m = String(parseInt(p.month.slice(5, 7)));
      return (!fYear.length || fYear.includes(y)) && (!fMonth.length || fMonth.includes(m));
    })
    .map((p) => p.month);
  const visibleYears = [...new Set(visibleMonths.map((month) => month.slice(0, 4)))];

  // Keep sector/group header rows only if some indicator under them is visible.
  const rows = useMemo(() => {
    const matches = (i: Indicator) =>
      (!fSector.length || fSector.includes(i.sector)) &&
      (!fReport.length ||
        fReport.some(
          (r) => (r === "rmr-rid" && (i.rmr || i.rid)) || (r === "rgr" && i.rgr),
        )) &&
      (!fCompany.length || i.companies.some((c) => fCompany.includes(c))) &&
      (!fIndicators.length || fIndicators.includes(i.id));
    const out: Indicator[] = [];
    let pendingSector: Indicator | null = null,
      pendingGroup: Indicator | null = null;
    for (const i of indicators) {
      if (i.kind === "sector") {
        pendingSector = i;
        pendingGroup = null;
        continue;
      }
      if (i.kind === "group") {
        pendingGroup = i;
        continue;
      }
      if (!matches(i)) continue;
      if (pendingSector) {
        out.push(pendingSector);
        pendingSector = null;
      }
      if (pendingGroup) {
        out.push(pendingGroup);
        pendingGroup = null;
      }
      out.push(i);
    }
    return out;
  }, [indicators, fSector, fReport, fCompany, fIndicators]);

  const applySearchSelection = (ids: string[]) => {
    if (fSector.length || fReport.length || fCompany.length) {
      setFSector([]);
      setFReport([]);
      setFCompany([]);
      toast.info("Filtros de setor, relatório e empresa limpos para aplicar a seleção da busca.");
    }
    setFIndicators(ids);
    if (ids.length) {
      const activeId = selected && ids.includes(selected) ? selected : ids[0]!;
      setSelected(activeId);
      setSearchSelection(activeId);
    }
  };

  const removeSearchIndicator = (id: string) => {
    const next = fIndicators.filter((item) => item !== id);
    if (next.length) setFIndicators(next);
    else applySearchSelection([]);
    if (selected === id) setSelected(next[0] ?? null);
  };

  useEffect(() => {
    if (!searchSelection) return;
    const frame = requestAnimationFrame(() => {
      const row = document.getElementById(`indicator-row-${searchSelection}`);
      if (row) {
        row.scrollIntoView({ block: "center", inline: "nearest" });
        row.focus({ preventScroll: true });
      } else {
        toast.error(
          reportError(
            "Não foi possível localizar o indicador na tabela",
            new Error("A linha do indicador não foi renderizada."),
            { indicatorId: searchSelection },
          ),
        );
      }
      setSearchSelection(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [searchSelection, rows]);

  const get = (id: string, m: string) => computed?.values.get(`${id}|${m}`);
  const sel = indicators.find((i) => i.id === selected) ?? null;

  const kpi = sel && computed ? indicatorSummary(sel, periods, visibleMonths, computed) : null;
  const summaryMonth = kpi?.month ?? visibleMonths.at(-1);
  const selectedValue = sel && summaryMonth ? get(sel.id, summaryMonth) : undefined;

  const goalCompany = fCompany.length === 1 ? fCompany[0]! : null;
  const goalAt = (id: string, m: string) => goalFor(goals, id, m, goalCompany);
  const chartData = sel
    ? visibleMonths.map((m) => ({
        month: monthLabel(m),
        value: get(sel.id, m)?.num ?? null,
        goal: goalAt(sel.id, m)?.target ?? null,
      }))
    : [];
  const kpiGoal = sel && kpi?.month ? goalAt(sel.id, kpi.month) : null;
  const kpiStatus = goalStatus(kpi?.cur ?? null, kpiGoal);
  const kpiAch = achievement(kpi?.cur ?? null, kpiGoal);

  const refresh = () => qc.invalidateQueries({ queryKey: ["all"] });

  const saveCell = useMutation({
    mutationFn: async ({ ind, month, text }: { ind: Indicator; month: string; text: string }) => {
      if (!data) throw new Error("Os indicadores ainda não foram carregados.");
      const row = prepareMeasurement(ind, month, text, data);
      if (!row) {
        const { error } = await supabase
          .from("indicator_measurements")
          .delete()
          .eq("indicator_id", ind.id)
          .eq("month", month);
        if (error) throw error;
        return;
      }
      const { error } = await supabase.from("indicator_measurements").upsert(row);
      if (error) throw error;
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Valor salvo");
    },
    onError: (error, { ind, month }) =>
      toast.error(
        reportError("Erro ao salvar valor", error, {
          indicatorId: ind.id,
          indicatorName: ind.name,
          month,
        }),
      ),
  });

  const saveIndicator = useMutation({
    mutationFn: async ({ draft, id }: { draft: IndicatorDraft; id?: string | undefined }) => {
      if (id) {
        const { error } = await supabase.from("indicators").update(draft).eq("id", id);
        if (error) throw error;
      } else {
        // Insert right after the selected row, or at the end of the chosen sector.
        const anchorIdx = sel
          ? indicators.findIndex((i) => i.id === sel.id)
          : (() => {
              let last = -1;
              indicators.forEach((i, k) => {
                if (i.sector === draft.sector) last = k;
              });
              return last;
            })();
        const anchor = indicators[anchorIdx];
        const next = indicators[anchorIdx + 1];
        const a = anchor ? anchor.position : (indicators.at(-1)?.position ?? 0);
        const b = anchor && next ? next.position : a + 2;
        const { error } = await supabase
          .from("indicators")
          .insert({ ...draft, position: (a + b) / 2 });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      refresh();
      setDialog(null);
      toast.success("Indicador salvo");
    },
    onError: (error, variables) =>
      toast.error(reportError("Erro ao salvar indicador", error, { indicatorId: variables.id })),
  });

  const deleteIndicator = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("indicators").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_data, id) => {
      refresh();
      setToDelete(null);
      setSelected(null);
      setFIndicators((current) => current.filter((item) => item !== id));
      setShowChart(false);
      toast.success("Indicador excluído");
    },
    onError: (error, id) =>
      toast.error(reportError("Erro ao excluir indicador", error, { indicatorId: id })),
  });

  const addMonth = useMutation({
    mutationFn: async () => {
      const last = periods.at(-1)?.month ?? "2026-01-01";
      const d = new Date(last + "T00:00:00Z");
      d.setUTCMonth(d.getUTCMonth() + 1);
      const { error } = await supabase
        .from("periods")
        .insert({ month: d.toISOString().slice(0, 10) });
      if (error) throw error;
      return d.toISOString().slice(0, 10);
    },
    onSuccess: (m) => {
      refresh();
      toast.success(`Mês ${monthLabel(m)} adicionado`);
    },
    onError: (error) => toast.error(reportError("Erro ao adicionar mês", error)),
  });

  const importFile = useMutation({
    mutationFn: async (file: File) => {
      const changes = await readImport(
        file,
        indicators,
        periods.map((p) => p.month),
        get,
      );
      if (changes.length) {
        const { error } = await supabase.from("indicator_measurements").upsert(changes);
        if (error) throw error;
      }
      return changes.length;
    },
    onSuccess: (n) => {
      refresh();
      toast.success(n ? `${n} valor(es) importado(s)` : "Nenhum valor novo na planilha");
    },
    onError: (error, file) =>
      toast.error(reportError("Erro ao importar valores", error, { file: file.name })),
  });

  const importGoals = useMutation({
    mutationFn: async (file: File) => {
      const rows = await readGoalsImport(file, indicators);
      if (rows.length) {
        const { error } = await supabase
          .from("goals")
          .upsert(rows, { onConflict: "indicator_id,period,company" });
        if (error) throw error;
      }
      return rows.length;
    },
    onSuccess: (n) => {
      qc.invalidateQueries({ queryKey: ["goals"] });
      toast.success(n ? `${n} meta(s) importada(s)` : "Nenhuma meta na planilha");
    },
    onError: (error, file) =>
      toast.error(reportError("Erro ao importar metas", error, { file: file.name })),
  });

  const exportFile = useMutation({
    mutationFn: async (kind: "values" | "goals") => {
      if (kind === "goals") return exportGoals(rows, goals);
      if (!computed) throw new Error("Os indicadores ainda não foram calculados.");
      return exportExcel(rows, visibleMonths, get, computed.totals);
    },
    onError: (error, kind) => toast.error(reportError("Erro ao exportar", error, { kind })),
  });

  if (error || goalsError)
    return (
      <div role="alert" className="space-y-3 p-10 text-destructive">
        <p>
          Erro ao carregar {error ? "indicadores" : "metas"}: {errorMessage(error ?? goalsError)}
        </p>
        <Button
          onClick={() => {
            void refresh();
            void qc.invalidateQueries({ queryKey: ["goals"] });
          }}
        >
          Tentar novamente
        </Button>
      </div>
    );
  if (isLoading || goalsLoading)
    return <div className="p-10 text-muted-foreground">Carregando indicadores e metas…</div>;

  const draftFrom = (i: Indicator): IndicatorDraft => ({
    kind: i.kind,
    name: i.name,
    sector: i.sector,
    grp: i.grp,
    bold: i.bold,
    indent: i.indent,
    unit: i.unit,
    decimals: i.decimals,
    companies: i.companies,
    rmr: i.rmr,
    rid: i.rid,
    rgr: i.rgr,
  });

  return (
    <div className="min-h-screen bg-background [overflow-anchor:none] lg:flex lg:h-dvh lg:flex-col">
      <header
        ref={toolbarRef}
        hidden={toolbarHidden}
        className="shrink-0 border-b border-border bg-card"
      >
        <div className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
          <div className="flex min-w-0 shrink-0 items-center gap-2">
            <img
              src="/logoOdontoart.png"
              alt="Odontoart Planos Odontológicos"
              className="h-9 w-[88px] shrink-0 object-cover object-center"
            />
            <div className="min-w-0">
              <p className="text-[9px] uppercase leading-3 tracking-[0.2em] text-muted-foreground">
                RID Geral
              </p>
              <h1 className="text-base font-semibold leading-6 tracking-tight">
                Indicadores de Gestão
              </h1>
            </div>
          </div>
          <div
            aria-label="Filtros"
            className="order-3 flex w-full min-w-0 flex-wrap gap-1 lg:order-none lg:w-auto lg:flex-1"
          >
            <MultiSelect
              label="Setor"
              options={sectors.map((s) => ({ value: s, label: s }))}
              value={fSector}
              onChange={setFSector}
            />
            <MultiSelect
              label="Ano"
              options={years.map((y) => ({ value: y, label: y }))}
              value={fYear}
              onChange={setFYear}
            />
            <MultiSelect
              label="Mês"
              options={MONTH_NAMES.map((n, k) => ({ value: String(k + 1), label: n }))}
              value={fMonth}
              onChange={setFMonth}
            />
            <MultiSelect
              label="Relatório"
              options={[
                { value: "rmr-rid", label: "RMR / RID" },
                { value: "rgr", label: "RGR" },
              ]}
              value={fReport}
              onChange={setFReport}
            />
            <MultiSelect
              label="Empresa"
              options={[
                { value: "Odontoart", label: "Odontoart" },
                { value: "New Odonto", label: "New Odonto" },
              ]}
              value={fCompany}
              onChange={setFCompany}
            />
          </div>
          <div aria-label="Ações do painel" className="ml-auto flex shrink-0 gap-1">
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={toggleTheme}
              aria-label={`Ativar tema ${theme === "light" ? "escuro" : "claro"}`}
              title={`Ativar tema ${theme === "light" ? "escuro" : "claro"}`}
            >
              {theme === "light" ? <Moon /> : <Sun />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label="Sair"
              title="Sair"
              onClick={async () => {
                await qc.cancelQueries();
                qc.clear();
                await supabase.auth.signOut();
                navigate({ to: "/auth", replace: true });
              }}
            >
              <LogOut />
            </Button>
            <input
              id="import-xlsx"
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) importFile.mutate(f);
                e.target.value = "";
              }}
            />
            <input
              id="import-goals"
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) importGoals.mutate(f);
                e.target.value = "";
              }}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  aria-label="Importar/Exportar"
                  title="Importar/Exportar"
                  disabled={importFile.isPending}
                >
                  <FileSpreadsheet />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={exportFile.isPending}
                  onSelect={() => exportFile.mutate("values")}
                >
                  Exportar tela filtrada (Excel)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => document.getElementById("import-xlsx")?.click()}>
                  Importar planilha preenchida
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={exportFile.isPending}
                  onSelect={() => exportFile.mutate("goals")}
                >
                  Exportar metas (Excel)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => document.getElementById("import-goals")?.click()}>
                  Importar metas (Excel)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              aria-label="Novo mês"
              title="Novo mês"
              onClick={() => addMonth.mutate()}
            >
              <CalendarPlus />
            </Button>
            <Button
              size="icon"
              className="h-8 w-8"
              aria-label="Novo indicador"
              title="Novo indicador"
              onClick={() =>
                setDialog({
                  mode: "new",
                  draft: {
                    ...EMPTY_DRAFT,
                    sector: sel?.sector ?? "",
                    grp: sel?.grp ?? null,
                    companies: sel?.companies ?? [],
                  },
                })
              }
            >
              <Plus />
            </Button>
          </div>
        </div>
      </header>

      <main className="flex w-full min-w-0 flex-col gap-2 p-3 lg:min-h-0 lg:flex-1">
        {(notePresence.error || projectPresence.error) && <div role="alert" className="rounded border border-destructive px-3 py-2 text-sm text-destructive">
          <p>Não foi possível verificar todos os destaques de notas e projetos. {errorMessage(notePresence.error ?? projectPresence.error)}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={() => {
            if (notePresence.error) void notePresence.refetch();
            if (projectPresence.error) void projectPresence.refetch();
          }}>Verificar destaques novamente</Button>
        </div>}
        {projectPresence.data?.status === "requires_login" && !projectPresence.error && <p role="status" className="text-sm text-muted-foreground">Entre com Sprint Art pelo botão + para identificar os indicadores com projetos vinculados.</p>}
        {!!computed?.issues.length && (
          <p
            role={hasCalculationErrors ? "alert" : "status"}
            className={`shrink-0 rounded border px-3 py-2 text-sm ${hasCalculationErrors ? "border-destructive text-destructive" : "border-border text-muted-foreground"}`}
          >
            Há {computed.issues.length} apuração(ões) com dados pendentes ou que precisam de
            revisão. Abra o aviso do indicador para identificar os lançamentos de origem.
          </p>
        )}
        {/* Keep the summary's space reserved so selecting a value cannot move the
              table between the two clicks that start editing. */}
        <section aria-label="Resumo do indicador" className="min-w-0 shrink-0 space-y-2">
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-card px-3 py-1.5 sm:flex">
            <h2
              className="col-span-2 min-w-0 truncate text-xs font-medium leading-5 sm:flex-1 sm:text-sm"
              title={sel?.name}
            >
              {sel?.name ?? "Selecione um indicador para ver o gráfico"}
            </h2>
            {kpi?.issue ? (
              <CalculationIssue issue={kpi.issue} />
            ) : (
              <span
                className="min-w-0 truncate text-sm font-semibold tabular-nums sm:max-w-44"
                title={
                  sel && kpi?.cur != null ? formatValue(kpi.cur, sel.unit, sel.decimals) : undefined
                }
              >
                {sel && kpi?.cur != null ? formatValue(kpi.cur, sel.unit, sel.decimals) : "—"}
                {selectedValue?.overridden && <span className="ml-1 text-[10px] text-orange-600 dark:text-orange-400">Manual</span>}
              </span>
            )}
            <div className="flex shrink-0 items-center gap-3">
              <div className="flex gap-1">
                <IndicatorSearchDialog
                  indicators={indicators}
                  selectedIds={fIndicators}
                  onApply={applySearchSelection}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Editar indicador selecionado"
                  title="Editar indicador"
                  disabled={!sel}
                  onClick={() =>
                    sel && setDialog({ mode: "edit", id: sel.id, draft: draftFrom(sel) })
                  }
                >
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Configurar apuração"
                  title="Configurar apuração"
                  disabled={!sel}
                  onClick={() => setRulesFor(sel)}
                >
                  <Settings2 />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Metas do indicador selecionado"
                  title="Metas"
                  disabled={!sel}
                  onClick={() => setGoalsFor(sel)}
                >
                  <Target />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Excluir indicador selecionado"
                  title="Excluir indicador"
                  disabled={!sel}
                  onClick={() => setToDelete(sel)}
                >
                  <Trash2 />
                </Button>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2"
                disabled={!sel}
                aria-expanded={!!sel && showChart}
                aria-controls="indicator-analysis"
                onClick={() => setShowChart((open) => !open)}
              >
                {showChart && sel ? <ChevronUp /> : <ChartNoAxesCombined />}
                {showChart && sel ? "Ocultar gráfico" : "Ver gráfico"}
              </Button>
            </div>
          </div>
          {selectedValue?.calculated && selectedValue.description && (
            <details className="rounded border border-border bg-card px-3 py-2 text-sm">
              <summary className="cursor-pointer font-medium">
                Como este indicador é apurado
              </summary>
              <p className="mt-2">{selectedValue.description}</p>
              <p className="mt-1 text-muted-foreground">
                O resultado é atualizado a partir dos lançamentos de origem.
              </p>
            </details>
          )}
          {sel && kpi && showChart && (
            <div
              id="indicator-analysis"
              className="grid h-[32rem] min-w-0 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] gap-2 lg:h-72 lg:grid-cols-[320px_minmax(0,1fr)] lg:grid-rows-1"
            >
              <div className="min-h-0 min-w-0 overflow-y-auto break-words rounded-lg border border-border bg-card p-4">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">
                  {sel.sector}
                  {sel.grp ? ` · ${sel.grp}` : ""}
                </p>
                <div className="mt-3">
                  <p className="text-xs text-muted-foreground">
                    Valor atual {kpi.month ? `(${monthLabel(kpi.month)})` : ""}
                  </p>
                  {kpi.issue ? (
                    <CalculationIssue issue={kpi.issue} />
                  ) : (
                    <p className="text-2xl font-semibold tabular-nums">
                      {kpi.cur !== null ? formatValue(kpi.cur, sel.unit, sel.decimals) : "—"}
                    </p>
                  )}
                </div>
                <div className="mt-2">
                  <p className="text-xs text-muted-foreground">
                    Variação vs. mês anterior{" "}
                    {kpi.prevMonth ? `(${monthLabel(kpi.prevMonth)})` : ""}
                  </p>
                  {kpi.previousIssue ? (
                    <CalculationIssue issue={kpi.previousIssue} />
                  ) : kpi.varPct === null ? (
                    <p className="flex items-center gap-1 text-lg text-muted-foreground">
                      <Minus className="h-4 w-4" />
                      sem base válida
                    </p>
                  ) : (
                    <p className="flex items-center gap-1 text-lg font-medium tabular-nums">
                      {kpi.varPct > 0 ? (
                        <ArrowUpRight className="h-5 w-5 text-primary" />
                      ) : kpi.varPct < 0 ? (
                        <ArrowDownRight className="h-5 w-5 text-primary" />
                      ) : (
                        <Minus className="h-5 w-5" />
                      )}
                      {(kpi.varPct * 100).toLocaleString("pt-BR", {
                        maximumFractionDigits: 1,
                        minimumFractionDigits: 1,
                      })}
                      %
                    </p>
                  )}
                </div>
                <div className="mt-3">
                  <p className="text-xs text-muted-foreground">
                    Meta{" "}
                    {kpiGoal
                      ? `(${DIRECTIONS.find((x) => x.value === kpiGoal.direction)?.symbol} ${formatValue(kpiGoal.target, sel.unit, sel.decimals)})`
                      : ""}
                  </p>
                  {kpiGoal ? (
                    <>
                      <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className={`h-full rounded-full ${STATUS_BG[kpiStatus]}`}
                          style={{ width: `${Math.max(0, Math.min(1, kpiAch ?? 0)) * 100}%` }}
                        />
                      </div>
                      <p className="mt-1 flex items-center gap-1.5 text-sm tabular-nums">
                        <Dot s={kpiStatus} />
                        {kpiAch !== null
                          ? `${(kpiAch * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% da meta`
                          : "sem valor para comparar"}{" "}
                        · {STATUS_LABEL[kpiStatus]}
                      </p>
                    </>
                  ) : (
                    <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                      <Dot s="none" />
                      sem meta cadastrada
                    </p>
                  )}
                </div>
              </div>
              <div className="relative min-h-0 min-w-0 rounded-lg border border-border bg-card">
                <div className="absolute inset-3 sm:inset-4">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ left: 10, right: 20, top: 10 }}>
                      <CartesianGrid stroke="var(--border)" vertical={false} />
                      <XAxis
                        dataKey="month"
                        tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
                      />
                      <YAxis
                        width={90}
                        tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                        tickFormatter={(v) =>
                          formatValue(v, sel.unit, sel.unit === "percentual" ? 0 : sel.decimals)
                        }
                      />
                      <Tooltip
                        formatter={(v: number) => formatValue(v, sel.unit, sel.decimals)}
                        contentStyle={{
                          backgroundColor: "var(--card)",
                          borderColor: "var(--border)",
                          color: "var(--foreground)",
                        }}
                        labelStyle={{ color: "var(--foreground)" }}
                        itemStyle={{ color: "var(--foreground)" }}
                      />
                      <Line
                        type="monotone"
                        dataKey="value"
                        name={sel.name}
                        stroke="var(--primary)"
                        strokeWidth={2}
                        dot={{ r: 3 }}
                        connectNulls={false}
                      />
                      <Line
                        type="stepAfter"
                        dataKey="goal"
                        name="Meta"
                        stroke="var(--muted-foreground)"
                        strokeWidth={1.5}
                        strokeDasharray="5 4"
                        dot={false}
                        connectNulls={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}
        </section>

        {searchIndicators.length > 0 && (
          <section
            aria-label="Indicadores selecionados na busca"
            className="shrink-0 space-y-2 rounded-lg border border-border bg-card px-3 py-2"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium">
                {searchIndicators.length} indicador(es) selecionado(s)
              </p>
              <Button
                variant="ghost"
                size="sm"
                className="h-7"
                onClick={() => applySearchSelection([])}
              >
                Mostrar todos
              </Button>
            </div>
            <div className="flex max-h-28 flex-wrap gap-2 overflow-y-auto">
              {searchIndicators.map((indicator) => (
                <span
                  key={indicator.id}
                  className="inline-flex max-w-full items-center gap-1 rounded-md bg-secondary py-1 pl-2 pr-1 text-xs"
                >
                  <span className="truncate" title={`${indicator.name} · ${indicator.sector}`}>
                    {indicator.name}
                  </span>
                  <button
                    type="button"
                    className="shrink-0 rounded p-0.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`Remover ${indicator.name} da seleção`}
                    title="Remover da seleção"
                    onClick={() => removeSearchIndicator(indicator.id)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
          </section>
        )}

        <section
          ref={scrollRef}
          aria-label="Tabela de indicadores"
          tabIndex={0}
          className="max-h-[75dvh] min-h-48 min-w-0 flex-1 overflow-auto rounded-lg border border-border bg-card lg:max-h-none"
        >
          <table className="indicator-table w-full border-collapse">
            <thead className="bg-secondary">
              <tr>
                <th className="sticky left-0 top-0 z-30 min-w-44 bg-secondary px-3 py-1 text-left font-medium sm:min-w-[360px]">
                  <div className="flex items-center justify-between gap-2">
                    <span>Indicador</span>
                    {toolbarHidden && (
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-7 w-7 shrink-0"
                        aria-label="Mostrar barra de ferramentas"
                        title="Mostrar barra de ferramentas"
                        onClick={showToolbar}
                      >
                        <PanelTopOpen />
                      </Button>
                    )}
                  </div>
                </th>
                {visibleMonths.map((m) => (
                  <th
                    key={m}
                    className="sticky top-0 z-20 min-w-[110px] bg-secondary px-1.5 py-1 text-right font-medium"
                  >
                    {monthLabel(m)}
                  </th>
                ))}
                {visibleYears.map((year) => (
                  <th
                    key={year}
                    className="sticky top-0 z-20 min-w-[120px] bg-secondary px-1.5 py-1 text-right font-medium"
                  >
                    Total {year}
                  </th>
                ))}
                <th className="sticky top-0 z-20 bg-secondary px-3 py-2 text-left font-medium">
                  Empresa
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td
                    colSpan={visibleMonths.length + visibleYears.length + 2}
                    className="p-6 text-center text-muted-foreground"
                  >
                    Nenhum indicador para os filtros escolhidos.
                  </td>
                </tr>
              )}
              {rows.map((i) => {
                if (i.kind === "sector")
                  return (
                    <tr key={i.id} className="bg-sector">
                      <td
                        className="sticky left-0 z-10 max-w-44 break-words bg-sector px-3 py-1 font-semibold text-sector-foreground sm:max-w-[360px]"
                        colSpan={1}
                      >
                        {i.name}
                      </td>
                      <td
                        colSpan={visibleMonths.length + visibleYears.length + 1}
                        className="bg-sector"
                      />
                    </tr>
                  );
                const isGroup = i.kind === "group";
                const active = i.id === (editing?.id ?? selected);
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
                            rule.indicator_id === i.id &&
                            rule.cadence === "monthly" &&
                            rule.expression !== null,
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
                            setDialog({ mode: "edit", id: i.id, draft: draftFrom(i) });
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
                              onOpenOverride({ indicator: i, month: m });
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
                                      data?.measurements.find(
                                        (c) => c.indicator_id === i.id && c.month === m,
                                      )?.text_value ??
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
                              {!isGroup && <button type="button" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-sm focus-visible:ring-1 focus-visible:ring-ring ${projectsAt?.has(`${i.id}|${m}`) ? PRESENT_MARKER_COLOR : "text-muted-foreground hover:text-primary"}`} aria-label={`Projetos de ${i.name} em ${monthLabel(m)}`} aria-busy={projectPresence.isFetching} title={projectsAt === null ? "A presença de projetos ainda não foi confirmada. Clique para consultar." : projectsAt.has(`${i.id}|${m}`) ? "Há projetos vinculados a este indicador e período" : "Criar projeto ou consultar projetos vinculados"} onClick={(event) => {
                                event.stopPropagation();
                                onOpenProject({ indicatorId: i.id, month: m });
                              }} onDoubleClick={(event) => event.stopPropagation()}><Plus className="h-3.5 w-3.5" strokeWidth={projectsAt?.has(`${i.id}|${m}`) ? 3 : 2} /></button>}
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
                              {v?.overridden && <button type="button" className="rounded border border-orange-500/50 px-1 text-[10px] font-semibold text-orange-600 dark:text-orange-400" title="Valor manual aplicado somente neste mês. Clique para editar ou usar o cálculo automático." onClick={(event) => {
                                event.stopPropagation();
                                onOpenOverride({ indicator: i, month: m });
                              }} onDoubleClick={(event) => event.stopPropagation()}>Manual</button>}
                              {!isGroup && (
                                <span className="inline-grid h-[1.2em] min-h-5 shrink-0 grid-rows-2 items-center justify-items-center">
                                  <button
                                    type="button"
                                    className={`flex h-full w-4 items-center justify-center rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${notesAt?.has(`${i.id}|${m}`) ? PRESENT_MARKER_COLOR : "text-muted-foreground hover:text-primary"}`}
                                    aria-label={`Informações de ${i.name} em ${monthLabel(m)}`}
                                    aria-busy={notePresence.isFetching}
                                    title={notesAt === null ? "A presença de informações ainda não foi confirmada. Clique para consultar." : notesAt.has(`${i.id}|${m}`) ? "Há informações salvas neste período" : "Adicionar ou editar informações do período"}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      onOpenNote({ indicator: i, month: m });
                                    }}
                                    onDoubleClick={(event) => event.stopPropagation()}
                                  >
                                    <Info className={INDICATOR_MARKER_SIZE} strokeWidth={notesAt?.has(`${i.id}|${m}`) ? 3 : 2} aria-hidden="true" />
                                  </button>
                                  {v?.num != null && !v.issue ? (
                                    <Dot s={goalStatus(v.num, goalAt(i.id, m))} />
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
              })}
            </tbody>
          </table>
        </section>
      </main>

      {rulesFor && data && (
        <RuleDialog
          indicator={rulesFor}
          data={data}
          onClose={() => setRulesFor(null)}
          onChanged={refresh}
        />
      )}
      {goalsFor && (
        <GoalsDialog
          indicator={goalsFor}
          goals={goals}
          years={years}
          onClose={() => setGoalsFor(null)}
          onChanged={() => qc.invalidateQueries({ queryKey: ["goals"] })}
        />
      )}
      {dialog && (
        <IndicatorDialog
          open
          title={dialog.mode === "new" ? "Novo indicador" : "Editar indicador"}
          initial={dialog.draft}
          sectors={sectors}
          onOpenChange={(o) => !o && setDialog(null)}
          onSave={(d) => saveIndicator.mutate({ draft: d, id: dialog.id })}
        />
      )}
      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir indicador?</AlertDialogTitle>
            <AlertDialogDescription>
              “{toDelete?.name}” e todo o seu histórico mensal serão removidos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => toDelete && deleteIndicator.mutate(toDelete.id)}>
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
});

const STATUS_BG: Record<Status, string> = {
  green: "bg-goal-green",
  yellow: "bg-goal-yellow",
  red: "bg-goal-red",
  none: "bg-goal-none",
};
const STATUS_LABEL: Record<Status, string> = {
  green: "meta atingida",
  yellow: "próximo da meta",
  red: "fora da meta",
  none: "sem meta",
};
const INDICATOR_MARKER_SIZE = "h-[0.45em] min-h-2 w-[0.45em] min-w-2";
const PRESENT_MARKER_COLOR = "text-orange-600 hover:text-orange-500 dark:text-orange-500 dark:hover:text-orange-400";
function Dot({ s }: { s: Status }) {
  return (
    <span
      aria-label={STATUS_LABEL[s]}
      title={STATUS_LABEL[s]}
      className={`inline-block ${INDICATOR_MARKER_SIZE} shrink-0 rounded-full ${STATUS_BG[s]}`}
    />
  );
}
