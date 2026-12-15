export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  )
    return error.message;
  return String(error);
}

/** Keep the original exception and operation context available for diagnosis. */
export function reportError(
  operation: string,
  error: unknown,
  context: Record<string, unknown> = {},
): string {
  console.error(`[Indicadores] ${operation}`, { ...context, error });
  return `${operation}: ${errorMessage(error)}`;
}
