-- AROVYANNT Dedicated Read-Only Public Reader Role (`apps/web`, D-40 / 04-S04..04-S07)
-- Apply using the privileged migration/owner role (DATABASE_MIGRATION_URL) — NEVER runtime or reader role.
-- Required execution flags (fail-closed, transactional):
--   psql "$DATABASE_MIGRATION_URL" -v ON_ERROR_STOP=1 --single-transaction \
--     -v public_reader_role=arovyannt_public_reader_dev -f packages/db/sql/public-reader-grants.sql
--
-- Neon & managed PostgreSQL policy (M04 reconciled):
--   Do NOT assume Neon CLI/API-created roles are safe by default (they may inherit elevated roles
--   such as `neon_superuser`). Create roles explicitly via SQL with `NOINHERIT LOGIN` and assign a
--   unique CSPRNG password securely via interactive `\password` or secret-safe stdin (never shell
--   command arguments, chat logs, or committed files). On Neon, SQL-created roles work over the
--   pooled PgBouncer endpoint (`sslmode=verify-full&sslrootcert=system`) as verified in M04.
--
-- Effective access scope:
--   - USAGE on schema `public` (zero CREATE)
--   - SELECT on `public.public_published_content_v` and `public.public_published_media_v`
--   - EXECUTE on `public.get_db_env_marker()` ONLY among application-owned routines
--   - ZERO access to base tables, sequences, or other application-owned routines (incl. via PUBLIC).

\if :{?public_reader_role}
\else
  \set public_reader_role arovyannt_public_reader
\endif

SELECT set_config('arovyannt.public_reader_role', :'public_reader_role', false);

SELECT format('CREATE ROLE %I NOINHERIT LOGIN', :'public_reader_role')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'public_reader_role') \gexec

ALTER ROLE :"public_reader_role" NOINHERIT NOCREATEDB NOCREATEROLE;

DO $$
DECLARE
  v_parent text;
  v_target text := current_setting('arovyannt.public_reader_role');
  v_role record;
  v_owned integer;
BEGIN
  FOR v_parent IN
    SELECT r.rolname
    FROM pg_auth_members m
    JOIN pg_roles r ON r.oid = m.roleid
    JOIN pg_roles u ON u.oid = m.member
    WHERE u.rolname = v_target
  LOOP
    EXECUTE format('REVOKE %I FROM %I', v_parent, v_target);
  END LOOP;

  SELECT rolsuper, rolinherit, rolcreatedb, rolcreaterole, rolbypassrls, rolreplication
  INTO v_role
  FROM pg_roles
  WHERE rolname = v_target;

  IF v_role.rolsuper OR v_role.rolinherit OR v_role.rolcreatedb OR v_role.rolcreaterole OR v_role.rolbypassrls OR v_role.rolreplication THEN
    RAISE EXCEPTION 'Public reader role "%" retains disallowed elevated privilege flags.', v_target;
  END IF;

  SELECT
    (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relowner = (SELECT oid FROM pg_roles WHERE rolname = v_target))
    + (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proowner = (SELECT oid FROM pg_roles WHERE rolname = v_target))
  INTO v_owned;

  IF v_owned > 0 THEN
    RAISE EXCEPTION 'Public reader role "%" owns % object(s) in schema public; transfer ownership to migration owner.', v_target, v_owned;
  END IF;
END $$;

-- Schema access (zero CREATE / DDL privilege)
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM :"public_reader_role";
GRANT USAGE ON SCHEMA public TO :"public_reader_role";

-- Revoke ALL PUBLIC grants on application-owned objects in schema public (leaves pg_catalog untouched)
DO $$
DECLARE
  v_obj record;
BEGIN
  FOR v_obj IN
    SELECT c.relname, c.relkind
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
  LOOP
    IF v_obj.relkind = 'S' THEN
      EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM PUBLIC', v_obj.relname);
    ELSE
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', v_obj.relname);
    END IF;
  END LOOP;

  FOR v_obj IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('REVOKE ALL ON ROUTINE %s FROM PUBLIC', v_obj.sig);
  END LOOP;
END $$;

-- Revoke ALL explicit grants first so effective permissions are strictly explicit
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM :"public_reader_role";
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM :"public_reader_role";
REVOKE ALL ON ALL ROUTINES IN SCHEMA public FROM :"public_reader_role";

-- Strictly published-only projections + environment marker function
GRANT SELECT ON TABLE public.public_published_content_v, public.public_published_media_v TO :"public_reader_role";
GRANT EXECUTE ON FUNCTION public.get_db_env_marker() TO :"public_reader_role";

-- Lock down future default privileges created by owner (PUBLIC + public reader).
-- Global (non-schema-scoped) REVOKE is required in PostgreSQL to override the built-in
-- default EXECUTE grant to PUBLIC on newly created owner functions (does not affect pg_catalog).
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM :"public_reader_role";
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM :"public_reader_role";
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM :"public_reader_role";

-- Fail-closed effective-privilege post-assertion across all application-owned objects in public
DO $$
DECLARE
  v_target text := current_setting('arovyannt.public_reader_role');
  v_bad text;
BEGIN
  IF has_schema_privilege(v_target, 'public', 'CREATE') THEN
    RAISE EXCEPTION 'Public reader role "%" must not have CREATE on schema public.', v_target;
  END IF;

  -- Zero privileges on any base/partitioned table
  SELECT c.relname
  INTO v_bad
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
    AND (
      has_table_privilege(v_target, c.oid, 'SELECT')
      OR has_table_privilege(v_target, c.oid, 'INSERT')
      OR has_table_privilege(v_target, c.oid, 'UPDATE')
      OR has_table_privilege(v_target, c.oid, 'DELETE')
      OR has_table_privilege(v_target, c.oid, 'TRUNCATE')
      OR has_table_privilege(v_target, c.oid, 'REFERENCES')
      OR has_table_privilege(v_target, c.oid, 'TRIGGER')
    )
  LIMIT 1;

  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'Public reader role "%" unexpectedly retains privilege on base table "%".', v_target, v_bad;
  END IF;

  -- Zero write/DDL privileges on views (and SELECT limited strictly to the two approved views)
  SELECT c.relname
  INTO v_bad
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('v', 'm')
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
    AND (
      has_table_privilege(v_target, c.oid, 'INSERT')
      OR has_table_privilege(v_target, c.oid, 'UPDATE')
      OR has_table_privilege(v_target, c.oid, 'DELETE')
      OR has_table_privilege(v_target, c.oid, 'TRUNCATE')
      OR (
        c.relname NOT IN ('public_published_content_v', 'public_published_media_v')
        AND has_table_privilege(v_target, c.oid, 'SELECT')
      )
    )
  LIMIT 1;

  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'Public reader role "%" unexpectedly retains disallowed privilege on view "%".', v_target, v_bad;
  END IF;

  -- Zero privileges on any sequence
  SELECT c.relname
  INTO v_bad
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'S'
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
    AND (
      has_sequence_privilege(v_target, c.oid, 'USAGE')
      OR has_sequence_privilege(v_target, c.oid, 'SELECT')
      OR has_sequence_privilege(v_target, c.oid, 'UPDATE')
    )
  LIMIT 1;

  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'Public reader role "%" unexpectedly retains privilege on sequence "%".', v_target, v_bad;
  END IF;

  -- Verify both approved views exist with security_barrier=true
  SELECT v.name
  INTO v_bad
  FROM (VALUES ('public_published_content_v'), ('public_published_media_v')) AS v(name)
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = v.name
      AND c.relkind = 'v'
      AND c.reloptions @> ARRAY['security_barrier=true']
  )
  LIMIT 1;

  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'Approved view "public.%" is missing or lacks security_barrier=true.', v_bad;
  END IF;

  -- EXECUTE permitted ONLY on public.get_db_env_marker() among app-owned routines (search_path-independent)
  SELECT p.oid::regprocedure::text
  INTO v_bad
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
    AND NOT (p.proname = 'get_db_env_marker' AND p.pronargs = 0)
    AND has_function_privilege(v_target, p.oid, 'EXECUTE')
  LIMIT 1;

  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'Public reader role "%" unexpectedly retains EXECUTE on routine "%".', v_target, v_bad;
  END IF;
END $$;
