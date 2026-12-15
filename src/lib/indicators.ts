import type { Expression } from "./indicator-rules";

/** Business entities, independent of file layouts. */
export interface Indicator {
  id: string;
  position: number;
  kind: string;
  name: string;
  sector: string;
  grp: string | null;
  bold: boolean;
  indent: number;
  unit: string;
  decimals: number;
  companies: string[];
  rmr: boolean;
  rid: boolean;
  rgr: boolean;
}

export interface Period {
  month: string;
}

export interface Measurement {
  indicator_id: string;
  month: string;
  num_value: number | null;
  text_value: string | null;
}

export interface IndicatorRule {
  indicator_id: string;
  cadence: "monthly" | "annual";
  /** Empty = recurring rule; otherwise a month (YYYY-MM-DD) or year (YYYY). */
  period: string;
  /** An explicit manual exception preserves historical entries of a calculated indicator. */
  expression: Expression | null;
}

export interface IndicatorData {
  indicators: Indicator[];
  periods: Period[];
  measurements: Measurement[];
  rules: IndicatorRule[];
  overrides: IndicatorValueOverride[];
}

export interface IndicatorValueOverride extends Measurement {
  created_at: string;
  updated_at: string;
  created_by: string;
  updated_by: string;
}
