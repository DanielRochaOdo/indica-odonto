import { useState } from "react";
import { Search } from "lucide-react";
import type { Indicator } from "@/lib/indicators";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");

export function IndicatorSearchDialog({
  indicators,
  selectedIds,
  onApply,
}: {
  indicators: Indicator[];
  selectedIds: string[];
  onApply: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const terms = normalize(search).trim().split(/\s+/);
  const results = indicators.filter(
    (indicator) =>
      indicator.kind === "indicator" &&
      terms.every((term) => normalize(`${indicator.name} ${indicator.sector}`).includes(term)),
  );
  const changeOpen = (next: boolean) => {
    if (next) {
      setDraft(selectedIds);
      setSearch("");
    }
    setOpen(next);
  };
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          aria-label="Buscar indicador"
          title={
            selectedIds.length
              ? `Buscar indicadores · ${selectedIds.length} selecionados`
              : "Buscar indicadores"
          }
        >
          <Search />
        </Button>
      </DialogTrigger>
      <DialogContent className="overflow-hidden p-0">
        <DialogHeader className="px-4 pt-5 pr-10">
          <DialogTitle>Buscar indicadores</DialogTitle>
          <DialogDescription>
            Busque pelo nome ou setor e marque quantos indicadores precisar. Reabra a busca para
            adicionar ou remover itens da seleção.
          </DialogDescription>
        </DialogHeader>
        <div className="px-4">
          <Input
            type="search"
            aria-label="Nome ou setor do indicador"
            placeholder="Digite o nome do indicador..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div
          role="group"
          aria-label="Resultados da busca"
          className="max-h-[45dvh] overflow-y-auto px-2"
        >
          {results.length === 0 && (
            <p className="py-6 text-center text-sm">Nenhum indicador encontrado.</p>
          )}
          {results.map((indicator) => (
            <label
              key={indicator.id}
              className={`flex cursor-pointer items-start gap-3 rounded-md px-3 py-3 hover:bg-accent ${draft.includes(indicator.id) ? "bg-accent/60" : ""}`}
            >
              <Checkbox
                className="mt-0.5"
                checked={draft.includes(indicator.id)}
                onCheckedChange={(checked) =>
                  setDraft((current) =>
                    checked === true
                      ? [...current, indicator.id]
                      : current.filter((id) => id !== indicator.id),
                  )
                }
              />
              <span className="flex min-w-0 flex-col gap-1">
                <span className="text-sm font-medium">{indicator.name}</span>
                <span className="text-xs text-muted-foreground">
                  {[indicator.sector, indicator.grp].filter(Boolean).join(" · ")}
                </span>
              </span>
            </label>
          ))}
        </div>
        <div className="space-y-3 border-t px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm" aria-live="polite">
              {draft.length
                ? `${draft.length} indicador(es) selecionado(s)`
                : "Sem seleção: exibir todos os indicadores."}
            </p>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                title="Selecionar todos os resultados da busca"
                disabled={results.every((indicator) => draft.includes(indicator.id))}
                onClick={() =>
                  setDraft((current) => [
                    ...new Set([...current, ...results.map((indicator) => indicator.id)]),
                  ])
                }
              >
                Marcar todos
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!draft.length}
                onClick={() => setDraft([])}
              >
                Limpar seleção
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={() => {
                onApply(draft);
                setOpen(false);
              }}
            >
              {draft.length ? "Aplicar seleção" : "Mostrar todos"}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
