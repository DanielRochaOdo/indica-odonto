import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Indicator, IndicatorData } from "@/lib/indicators";
import { loadAll } from "@/lib/data";
import { compute } from "@/lib/compute";
import { saveIndicatorOverride } from "@/lib/indicator-overrides";
import { formatValue, monthLabel, toEditString } from "@/lib/format";
import { reportError, errorMessage } from "@/lib/errors";
import { describeCalculationError } from "@/lib/calculation-errors";
import { NativeDialog } from "@/components/ui/native-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function IndicatorOverrideDialog({ indicator, month, onClose }: {
  indicator: Indicator; month: string; onClose: () => void;
}) {
  const client = useQueryClient();
  const [saving, setSaving] = useState(false);
  const query = useQuery({
    queryKey: ["indicator-override-editor", indicator.id, month],
    queryFn: async () => {
      const data = await loadAll();
      if (!data.indicators.some((item) => item.id === indicator.id) || !data.periods.some((item) => item.month === month))
        throw new Error("O indicador ou o mês não está mais disponível. Atualize o painel.");
      return data;
    },
    staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  useEffect(() => {
    if (query.error) reportError("Erro ao carregar edição do valor manual", query.error, { indicatorId: indicator.id, month });
  }, [query.error, indicator.id, month]);
  return <NativeDialog title={`Valor manual · ${indicator.name}`} description={`${monthLabel(month)} · Substitui o cálculo somente neste mês.`} busy={saving} onClose={onClose}>
    {query.isPending || query.isFetching ? <p role="status">Carregando valor e apuração atuais...</p>
      : query.error ? <div className="space-y-3"><p role="alert" className="text-destructive">{errorMessage(query.error)}</p><Button variant="outline" onClick={() => void query.refetch()}>Tentar novamente</Button></div>
      : query.data ? <OverrideForm indicator={query.data.indicators.find((item) => item.id === indicator.id)!} month={month} data={query.data} saving={saving} setSaving={setSaving} onClose={onClose} onSaved={() => {
        void client.invalidateQueries({ queryKey: ["all"] });
        onClose();
      }} /> : null}
  </NativeDialog>;
}

function OverrideForm({ indicator, month, data, saving, setSaving, onClose, onSaved }: {
  indicator: Indicator; month: string; data: IndicatorData; saving: boolean;
  setSaving: (value: boolean) => void; onClose: () => void; onSaved: () => void;
}) {
  const initial = data.overrides.find((row) => row.indicator_id === indicator.id && row.month === month) ?? null;
  const automatic = useMemo(() => compute({ ...data, overrides: data.overrides.filter((row) => row !== initial) }).values.get(`${indicator.id}|${month}`), [data, initial, indicator.id, month]);
  const [text, setText] = useState(() => initial
    ? initial.num_value !== null ? toEditString(initial.num_value, indicator.unit) : initial.text_value!
    : automatic?.num != null ? toEditString(automatic.num, indicator.unit) : automatic?.text ?? "");
  const [error, setError] = useState<string | null>(null);
  const save = async (value: string | null) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await saveIndicatorOverride(indicator, month, initial, value);
      toast.success(value === null ? "Cálculo automático restaurado" : "Valor manual salvo para este mês");
      onSaved();
    } catch (failure) {
      setError(reportError("Erro ao alterar valor manual", failure, { indicatorId: indicator.id, indicatorName: indicator.name, month }));
    } finally {
      setSaving(false);
    }
  };
  return <>
    <div className="space-y-2 rounded-md border p-3 text-sm">
      <p className="font-medium">Apuração sem o valor manual</p>
      <p>{automatic?.issue ? describeCalculationError(automatic.issue) : automatic?.num != null ? formatValue(automatic.num, indicator.unit, indicator.decimals) : automatic?.text ?? "Aguardando dados"}</p>
      {automatic?.description && <p className="text-xs text-muted-foreground">{automatic.description}</p>}
    </div>
    <p className="text-sm text-muted-foreground">O valor informado será usado neste mês e nos resultados que dependem dele. A regra automática e os dados de origem serão preservados.</p>
    <label className="space-y-2 text-sm font-medium">
      <span>Valor manual de {monthLabel(month)}</span>
      <Input autoFocus value={text} disabled={saving} onChange={(event) => setText(event.target.value)} />
    </label>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      {initial && <Button variant="outline" disabled={saving} onClick={() => void save(null)}>Usar cálculo automático</Button>}
      <Button variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button>
      <Button disabled={saving} onClick={() => void save(text)}>{saving ? "Salvando..." : "Salvar valor manual"}</Button>
    </div>
  </>;
}
