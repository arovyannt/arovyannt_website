-- Fail-closed pre-flight environment target verification (READ-ONLY).
-- Run BEFORE applying any M05 migration or grant script against remote PostgreSQL / Neon.
-- Required usage:
--   psql "$DATABASE_MIGRATION_URL" -v ON_ERROR_STOP=1 -v expected_env=development \
--     -f packages/db/sql/verify-target-env.sql
-- Never passes or prints credentials. Aborts immediately if marker is missing or mismatched.

\if :{?expected_env}
\else
  DO $$ BEGIN RAISE EXCEPTION 'ABORT: -v expected_env=<env> is required.'; END $$;
\endif

SELECT set_config('arovyannt.expected_env', :'expected_env', false);

DO $$
DECLARE
  v_expected text := current_setting('arovyannt.expected_env');
  v_actual text;
  v_table_count integer;
  v_view_count integer;
BEGIN
  IF v_expected NOT IN ('development', 'preview', 'staging', 'production', 'test') THEN
    RAISE EXCEPTION 'ABORT: invalid expected_env value "%".', v_expected;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'app_settings'
  ) THEN
    RAISE EXCEPTION 'ABORT: public.app_settings missing on database "%"; refusing unverified target.', current_database();
  END IF;

  SELECT value_json->>'appEnv'
  INTO v_actual
  FROM public.app_settings
  WHERE key = 'environment.identity'
  LIMIT 1;

  IF v_actual IS NULL THEN
    RAISE EXCEPTION 'ABORT: environment.identity marker missing on database "%".', current_database();
  END IF;

  IF v_actual <> v_expected THEN
    RAISE EXCEPTION 'ABORT: ENVIRONMENT_MISMATCH — expected "%", database marker is "%".', v_expected, v_actual;
  END IF;

  SELECT count(*) INTO v_table_count
  FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE';
  SELECT count(*) INTO v_view_count
  FROM information_schema.views WHERE table_schema = 'public';

  RAISE NOTICE 'TARGET_VERIFIED db=% user=% marker=% tables=% views=%',
    current_database(), current_user, v_actual, v_table_count, v_view_count;
END $$;
