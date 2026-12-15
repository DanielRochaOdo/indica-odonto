BEGIN;

CREATE TABLE public.indicator_notes (
  indicator_id uuid NOT NULL REFERENCES public.indicators(id) ON DELETE CASCADE,
  month date NOT NULL REFERENCES public.periods(month) ON DELETE CASCADE,
  content text NOT NULL CHECK (content ~ '[^[:space:]]'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (indicator_id, month)
);

CREATE FUNCTION public.set_indicator_note_updated_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.created_at := OLD.created_at;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END $$;

CREATE TRIGGER set_indicator_note_updated_at
BEFORE UPDATE ON public.indicator_notes
FOR EACH ROW EXECUTE FUNCTION public.set_indicator_note_updated_at();

ALTER TABLE public.indicator_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "signed in access" ON public.indicator_notes
FOR ALL TO authenticated USING (true) WITH CHECK (true);
REVOKE ALL ON public.indicator_notes FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.indicator_notes TO authenticated;
GRANT ALL ON public.indicator_notes TO service_role;
REVOKE ALL ON FUNCTION public.set_indicator_note_updated_at() FROM PUBLIC;

COMMENT ON TABLE public.indicator_notes IS 'Informações complementares por indicador e mês. Independentes dos valores importados e dos resultados calculados.';
COMMENT ON COLUMN public.indicator_notes.updated_at IS 'Versão temporal usada pela aplicação para rejeitar gravações sobre informações alteradas durante a edição.';

NOTIFY pgrst, 'reload schema';
COMMIT;
