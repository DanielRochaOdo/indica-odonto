BEGIN;

-- The old cells and coordinate fields remain an immutable audit snapshot.
-- Application reads/writes use only measurements and semantic rules after this migration.
LOCK TABLE public.indicators, public.periods, public.cells IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE public.indicator_measurements (
  indicator_id uuid NOT NULL REFERENCES public.indicators(id) ON DELETE CASCADE,
  month date NOT NULL REFERENCES public.periods(month) ON DELETE CASCADE,
  num_value double precision,
  text_value text,
  PRIMARY KEY (indicator_id, month),
  CHECK (num_value IS NULL OR (num_value > '-Infinity'::float8 AND num_value < 'Infinity'::float8)),
  CHECK (num_value IS NULL OR text_value IS NULL)
);

CREATE FUNCTION public.valid_indicator_expression(node jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE item jsonb; selection jsonb; kind text;
BEGIN
  IF node IS NULL OR jsonb_typeof(node) <> 'object' THEN RETURN false; END IF;
  kind := node->>'type';
  CASE kind
    WHEN 'unresolved' THEN RETURN node->>'reason' = 'missing_origin';
    WHEN 'constant' THEN
      RETURN jsonb_typeof(node->'value') = 'number'
        AND (node->>'value')::float8 > '-Infinity'::float8
        AND (node->>'value')::float8 < 'Infinity'::float8;
    WHEN 'indicator' THEN
      IF NOT COALESCE((node->>'indicatorId') ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$', false) THEN RETURN false; END IF;
      selection := node->'period';
      CASE selection->>'kind'
        WHEN 'relative' THEN RETURN jsonb_typeof(selection->'offset') = 'number' AND (selection->>'offset')::numeric = trunc((selection->>'offset')::numeric);
        WHEN 'fixed' THEN RETURN (selection->>'month') ~ '^[0-9]{4}-(0[1-9]|1[0-2])-01$';
        WHEN 'year_month' THEN RETURN jsonb_typeof(selection->'month') = 'number'
          AND (selection->>'month')::numeric BETWEEN 1 AND 12 AND (selection->>'month')::numeric = trunc((selection->>'month')::numeric)
          AND jsonb_typeof(selection->'yearOffset') = 'number' AND (selection->>'yearOffset')::numeric = trunc((selection->>'yearOffset')::numeric);
        ELSE RETURN false;
      END CASE;
    WHEN 'annual' THEN RETURN (node->>'indicatorId') ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
      AND jsonb_typeof(node->'yearOffset') = 'number' AND (node->>'yearOffset')::numeric = trunc((node->>'yearOffset')::numeric);
    WHEN 'operation' THEN RETURN (node->>'operator') IN ('add','subtract','multiply','divide','power')
      AND public.valid_indicator_expression(node->'left') AND public.valid_indicator_expression(node->'right');
    WHEN 'aggregate' THEN
      IF NOT COALESCE((node->>'operation') IN ('sum','average','min','max') AND jsonb_typeof(node->'inputs') = 'array', false) THEN RETURN false; END IF;
      FOR item IN SELECT value FROM jsonb_array_elements(node->'inputs') LOOP
        IF public.valid_indicator_expression(item) IS NOT TRUE THEN RETURN false; END IF;
      END LOOP;
      RETURN true;
    ELSE RETURN false;
  END CASE;
END $$;

CREATE TABLE public.indicator_rules (
  indicator_id uuid NOT NULL REFERENCES public.indicators(id) ON DELETE CASCADE,
  cadence text NOT NULL CHECK (cadence IN ('monthly','annual')),
  period text NOT NULL DEFAULT '',
  expression jsonb,
  PRIMARY KEY (indicator_id, cadence, period),
  CHECK (period = '' OR (cadence = 'monthly' AND period ~ '^[0-9]{4}-(0[1-9]|1[0-2])-01$') OR (cadence = 'annual' AND period ~ '^[0-9]{4}$')),
  CHECK (expression IS NULL OR public.valid_indicator_expression(expression) IS TRUE)
);

CREATE TABLE public.indicator_rule_dependencies (
  indicator_id uuid NOT NULL,
  cadence text NOT NULL,
  period text NOT NULL,
  source_indicator_id uuid NOT NULL REFERENCES public.indicators(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  PRIMARY KEY (indicator_id, cadence, period, source_indicator_id),
  FOREIGN KEY (indicator_id, cadence, period) REFERENCES public.indicator_rules(indicator_id, cadence, period) ON DELETE CASCADE ON UPDATE CASCADE
);

-- Parser used only by this conversion, never installed as a runtime calculator.
CREATE FUNCTION pg_temp.indicator_column_number(col text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE out integer := 0; pos integer;
BEGIN
  FOR pos IN 1..length(col) LOOP out := out * 26 + ascii(substr(col,pos,1)) - 64; END LOOP;
  RETURN out;
END $$;
CREATE FUNCTION pg_temp.indicator_column_name(idx integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE out text := ''; remaining integer := idx;
BEGIN
  WHILE remaining > 0 LOOP out := chr(65 + (remaining - 1) % 26) || out; remaining := (remaining - 1) / 26; END LOOP;
  RETURN out;
END $$;

CREATE FUNCTION pg_temp.indicator_reference(ref text, source_month date) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE parts text[]; source_id uuid; target_month date; selection jsonb; n integer;
BEGIN
  parts := regexp_match(replace(ref,'$',''), '^([A-Z]+)([0-9]+)$');
  SELECT count(*), min(id::text)::uuid INTO n, source_id FROM public.indicators WHERE sheet_row = parts[2]::integer;
  IF n <> 1 THEN RAISE EXCEPTION 'Referência de indicador inexistente ou ambígua no escopo: %', ref; END IF;
  IF parts[1] = 'P' THEN
    -- P was explicitly displayed as Total 2026 in the legacy application.
    RETURN jsonb_build_object('type','annual','indicatorId',source_id,'yearOffset', CASE WHEN source_month IS NULL THEN 0 ELSE 2026 - extract(year FROM source_month)::integer END);
  END IF;
  SELECT count(*), min(month) INTO n, target_month FROM public.periods WHERE sheet_col = parts[1];
  IF n <> 1 THEN RAISE EXCEPTION 'Referência de período inexistente ou ambígua no escopo: %', ref; END IF;
  IF source_month IS NULL THEN
    selection := jsonb_build_object('kind','year_month','month',extract(month FROM target_month)::integer,'yearOffset',extract(year FROM target_month)::integer - 2026);
  ELSIF left(ref,1) = '$' THEN
    selection := jsonb_build_object('kind','fixed','month',target_month::text);
  ELSE
    selection := jsonb_build_object('kind','relative','offset',(extract(year FROM target_month)::integer - extract(year FROM source_month)::integer) * 12 + extract(month FROM target_month)::integer - extract(month FROM source_month)::integer);
  END IF;
  RETURN jsonb_build_object('type','indicator','indicatorId',source_id,'period',selection);
END $$;

CREATE FUNCTION pg_temp.parse_indicator_expression(tokens text[], cursor_pos integer, min_precedence integer, source_month date) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  pos integer := cursor_pos; token text; node jsonb; right_node jsonb; parsed jsonb;
  inputs jsonb := '[]'; operation text; precedence integer; fn text;
  first_ref text[]; last_ref text[]; row_num integer; col_num integer; row_end integer; col_end integer;
BEGIN
  token := tokens[pos];
  IF token IS NULL THEN RAISE EXCEPTION 'Expressão incompleta no escopo'; END IF;
  pos := pos + 1;
  IF token = '#REF!' THEN
    -- Preserve a known lost origin as a blocked business rule, without guessing its source.
    node := jsonb_build_object('type','unresolved','reason','missing_origin');
  ELSIF token IN ('+','-') THEN
    parsed := pg_temp.parse_indicator_expression(tokens,pos,4,source_month);
    pos := (parsed->>'next')::integer;
    node := CASE WHEN token = '+' THEN parsed->'node' ELSE jsonb_build_object('type','operation','operator','subtract','left',jsonb_build_object('type','constant','value',0),'right',parsed->'node') END;
  ELSIF token = '(' THEN
    parsed := pg_temp.parse_indicator_expression(tokens,pos,0,source_month);
    node := parsed->'node'; pos := (parsed->>'next')::integer;
    IF tokens[pos] IS DISTINCT FROM ')' THEN RAISE EXCEPTION 'Parêntese não fechado no escopo'; END IF;
    pos := pos + 1;
  ELSIF token ~ '^[0-9]' THEN
    node := jsonb_build_object('type','constant','value',CASE WHEN right(token,1)='%' THEN left(token,length(token)-1)::double precision / 100 ELSE token::double precision END);
  ELSIF token ~ '^\$?[A-Z]{1,2}\$?[0-9]+$' THEN
    IF tokens[pos] = ':' THEN
      first_ref := regexp_match(replace(token,'$',''),'^([A-Z]+)([0-9]+)$');
      last_ref := regexp_match(replace(tokens[pos+1],'$',''),'^([A-Z]+)([0-9]+)$');
      IF last_ref IS NULL THEN RAISE EXCEPTION 'Intervalo inválido no escopo'; END IF;
      row_end := last_ref[2]::integer; col_end := pg_temp.indicator_column_number(last_ref[1]);
      FOR row_num IN LEAST(first_ref[2]::integer,row_end)..GREATEST(first_ref[2]::integer,row_end) LOOP
        FOR col_num IN LEAST(pg_temp.indicator_column_number(first_ref[1]),col_end)..GREATEST(pg_temp.indicator_column_number(first_ref[1]),col_end) LOOP
          inputs := inputs || jsonb_build_array(pg_temp.indicator_reference(CASE WHEN left(token,1) = '$' THEN '$' ELSE '' END || pg_temp.indicator_column_name(col_num) || row_num::text,source_month));
        END LOOP;
      END LOOP;
      node := jsonb_build_object('type','range','inputs',inputs); pos := pos + 2;
    ELSE
      node := pg_temp.indicator_reference(token,source_month);
    END IF;
  ELSIF token ~ '^[A-Z]+$' THEN
    fn := token;
    IF fn NOT IN ('SUM','AVERAGE','MIN','MAX') THEN RAISE EXCEPTION 'Operação não suportada no escopo: %',fn; END IF;
    IF tokens[pos] IS DISTINCT FROM '(' THEN RAISE EXCEPTION 'Operação sem argumentos no escopo: %',fn; END IF;
    pos := pos + 1;
    IF tokens[pos] IS DISTINCT FROM ')' THEN
      LOOP
        parsed := pg_temp.parse_indicator_expression(tokens,pos,0,source_month); pos := (parsed->>'next')::integer;
        inputs := inputs || CASE WHEN parsed->'node'->>'type' = 'range' THEN parsed->'node'->'inputs' ELSE jsonb_build_array(parsed->'node') END;
        IF tokens[pos] IS DISTINCT FROM ',' THEN EXIT; END IF;
        pos := pos + 1;
      END LOOP;
    END IF;
    IF tokens[pos] IS DISTINCT FROM ')' THEN RAISE EXCEPTION 'Operação não fechada no escopo: %',fn; END IF;
    pos := pos + 1;
    node := jsonb_build_object('type','aggregate','operation',lower(fn),'inputs',inputs);
  ELSE RAISE EXCEPTION 'Elemento inválido no escopo: %',token;
  END IF;

  LOOP
    token := tokens[pos];
    precedence := CASE token WHEN '+' THEN 1 WHEN '-' THEN 1 WHEN '*' THEN 2 WHEN '/' THEN 2 WHEN '^' THEN 3 ELSE -1 END;
    EXIT WHEN precedence < min_precedence;
    operation := CASE token WHEN '+' THEN 'add' WHEN '-' THEN 'subtract' WHEN '*' THEN 'multiply' WHEN '/' THEN 'divide' WHEN '^' THEN 'power' END;
    parsed := pg_temp.parse_indicator_expression(tokens,pos+1,precedence+1,source_month);
    pos := (parsed->>'next')::integer; right_node := parsed->'node';
    node := jsonb_build_object('type','operation','operator',operation,'left',node,'right',right_node);
  END LOOP;
  RETURN jsonb_build_object('node',node,'next',pos);
END $$;

CREATE FUNCTION pg_temp.convert_indicator_expression(formula text, source_month date) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE compact text; tokens text[]; parsed jsonb;
BEGIN
  compact := replace(regexp_replace(regexp_replace(trim(formula),'^=',''),'[[:space:]]','','g'),';',',');
  SELECT array_agg(matches[1]) INTO tokens FROM regexp_matches(compact,'(#REF!|[0-9]+(?:\.[0-9]+)?(?:[Ee][+-]?[0-9]+)?%?|\$?[A-Z]{1,2}\$?[0-9]+|[A-Z]+|[-+*/^():,])','g') AS matches;
  IF tokens IS NULL OR array_to_string(tokens,'') <> compact THEN RAISE EXCEPTION 'Símbolo não suportado no escopo: %',formula; END IF;
  parsed := pg_temp.parse_indicator_expression(tokens,1,0,source_month);
  IF (parsed->>'next')::integer <> cardinality(tokens)+1 OR public.valid_indicator_expression(parsed->'node') IS NOT TRUE THEN RAISE EXCEPTION 'Expressão inválida no escopo: %',formula; END IF;
  RETURN parsed->'node';
END $$;

-- The first monthly growth record can refer to the month before the imported history.
-- Accept that boundary only when every other stored rule for this indicator proves the
-- same current-month / previous-month relationship. Do not create a missing observation.
CREATE FUNCTION pg_temp.convert_monthly_indicator_expression(formula text, source_month date, result_indicator_id uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE parts text[]; compact text; expected jsonb; origin jsonb; witness record; witnesses integer := 0; result_name text;
BEGIN
  compact := regexp_replace(regexp_replace(trim(formula),'^=',''),'[[:space:]]','','g');
  parts := regexp_match(compact,'^\(([A-Z]{1,2})([0-9]+)/([A-Z]{1,2})([0-9]+)\)-1$');
  IF parts IS NULL OR EXISTS (SELECT 1 FROM public.periods WHERE sheet_col=parts[3]) THEN
    RETURN pg_temp.convert_indicator_expression(formula,source_month);
  END IF;
  IF parts[2] <> parts[4]
    OR pg_temp.indicator_column_number(parts[1]) - pg_temp.indicator_column_number(parts[3]) <> 1
    OR source_month <> (SELECT min(month) FROM public.periods)
    OR (SELECT count(*) FROM public.periods WHERE month=source_month AND sheet_col=parts[1]) <> 1
    OR EXISTS (
      SELECT 1 FROM public.periods WHERE sheet_col IS NOT NULL
      AND pg_temp.indicator_column_number(sheet_col) - pg_temp.indicator_column_number(parts[1])
        <> (extract(year FROM month)::integer - extract(year FROM source_month)::integer) * 12
           + extract(month FROM month)::integer - extract(month FROM source_month)::integer
    ) THEN RAISE EXCEPTION 'A referência anterior ao histórico não comprova uma variação entre meses consecutivos: %',formula; END IF;
  origin := pg_temp.indicator_reference(parts[1] || parts[2],source_month);
  expected := jsonb_build_object('type','operation','operator','subtract',
    'left',jsonb_build_object('type','operation','operator','divide','left',origin,
      'right',jsonb_set(origin,'{period}',jsonb_build_object('kind','relative','offset',-1))),
    'right',jsonb_build_object('type','constant','value',1));
  FOR witness IN SELECT month, c.formula FROM public.cells c
    WHERE c.indicator_id=result_indicator_id AND c.month<>source_month AND c.formula IS NOT NULL
  LOOP
    IF pg_temp.convert_indicator_expression(witness.formula,witness.month) <> expected THEN
      RAISE EXCEPTION 'A referência anterior ao histórico diverge da regra de %. Revise o escopo: %',witness.month,formula;
    END IF;
    witnesses := witnesses + 1;
  END LOOP;
  IF witnesses=0 THEN RAISE EXCEPTION 'Não há outra regra de crescimento mensal que comprove a referência anterior ao histórico: %',formula; END IF;
  SELECT name INTO result_name FROM public.indicators WHERE id=result_indicator_id;
  RAISE NOTICE 'Crescimento mensal confirmado em % períodos para %. O dado de % continua pendente; nenhum valor foi criado.',witnesses,result_name,(source_month-interval '1 month')::date;
  RETURN expected;
END $$;

CREATE TEMP TABLE converted_indicator_rules (
  indicator_id uuid, cadence text, period text, expression jsonb
) ON COMMIT DROP;

DO $$
DECLARE item record; converted jsonb;
BEGIN
  FOR item IN SELECT c.*, i.name FROM public.cells c JOIN public.indicators i ON i.id = c.indicator_id WHERE c.formula IS NOT NULL LOOP
    BEGIN
      converted := pg_temp.convert_monthly_indicator_expression(item.formula,item.month,item.indicator_id);
      INSERT INTO converted_indicator_rules VALUES (item.indicator_id,'monthly',item.month::text,converted);
      IF jsonb_path_exists(converted,'$.** ? (@.type == "unresolved")') THEN
        RAISE WARNING 'Apuração mensal bloqueada por origem removida: %, período %. Defina a origem e seu período em Configurar apuração. O escopo original foi preservado para diagnóstico.',item.name,item.month;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Conversão interrompida. Indicador: %. Período: %. Regra original: %. Causa: %',item.name,item.month,item.formula,SQLERRM;
    END;
  END LOOP;
  FOR item IN SELECT * FROM public.indicators WHERE total_formula IS NOT NULL LOOP
    BEGIN
      converted := pg_temp.convert_indicator_expression(item.total_formula,NULL);
      INSERT INTO converted_indicator_rules VALUES (item.id,'annual','',converted);
      IF jsonb_path_exists(converted,'$.** ? (@.type == "unresolved")') THEN
        RAISE WARNING 'Apuração anual bloqueada por origem removida: %. Defina a origem e seu período em Configurar apuração. O escopo original foi preservado para diagnóstico.',item.name;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Conversão do total interrompida. Indicador: %. Regra original: %. Causa: %',item.name,item.total_formula,SQLERRM;
    END;
  END LOOP;
END $$;

-- Only an identical observed relationship becomes recurring. No "last formula wins".
INSERT INTO public.indicator_rules
SELECT indicator_id,cadence,'',min(expression::text)::jsonb
FROM converted_indicator_rules GROUP BY indicator_id,cadence HAVING count(DISTINCT expression) = 1;

INSERT INTO public.indicator_rules
SELECT r.* FROM converted_indicator_rules r
WHERE NOT EXISTS (SELECT 1 FROM public.indicator_rules common WHERE common.indicator_id = r.indicator_id AND common.cadence = r.cadence AND common.period = '');

-- A historical direct entry remains explicitly manual, even when other months are calculated.
INSERT INTO public.indicator_rules
SELECT c.indicator_id,'monthly',c.month::text,NULL FROM public.cells c
WHERE c.formula IS NULL AND EXISTS (SELECT 1 FROM public.indicator_rules r WHERE r.indicator_id=c.indicator_id AND r.cadence='monthly');

INSERT INTO public.indicator_measurements(indicator_id,month,num_value,text_value)
SELECT indicator_id,month,num_value,text_value FROM public.cells WHERE formula IS NULL;

CREATE FUNCTION public.sync_indicator_rule_dependencies() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- Incomplete legacy rules may be migrated, but every subsequent definition must resolve them.
  IF jsonb_path_exists(NEW.expression,'$.** ? (@.type == "unresolved")') THEN
    RAISE EXCEPTION 'Defina todas as origens e seus períodos antes de salvar a apuração.';
  END IF;
  -- Serialize configuration and source-entry writes for the same business indicator.
  PERFORM 1 FROM public.indicators WHERE id=NEW.indicator_id FOR UPDATE;
  DELETE FROM public.indicator_rule_dependencies WHERE indicator_id=NEW.indicator_id AND cadence=NEW.cadence AND period=NEW.period;
  INSERT INTO public.indicator_rule_dependencies(indicator_id,cadence,period,source_indicator_id)
  SELECT DISTINCT NEW.indicator_id,NEW.cadence,NEW.period,(value #>> '{}')::uuid
  FROM jsonb_path_query(NEW.expression,'$.** ? (@.type == "indicator" || @.type == "annual").indicatorId') AS sources(value);
  IF EXISTS (
    SELECT 1 FROM public.indicator_measurements m
    JOIN LATERAL (
      SELECT expression FROM public.indicator_rules r WHERE r.indicator_id=m.indicator_id AND r.cadence='monthly' AND r.period IN ('',m.month::text)
      ORDER BY (r.period=m.month::text) DESC LIMIT 1
    ) selected ON selected.expression IS NOT NULL
    WHERE m.indicator_id=NEW.indicator_id AND (m.num_value IS NOT NULL OR m.text_value IS NOT NULL)
  ) THEN RAISE EXCEPTION 'Este indicador possui lançamentos diretos. Preserve as exceções por período antes de configurar a apuração.'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sync_indicator_rule_dependencies AFTER INSERT OR UPDATE ON public.indicator_rules FOR EACH ROW EXECUTE FUNCTION public.sync_indicator_rule_dependencies();

INSERT INTO public.indicator_rule_dependencies(indicator_id,cadence,period,source_indicator_id)
SELECT DISTINCT r.indicator_id,r.cadence,r.period,(source.value #>> '{}')::uuid
FROM public.indicator_rules r CROSS JOIN LATERAL jsonb_path_query(r.expression,'$.** ? (@.type == "indicator" || @.type == "annual").indicatorId') AS source(value);

CREATE FUNCTION public.guard_indicator_measurement() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE selected_expression jsonb;
BEGIN
  PERFORM 1 FROM public.indicators WHERE id=NEW.indicator_id FOR UPDATE;
  SELECT expression INTO selected_expression FROM public.indicator_rules
  WHERE indicator_id=NEW.indicator_id AND cadence='monthly' AND period IN ('',NEW.month::text)
  ORDER BY (period=NEW.month::text) DESC LIMIT 1;
  IF NOT FOUND AND EXISTS (SELECT 1 FROM public.indicator_rules WHERE indicator_id=NEW.indicator_id AND cadence='monthly') THEN RAISE EXCEPTION 'A apuração deste indicador ainda não foi definida para o período informado.'; END IF;
  IF selected_expression IS NOT NULL THEN RAISE EXCEPTION 'Indicador calculado automaticamente. Altere os dados de origem.'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_indicator_measurement BEFORE INSERT OR UPDATE ON public.indicator_measurements FOR EACH ROW EXECUTE FUNCTION public.guard_indicator_measurement();

-- Check deferred source references before changing table security metadata.
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE public.indicator_measurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.indicator_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.indicator_rule_dependencies ENABLE ROW LEVEL SECURITY;
CREATE POLICY "signed in access" ON public.indicator_measurements FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "signed in access" ON public.indicator_rules FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "signed in read" ON public.indicator_rule_dependencies FOR SELECT TO authenticated USING (true);
GRANT SELECT,INSERT,UPDATE,DELETE ON public.indicator_measurements,public.indicator_rules TO authenticated;
GRANT SELECT ON public.indicator_rule_dependencies TO authenticated;
GRANT ALL ON public.indicator_measurements,public.indicator_rules,public.indicator_rule_dependencies TO service_role;
REVOKE ALL ON FUNCTION public.sync_indicator_rule_dependencies() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.guard_indicator_measurement() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.valid_indicator_expression(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.valid_indicator_expression(jsonb) TO authenticated,service_role;
REVOKE INSERT,UPDATE,DELETE ON public.cells FROM authenticated;

COMMENT ON TABLE public.cells IS 'Snapshot do legado anterior à apuração por indicadores. Não é consultado nem atualizado pela aplicação.';
COMMENT ON COLUMN public.indicator_rules.expression IS 'Relação entre indicadores. Uma origem unresolved/missing_origin preserva uma falha explícita do escopo, bloqueia o resultado e exige correção; nunca representa zero ou lançamento manual.';
COMMENT ON COLUMN public.indicators.sheet_row IS 'Identificador de auditoria do escopo original. Não participa da apuração.';
COMMENT ON COLUMN public.indicators.total_formula IS 'Regra original preservada para auditoria da conversão. Não participa da apuração.';
COMMENT ON COLUMN public.periods.sheet_col IS 'Identificador de auditoria do escopo original. Não participa da apuração.';

NOTIFY pgrst, 'reload schema';
COMMIT;

