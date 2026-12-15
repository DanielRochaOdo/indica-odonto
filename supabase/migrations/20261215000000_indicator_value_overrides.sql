BEGIN;

CREATE TABLE public.indicator_value_overrides (
  indicator_id uuid NOT NULL REFERENCES public.indicators(id) ON DELETE CASCADE,
  month date NOT NULL REFERENCES public.periods(month) ON DELETE CASCADE,
  num_value double precision,
  text_value text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by uuid NOT NULL,
  updated_by uuid NOT NULL,
  PRIMARY KEY (indicator_id, month),
  CHECK ((num_value IS NOT NULL) <> (text_value IS NOT NULL)),
  CHECK (num_value IS NULL OR num_value NOT IN ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8)),
  CHECK (text_value IS NULL OR (text_value ~ '[^[:space:]]' AND text_value !~ '^[[:space:]]*=')),
  CHECK (text_value IS NULL OR upper(btrim(text_value)) !~ '^#(DIV/0!|N/A|N/D|VALUE!|VALOR!|REF!|NAME[?]|NOME[?]|NUM!|NÚM!|NULL!|NULO!|SPILL!|CALC!|GETTING_DATA)$')
);

CREATE FUNCTION public.stamp_indicator_value_override() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre no sistema para alterar um valor manual.'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.indicator_id <> OLD.indicator_id OR NEW.month <> OLD.month THEN
      RAISE EXCEPTION 'O indicador e o mês de um valor manual não podem ser alterados.';
    END IF;
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
    NEW.updated_at := GREATEST(clock_timestamp(), OLD.updated_at + interval '1 microsecond');
  ELSE
    NEW.created_at := clock_timestamp();
    NEW.updated_at := NEW.created_at;
    NEW.created_by := auth.uid();
  END IF;
  NEW.updated_by := auth.uid();
  RETURN NEW;
END $$;

CREATE TRIGGER stamp_indicator_value_override
BEFORE INSERT OR UPDATE ON public.indicator_value_overrides
FOR EACH ROW EXECUTE FUNCTION public.stamp_indicator_value_override();

ALTER TABLE public.indicator_value_overrides ENABLE ROW LEVEL SECURITY;
CREATE POLICY "signed in access" ON public.indicator_value_overrides
FOR ALL TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
REVOKE ALL ON public.indicator_value_overrides FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.indicator_value_overrides TO authenticated;
GRANT ALL ON public.indicator_value_overrides TO service_role;
REVOKE ALL ON FUNCTION public.stamp_indicator_value_override() FROM PUBLIC;

COMMENT ON TABLE public.indicator_value_overrides IS 'Valor manual explicitamente escolhido para um indicador e mês. Substitui o resultado nesse mês sem alterar a regra ou os lançamentos de origem. Remover o registro restaura a apuração automática.';
COMMENT ON COLUMN public.indicator_value_overrides.updated_at IS 'Versão de concorrência: edição e remoção devem corresponder à versão carregada.';
COMMENT ON COLUMN public.indicator_value_overrides.created_by IS 'Identidade autenticada, registrada pelo banco e preservada mesmo após a exclusão da conta.';

NOTIFY pgrst, 'reload schema';
COMMIT;
