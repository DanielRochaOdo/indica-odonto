export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      indicator_value_overrides: {
        Row: {
          indicator_id: string; month: string; num_value: number | null; text_value: string | null;
          created_at: string; updated_at: string; created_by: string; updated_by: string;
        };
        Insert: {
          indicator_id: string; month: string; num_value?: number | null; text_value?: string | null;
          created_at?: string; updated_at?: string; created_by?: string; updated_by?: string;
        };
        Update: {
          num_value?: number | null; text_value?: string | null;
        };
        Relationships: [
          { foreignKeyName: "indicator_value_overrides_indicator_id_fkey"; columns: ["indicator_id"]; isOneToOne: false; referencedRelation: "indicators"; referencedColumns: ["id"] },
          { foreignKeyName: "indicator_value_overrides_month_fkey"; columns: ["month"]; isOneToOne: false; referencedRelation: "periods"; referencedColumns: ["month"] },
        ];
      };
      indicator_notes: {
        Row: {
          indicator_id: string;
          month: string;
          content: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          indicator_id: string;
          month: string;
          content: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          indicator_id?: string;
          month?: string;
          content?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "indicator_notes_indicator_id_fkey";
            columns: ["indicator_id"];
            isOneToOne: false;
            referencedRelation: "indicators";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "indicator_notes_month_fkey";
            columns: ["month"];
            isOneToOne: false;
            referencedRelation: "periods";
            referencedColumns: ["month"];
          },
        ];
      };
      indicator_measurements: {
        Row: {
          indicator_id: string;
          month: string;
          num_value: number | null;
          text_value: string | null;
        };
        Insert: {
          indicator_id: string;
          month: string;
          num_value?: number | null;
          text_value?: string | null;
        };
        Update: {
          indicator_id?: string;
          month?: string;
          num_value?: number | null;
          text_value?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "indicator_measurements_indicator_id_fkey";
            columns: ["indicator_id"];
            isOneToOne: false;
            referencedRelation: "indicators";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "indicator_measurements_month_fkey";
            columns: ["month"];
            isOneToOne: false;
            referencedRelation: "periods";
            referencedColumns: ["month"];
          },
        ];
      };
      indicator_rules: {
        Row: { indicator_id: string; cadence: string; period: string; expression: Json | null };
        Insert: { indicator_id: string; cadence: string; period?: string; expression: Json | null };
        Update: {
          indicator_id?: string;
          cadence?: string;
          period?: string;
          expression?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: "indicator_rules_indicator_id_fkey";
            columns: ["indicator_id"];
            isOneToOne: false;
            referencedRelation: "indicators";
            referencedColumns: ["id"];
          },
        ];
      };
      indicator_rule_dependencies: {
        Row: { indicator_id: string; cadence: string; period: string; source_indicator_id: string };
        Insert: {
          indicator_id: string;
          cadence: string;
          period: string;
          source_indicator_id: string;
        };
        Update: {
          indicator_id?: string;
          cadence?: string;
          period?: string;
          source_indicator_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "indicator_rule_dependencies_source_indicator_id_fkey";
            columns: ["source_indicator_id"];
            isOneToOne: false;
            referencedRelation: "indicators";
            referencedColumns: ["id"];
          },
        ];
      };
      cells: {
        Row: {
          formula: string | null;
          indicator_id: string;
          month: string;
          num_value: number | null;
          text_value: string | null;
        };
        Insert: {
          formula?: string | null;
          indicator_id: string;
          month: string;
          num_value?: number | null;
          text_value?: string | null;
        };
        Update: {
          formula?: string | null;
          indicator_id?: string;
          month?: string;
          num_value?: number | null;
          text_value?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "cells_indicator_id_fkey";
            columns: ["indicator_id"];
            isOneToOne: false;
            referencedRelation: "indicators";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cells_month_fkey";
            columns: ["month"];
            isOneToOne: false;
            referencedRelation: "periods";
            referencedColumns: ["month"];
          },
        ];
      };
      goals: {
        Row: {
          company: string;
          created_at: string;
          direction: string;
          id: string;
          indicator_id: string;
          note: string | null;
          period: string;
          target: number;
          tolerance: number;
        };
        Insert: {
          company?: string;
          created_at?: string;
          direction?: string;
          id?: string;
          indicator_id: string;
          note?: string | null;
          period?: string;
          target: number;
          tolerance?: number;
        };
        Update: {
          company?: string;
          created_at?: string;
          direction?: string;
          id?: string;
          indicator_id?: string;
          note?: string | null;
          period?: string;
          target?: number;
          tolerance?: number;
        };
        Relationships: [
          {
            foreignKeyName: "goals_indicator_id_fkey";
            columns: ["indicator_id"];
            isOneToOne: false;
            referencedRelation: "indicators";
            referencedColumns: ["id"];
          },
        ];
      };
      indicators: {
        Row: {
          bold: boolean;
          companies: string[];
          created_at: string;
          decimals: number;
          grp: string | null;
          id: string;
          indent: number;
          kind: string;
          name: string;
          position: number;
          rgr: boolean;
          rid: boolean;
          rmr: boolean;
          sector: string;
          sheet_row: number | null;
          total_formula: string | null;
          unit: string;
        };
        Insert: {
          bold?: boolean;
          companies?: string[];
          created_at?: string;
          decimals?: number;
          grp?: string | null;
          id?: string;
          indent?: number;
          kind?: string;
          name: string;
          position?: number;
          rgr?: boolean;
          rid?: boolean;
          rmr?: boolean;
          sector?: string;
          sheet_row?: number | null;
          total_formula?: string | null;
          unit?: string;
        };
        Update: {
          bold?: boolean;
          companies?: string[];
          created_at?: string;
          decimals?: number;
          grp?: string | null;
          id?: string;
          indent?: number;
          kind?: string;
          name?: string;
          position?: number;
          rgr?: boolean;
          rid?: boolean;
          rmr?: boolean;
          sector?: string;
          sheet_row?: number | null;
          total_formula?: string | null;
          unit?: string;
        };
        Relationships: [];
      };
      periods: {
        Row: {
          month: string;
          sheet_col: string | null;
        };
        Insert: {
          month: string;
          sheet_col?: string | null;
        };
        Update: {
          month?: string;
          sheet_col?: string | null;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      valid_indicator_expression: { Args: { node: Json }; Returns: boolean };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
