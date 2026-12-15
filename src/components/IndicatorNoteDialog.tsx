import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Indicator } from "@/lib/indicators";
import { loadIndicatorNote, saveIndicatorNote, type IndicatorNote } from "@/lib/indicator-notes";
import { errorMessage, reportError } from "@/lib/errors";
import { monthLabel } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function IndicatorNoteDialog({
  indicator,
  month,
  onClose,
}: {
  indicator: Indicator;
  month: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [saving, setSaving] = useState(false);
  const queryKey = ["indicator-note", indicator.id, month];
  const query = useQuery({
    queryKey,
    queryFn: () => loadIndicatorNote(indicator.id, month),
    staleTime: 0,
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  useEffect(() => {
    if (query.error)
      reportError("Erro ao carregar informações", query.error, {
        indicatorId: indicator.id,
        indicatorName: indicator.name,
        month,
      });
  }, [query.error, indicator.id, indicator.name, month]);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Informações · {indicator.name}</DialogTitle>
          <DialogDescription>
            {monthLabel(month)} · As alterações são salvas somente ao clicar em OK.
          </DialogDescription>
        </DialogHeader>
        {query.isPending || query.isFetching ? (
          <p role="status" className="py-4 text-sm text-muted-foreground">
            Carregando informações...
          </p>
        ) : query.error ? (
          <div className="space-y-3">
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(query.error)}
            </p>
            <Button variant="outline" onClick={() => void query.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : query.data !== undefined ? (
          <IndicatorNoteForm
            indicator={indicator}
            month={month}
            initial={query.data}
            saving={saving}
            setSaving={setSaving}
            onClose={onClose}
            onSaved={(note) => {
              client.setQueryData(queryKey, note);
              void client.invalidateQueries({ queryKey: ["indicator-note-presence"] });
              onClose();
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function IndicatorNoteForm({
  indicator,
  month,
  initial,
  saving,
  setSaving,
  onClose,
  onSaved,
}: {
  indicator: Indicator;
  month: string;
  initial: IndicatorNote | null;
  saving: boolean;
  setSaving: (value: boolean) => void;
  onClose: () => void;
  onSaved: (note: IndicatorNote | null) => void;
}) {
  const [content, setContent] = useState(initial?.content ?? "");
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const note = await saveIndicatorNote(indicator.id, month, initial, content);
      onSaved(note);
    } catch (failure) {
      setError(
        reportError("Erro ao salvar informações", failure, {
          indicatorId: indicator.id,
          indicatorName: indicator.name,
          month,
        }),
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <label className="space-y-2 text-sm font-medium">
        <span>Informações do período</span>
        <Textarea
          className="min-h-40"
          value={content}
          onChange={(event) => setContent(event.target.value)}
          disabled={saving}
          placeholder="Adicione observações, justificativas ou detalhes deste indicador neste mês."
        />
      </label>
      <p className="text-xs text-muted-foreground">
        Para remover as informações, apague o texto e confirme em OK.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" disabled={saving} onClick={onClose}>
          Cancelar
        </Button>
        <Button disabled={saving} onClick={() => void save()}>
          {saving ? "Salvando..." : "OK"}
        </Button>
      </DialogFooter>
    </>
  );
}
