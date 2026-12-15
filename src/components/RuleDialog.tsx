import { useId, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  describeRule,
  ruleFor,
  type Expression,
  type PeriodSelection,
} from "@/lib/indicator-rules";
import type { Indicator, IndicatorData, IndicatorRule } from "@/lib/indicators";
import { prepareRule } from "@/lib/rule-input";
import { errorMessage, reportError } from "@/lib/errors";
import { monthLabel, MONTH_NAMES } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";

const selectClass = "h-9 min-w-0 rounded-md border border-input bg-background px-2 text-sm";
const emptySource = (): Expression => ({
  type: "indicator",
  indicatorId: "",
  period: { kind: "relative", offset: 0 },
});
const methods = [
  ["manual", "Lançamento de origem"],
  ["indicator", "Valor de outro indicador"],
  ["annual", "Total anual de outro indicador"],
  ["divide", "Proporção entre dois valores"],
  ["add", "Adição"],
  ["subtract", "Diferença"],
  ["multiply", "Multiplicação"],
  ["power", "Potência"],
  ["sum", "Soma de valores"],
  ["average", "Média de valores"],
  ["min", "Menor valor"],
  ["max", "Maior valor"],
  ["constant", "Valor fixo"],
] as const;
const operationKinds = ["add", "subtract", "multiply", "divide", "power"] as const;
const aggregateKinds = ["sum", "average", "min", "max"] as const;

function methodOf(expression: Expression | null): string {
  if (!expression) return "manual";
  if (expression.type === "operation") return expression.operator;
  if (expression.type === "aggregate") return expression.operation;
  return expression.type;
}
function expressionFor(method: string, current: Expression | null): Expression | null {
  if (method === "manual") return null;
  if (method === "indicator") return emptySource();
  if (method === "annual") return { type: "annual", indicatorId: "", yearOffset: 0 };
  if (method === "constant") return { type: "constant", value: NaN };
  const operator = operationKinds.find((value) => value === method);
  if (operator)
    return {
      type: "operation",
      operator,
      left: current?.type === "operation" ? current.left : emptySource(),
      right: current?.type === "operation" ? current.right : emptySource(),
    };
  const operation = aggregateKinds.find((value) => value === method);
  if (operation)
    return {
      type: "aggregate",
      operation,
      inputs: current?.type === "aggregate" ? current.inputs : [emptySource()],
    };
  throw new Error("Forma de apuração desconhecida: " + method);
}

function PeriodFields({
  value,
  onChange,
}: {
  value: PeriodSelection;
  onChange: (value: PeriodSelection) => void;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="grid gap-1 text-xs">
        Período de origem
        <select
          className={selectClass}
          value={value.kind}
          onChange={(event) => {
            if (event.target.value === "relative") onChange({ kind: "relative", offset: 0 });
            else if (event.target.value === "fixed") onChange({ kind: "fixed", month: "" });
            else onChange({ kind: "year_month", month: 1, yearOffset: 0 });
          }}
        >
          <option value="relative">Mesmo mês ou mês relativo</option>
          <option value="fixed">Mês específico</option>
          <option value="year_month">Mês do ano de apuração</option>
        </select>
      </label>
      {value.kind === "relative" && (
        <label className="grid gap-1 text-xs">
          Diferença em meses (0 = mesmo mês, −1 = anterior)
          <input
            className={selectClass}
            type="number"
            step={1}
            value={Number.isFinite(value.offset) ? value.offset : ""}
            onChange={(event) =>
              onChange({
                ...value,
                offset: event.target.value === "" ? NaN : Number(event.target.value),
              })
            }
          />
        </label>
      )}
      {value.kind === "fixed" && (
        <label className="grid gap-1 text-xs">
          Mês de origem
          <input
            className={selectClass}
            type="month"
            value={value.month.slice(0, 7)}
            onChange={(event) =>
              onChange({ ...value, month: event.target.value ? event.target.value + "-01" : "" })
            }
          />
        </label>
      )}
      {value.kind === "year_month" && (
        <>
          <label className="grid gap-1 text-xs">
            Mês do ano
            <select
              className={selectClass}
              value={value.month}
              onChange={(event) => onChange({ ...value, month: Number(event.target.value) })}
            >
              {MONTH_NAMES.map((name, index) => (
                <option key={name} value={index + 1}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs">
            Diferença em anos (0 = mesmo ano)
            <input
              className={selectClass}
              type="number"
              step={1}
              value={Number.isFinite(value.yearOffset) ? value.yearOffset : ""}
              onChange={(event) =>
                onChange({
                  ...value,
                  yearOffset: event.target.value === "" ? NaN : Number(event.target.value),
                })
              }
            />
          </label>
        </>
      )}
    </div>
  );
}

function ExpressionFields({
  expression,
  indicators,
  onChange,
  label,
  allowManual = false,
}: {
  expression: Expression | null;
  indicators: Indicator[];
  onChange: (expression: Expression | null) => void;
  label: string;
  allowManual?: boolean;
}) {
  const inputId = useId();
  const set = (value: Expression) => onChange(value);
  return (
    <fieldset className="min-w-0 space-y-2 rounded border border-border p-3">
      <legend className="px-1 text-sm font-medium">{label}</legend>
      <label className="grid gap-1 text-xs" htmlFor={inputId}>
        Forma de apuração
        <select
          id={inputId}
          className={selectClass}
          value={methodOf(expression)}
          onChange={(event) => onChange(expressionFor(event.target.value, expression))}
        >
          {expression?.type === "unresolved" && (
            <option value="unresolved" disabled>
              Origem não definida
            </option>
          )}
          {methods
            .filter(([kind]) => allowManual || kind !== "manual")
            .map(([kind, name]) => (
              <option key={kind} value={kind}>
                {name}
              </option>
            ))}
        </select>
      </label>
      {!expression && (
        <p className="text-xs text-muted-foreground">
          O valor é informado diretamente ou importado.
        </p>
      )}
      {expression?.type === "unresolved" && (
        <p role="alert" className="text-xs text-destructive">
          A definição original perdeu esta origem. Selecione a forma de apuração e informe o
          indicador e o período corretos. O resultado está bloqueado enquanto essa origem não for
          definida.
        </p>
      )}
      {(expression?.type === "indicator" || expression?.type === "annual") && (
        <label className="grid gap-1 text-xs">
          Indicador de origem
          <select
            className={selectClass}
            value={expression.indicatorId}
            onChange={(event) => set({ ...expression, indicatorId: event.target.value })}
          >
            <option value="">Selecione um indicador</option>
            {indicators
              .filter((indicator) => indicator.kind !== "sector")
              .map((indicator) => (
                <option key={indicator.id} value={indicator.id}>
                  {indicator.name}
                </option>
              ))}
          </select>
        </label>
      )}
      {expression?.type === "indicator" && (
        <PeriodFields
          value={expression.period}
          onChange={(period) => set({ ...expression, period })}
        />
      )}
      {expression?.type === "annual" && (
        <label className="grid gap-1 text-xs">
          Diferença em anos (0 = mesmo ano)
          <input
            className={selectClass}
            type="number"
            step={1}
            value={Number.isFinite(expression.yearOffset) ? expression.yearOffset : ""}
            onChange={(event) =>
              set({
                ...expression,
                yearOffset: event.target.value === "" ? NaN : Number(event.target.value),
              })
            }
          />
        </label>
      )}
      {expression?.type === "constant" && (
        <label className="grid gap-1 text-xs">
          Valor fixo
          <input
            className={selectClass}
            type="number"
            step="any"
            value={Number.isFinite(expression.value) ? expression.value : ""}
            onChange={(event) =>
              set({
                ...expression,
                value: event.target.value === "" ? NaN : Number(event.target.value),
              })
            }
          />
        </label>
      )}
      {expression?.type === "operation" && (
        <div className="grid gap-2">
          <ExpressionFields
            expression={expression.left}
            indicators={indicators}
            label={expression.operator === "divide" ? "Valor apurado" : "Primeiro valor"}
            onChange={(left) => {
              if (left) set({ ...expression, left });
            }}
          />
          <ExpressionFields
            expression={expression.right}
            indicators={indicators}
            label={expression.operator === "divide" ? "Base de comparação" : "Segundo valor"}
            onChange={(right) => {
              if (right) set({ ...expression, right });
            }}
          />
        </div>
      )}
      {expression?.type === "aggregate" && (
        <div className="space-y-2">
          {expression.inputs.map((input, index) => (
            <div key={index}>
              <ExpressionFields
                expression={input}
                indicators={indicators}
                label={`Origem ${index + 1}`}
                onChange={(next) => {
                  if (next)
                    set({
                      ...expression,
                      inputs: expression.inputs.map((item, position) =>
                        position === index ? next : item,
                      ),
                    });
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  set({
                    ...expression,
                    inputs: expression.inputs.filter((_, position) => position !== index),
                  })
                }
              >
                Remover origem {index + 1}
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => set({ ...expression, inputs: [...expression.inputs, emptySource()] })}
          >
            Adicionar origem
          </Button>
        </div>
      )}
    </fieldset>
  );
}

export function RuleDialog({
  indicator,
  data,
  onClose,
  onChanged,
}: {
  indicator: Indicator;
  data: IndicatorData;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const [cadence, setCadence] = useState<IndicatorRule["cadence"]>("monthly");
  const [period, setPeriod] = useState("");
  const find = (nextCadence: IndicatorRule["cadence"], nextPeriod: string) =>
    ruleFor(data.rules, indicator.id, nextCadence, nextPeriod)?.expression ?? null;
  const [expression, setExpression] = useState<Expression | null>(() => find("monthly", ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options =
    cadence === "monthly"
      ? data.periods.map((item) => item.month)
      : [...new Set(data.periods.map((item) => item.month.slice(0, 4)))];
  const select = (nextCadence: IndicatorRule["cadence"], nextPeriod: string) => {
    setCadence(nextCadence);
    setPeriod(nextPeriod);
    setExpression(find(nextCadence, nextPeriod));
    setError(null);
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const rule = prepareRule({ indicator_id: indicator.id, cadence, period, expression }, data);
      const { error: failure } = await supabase.from("indicator_rules").upsert(rule);
      if (failure) throw failure;
      await onChanged();
      toast.success("Apuração salva");
      onClose();
    } catch (failure) {
      reportError("Erro ao salvar apuração", failure, {
        indicatorId: indicator.id,
        cadence,
        period,
      });
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };
  const current = ruleFor(data.rules, indicator.id, cadence, period);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Apuração · {indicator.name}</DialogTitle>
          <DialogDescription>
            Relacione os indicadores de origem pelo nome. Resultados são atualizados quando os
            lançamentos mudam.
          </DialogDescription>
        </DialogHeader>
        <fieldset disabled={busy} className="max-h-[65dvh] space-y-3 overflow-y-auto pr-1">
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-xs">
              Apuração
              <select
                className={selectClass}
                value={cadence}
                onChange={(event) => select(event.target.value as IndicatorRule["cadence"], "")}
              >
                <option value="monthly">Mensal</option>
                <option value="annual">Total anual</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs">
              Vigência
              <select
                className={selectClass}
                value={period}
                onChange={(event) => select(cadence, event.target.value)}
              >
                <option value="">
                  {cadence === "monthly" ? "Todos os meses" : "Todos os anos"}
                </option>
                {options.map((item) => (
                  <option key={item} value={item}>
                    {cadence === "monthly" ? monthLabel(item) : item}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="text-xs text-muted-foreground">
            Definições de um período específico têm prioridade sobre a definição geral.
          </p>
          {cadence === "annual" && (
            <p className="text-xs text-muted-foreground">
              No total anual, os meses relativos usam janeiro como referência. Use “Mês do ano de
              apuração” para escolher outro mês pelo nome.
            </p>
          )}
          {current?.expression && (
            <details className="text-xs">
              <summary className="cursor-pointer">Apuração atual</summary>
              <p>{describeRule(current.expression, data.indicators)}</p>
            </details>
          )}
          <ExpressionFields
            expression={expression}
            indicators={data.indicators}
            onChange={setExpression}
            label="Apuração do indicador"
            allowManual
          />
        </fieldset>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={busy} onClick={() => void save()}>
            Salvar apuração
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
