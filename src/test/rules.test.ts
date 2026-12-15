import { describe, expect, it } from "vitest";
import { variation, parseInput, formatValue } from "@/lib/format";
import { compute } from "@/lib/compute";
import { dataset, measurement, rule, source } from "./indicator-fixtures";

describe("Preserved numeric rules", () => {
  it.each([
    ["sum", 15],
    ["average", 7.5],
    ["min", 5],
    ["max", 10],
  ] as const)("preserves %s on numeric source records", (operation, expected) => {
    const data = dataset(
      [measurement("a", 10), measurement("b", 5)],
      [rule("ratio", { type: "aggregate", operation, inputs: [source("a"), source("b")] })],
    );
    expect(compute(data).values.get("ratio|2026-01-01")?.num).toBe(expected);
  });
  it.each([
    ["add", 15],
    ["subtract", 5],
    ["multiply", 50],
    ["divide", 2],
    ["power", 100000],
  ] as const)("preserves arithmetic operation %s", (operator, expected) => {
    const data = dataset(
      [measurement("a", 10), measurement("b", 5)],
      [rule("ratio", { type: "operation", operator, left: source("a"), right: source("b") })],
    );
    expect(compute(data).values.get("ratio|2026-01-01")?.num).toBe(expected);
  });
  it("variation requires valid values", () => {
    expect(variation(110, null)).toBeNull();
    expect(variation(110, 0)).toBeNull();
    expect(variation(90, 100)).toBeCloseTo(-0.1);
  });
  it("preserves localized percentages and money", () => {
    expect(parseInput("12,5", "percentual")).toEqual({ num: 0.125 });
    expect(parseInput("R$ 1.234,56", "moeda")).toEqual({ num: 1234.56 });
  });
  it("an empty value is not zero", () => {
    expect(parseInput("", "moeda")).toBeNull();
    expect(formatValue(null, "moeda", 2)).toBe("");
  });
});
