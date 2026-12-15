import { describeCalculationError, type CalculationError } from "@/lib/calculation-errors";

/** The full diagnosis is available to mouse, touch and keyboard users. */
export function CalculationIssue({ issue }: { issue: CalculationError }) {
  return (
    <details
      className={`inline-block max-w-72 whitespace-normal text-left text-xs ${issue.severity === "pending" ? "text-muted-foreground" : "text-destructive"}`}
      onClick={(event) => event.stopPropagation()}
    >
      <summary
        className="cursor-pointer font-semibold"
        aria-label={`Ver pendência: ${describeCalculationError(issue)}`}
      >
        {issue.code === "invalid_rule"
          ? "Revisar apuração"
          : issue.code === "zero_base"
            ? "Sem base para apuração"
            : issue.severity === "pending"
              ? "Aguardando dados"
              : "Revisar dados"}
      </summary>
      <p className="mt-1 break-words font-normal">{describeCalculationError(issue)}</p>
    </details>
  );
}
