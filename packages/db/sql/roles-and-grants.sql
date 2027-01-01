-- AROVYANNT Least-Privilege PostgreSQL Runtime Role, Append-Only Audit & Legal Archive Grants
-- Apply using the privileged migration/owner role (DATABASE_MIGRATION_URL) — NEVER runtime role.
-- Required execution flags (fail-closed, transactional):
--   psql "$DATABASE_MIGRATION_URL" -v ON_ERROR_STOP=1 --single-transaction \
--     -v runtime_role=arovyannt_runtime_dev -f packages/db/sql/roles-and-grants.sql
--
-- Neon & managed PostgreSQL policy (M04 reconciled):
--   Do NOT assume Neon CLI/API-created roles are safe by default (they may inherit elevated roles
--   such as `neon_superuser`). Create roles explicitly via SQL with `NOINHERIT LOGIN` and assign a
--   unique CSPRNG password securely via interactive `\password` or secret-safe stdin (never shell
--   command arguments, chat logs, or committed files). On Neon, SQL-created roles work over the
--   pooled PgBouncer endpoint (`sslmode=verify-full&sslrootcert=system`) as verified in M04.

\if :{?runtime_role}
\else
  \set runtime_role arovyannt_runtime
\endif

SELECT set_config('arovyannt.runtime_role', :'runtime_role', false);

-- Ensure role exists and cannot inherit elevated privileges or execute DDL/role changes
SELECT format('CREATE ROLE %I NOINHERIT LOGIN', :'runtime_role')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'runtime_role') \gexec

ALTER ROLE :"runtime_role" NOINHERIT NOCREATEDB NOCREATEROLE;

-- Revoke any inherited elevated membership (e.g., neon_superuser) & verify zero elevated flags/ownership
DO $$
DECLARE
  v_parent text;
  v_target text := current_setting('arovyannt.runtime_role');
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
    RAISE EXCEPTION 'Runtime role "%" retains disallowed elevated privilege flags.', v_target;
  END IF;

  SELECT
    (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relowner = (SELECT oid FROM pg_roles WHERE rolname = v_target))
    + (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proowner = (SELECT oid FROM pg_roles WHERE rolname = v_target))
  INTO v_owned;

  IF v_owned > 0 THEN
    RAISE EXCEPTION 'Runtime role "%" owns % object(s) in schema public; transfer ownership to migration owner.', v_target, v_owned;
  END IF;
END $$;

-- Schema access (zero CREATE / DDL privilege for PUBLIC or runtime)
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM :"runtime_role";
GRANT USAGE ON SCHEMA public TO :"runtime_role";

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

-- Revoke ALL explicit grants for runtime first so effective permissions are strictly allowlisted
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM :"runtime_role";
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM :"runtime_role";
REVOKE ALL ON ALL ROUTINES IN SCHEMA public FROM :"runtime_role";

-- Ordinary application tables (39 total: 19 M04 + 20 M05): SELECT, INSERT, UPDATE, DELETE only
-- (`roles`, `permissions`, `role_permissions` are SELECT-only below; `audit_*` & `legal_content_versions` are append-only below.)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  users,
  sessions,
  accounts,
  verifications,
  two_factor,
  mfa_recovery_codes,
  user_roles,
  user_permissions,
  email_allowlist,
  invitations,
  app_settings,
  governance_policies,
  approval_requests,
  approval_decisions,
  approval_comments,
  rate_limit_buckets,
  notification_events,
  notification_recipients,
  notification_attempts,
  -- M05 Batch B1/C ordinary application tables (20; legal_content_versions is append-only below)
  content_items,
  content_revisions,
  content_approval_requests,
  content_approval_decisions,
  content_schedules,
  media_objects,
  media_assets,
  content_media_refs,
  cache_invalidation_events,
  outbox_events,
  background_jobs,
  job_attempts,
  vendor_subscriptions,
  vendor_renewal_history,
  subscription_reminders,
  newsletter_subscribers,
  newsletter_consent_events,
  newsletter_deliveries,
  health_check_runs,
  health_check_findings
TO :"runtime_role";

-- RBAC reference catalogues: SELECT ONLY for runtime (mutations strictly via migration/seed identity)
GRANT SELECT ON TABLE roles, permissions, role_permissions TO :"runtime_role";
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE roles, permissions, role_permissions FROM :"runtime_role";

-- Append-only tamper-resistant audit tables: SELECT + INSERT ONLY
GRANT SELECT, INSERT ON TABLE audit_events, audit_revisions TO :"runtime_role";
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_events, audit_revisions FROM :"runtime_role";

-- Runtime-immutable legal/critical content archive (D-38): SELECT + INSERT ONLY
GRANT SELECT, INSERT ON TABLE legal_content_versions TO :"runtime_role";
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE legal_content_versions FROM :"runtime_role";

-- Hardened trigger blocking non-owner INSERT/UPDATE/DELETE and key-renaming attacks on protected settings
CREATE OR REPLACE FUNCTION public.protect_critical_app_settings()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_owner text;
  v_old_protected boolean := false;
  v_new_protected boolean := false;
BEGIN
  SELECT c.relowner::regrole::text
  INTO v_owner
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relname = 'app_settings'
    AND n.nspname = 'public'
  LIMIT 1;

  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old_protected := OLD.key IN ('environment.identity', 'security.session_policy');
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new_protected := NEW.key IN ('environment.identity', 'security.session_policy');
  END IF;

  -- Block non-owner mutations on either OLD.key or NEW.key (prevents benign->protected and protected->benign renames).
  IF (v_old_protected OR v_new_protected) AND current_user <> v_owner THEN
    RAISE EXCEPTION 'Protected setting "%" cannot be modified via % by role "%".',
      COALESCE(CASE WHEN v_old_protected THEN OLD.key ELSE NEW.key END, 'unknown'),
      TG_OP,
      current_user;
  END IF;

  -- Even table owners cannot mutate, rename, or delete environment.identity in place.
  IF TG_OP = 'UPDATE' AND OLD.key = 'environment.identity' THEN
    IF NEW.key IS DISTINCT FROM OLD.key THEN
      RAISE EXCEPTION 'Environment identity marker key cannot be renamed.';
    END IF;
    IF NEW.value_json IS DISTINCT FROM OLD.value_json THEN
      RAISE EXCEPTION 'Environment identity marker cannot be mutated in place.';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' AND OLD.key = 'environment.identity' THEN
    RAISE EXCEPTION 'Environment identity marker cannot be deleted.';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.protect_critical_app_settings() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.protect_critical_app_settings() FROM :"runtime_role";

DROP TRIGGER IF EXISTS trg_protect_critical_app_settings ON public.app_settings;
CREATE TRIGGER trg_protect_critical_app_settings
BEFORE INSERT OR UPDATE OR DELETE ON public.app_settings
FOR EACH ROW
EXECUTE FUNCTION public.protect_critical_app_settings();

-- Defense-in-depth trigger blocking non-owner UPDATE/DELETE/TRUNCATE on legal_content_versions
CREATE OR REPLACE FUNCTION public.protect_legal_content_versions()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_owner text;
BEGIN
  SELECT c.relowner::regrole::text
  INTO v_owner
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relname = 'legal_content_versions'
    AND n.nspname = 'public'
  LIMIT 1;

  IF current_user <> v_owner THEN
    RAISE EXCEPTION 'Runtime-immutable archive "legal_content_versions" cannot be modified via % by role "%".', TG_OP, current_user;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_legal_content_versions() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.protect_legal_content_versions() FROM :"runtime_role";

DROP TRIGGER IF EXISTS trg_protect_legal_content_versions ON public.legal_content_versions;
CREATE TRIGGER trg_protect_legal_content_versions
BEFORE UPDATE OR DELETE ON public.legal_content_versions
FOR EACH ROW
EXECUTE FUNCTION public.protect_legal_content_versions();

DROP TRIGGER IF EXISTS trg_protect_legal_content_versions_truncate ON public.legal_content_versions;
CREATE TRIGGER trg_protect_legal_content_versions_truncate
BEFORE TRUNCATE ON public.legal_content_versions
FOR EACH STATEMENT
EXECUTE FUNCTION public.protect_legal_content_versions();

-- Lock down future default privileges created by owner (PUBLIC + runtime).
-- Global (non-schema-scoped) REVOKE is required in PostgreSQL to override the built-in
-- default EXECUTE grant to PUBLIC on newly created owner functions (does not affect pg_catalog).
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM :"runtime_role";
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM :"runtime_role";
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM :"runtime_role";

-- Fail-closed effective-privilege post-assertion
DO $$
DECLARE
  v_target text := current_setting('arovyannt.runtime_role');
  v_bad text;
BEGIN
  IF has_schema_privilege(v_target, 'public', 'CREATE') THEN
    RAISE EXCEPTION 'Runtime role "%" must not have CREATE on schema public.', v_target;
  END IF;

  FOR v_bad IN
    SELECT unnest(ARRAY['audit_events', 'audit_revisions', 'legal_content_versions'])
  LOOP
    IF has_table_privilege(v_target, format('public.%I', v_bad), 'UPDATE')
       OR has_table_privilege(v_target, format('public.%I', v_bad), 'DELETE')
       OR has_table_privilege(v_target, format('public.%I', v_bad), 'TRUNCATE') THEN
      RAISE EXCEPTION 'Runtime role "%" retains forbidden write/truncate privilege on "%".', v_target, v_bad;
    END IF;
  END LOOP;

  FOR v_bad IN
    SELECT unnest(ARRAY['roles', 'permissions', 'role_permissions'])
  LOOP
    IF has_table_privilege(v_target, format('public.%I', v_bad), 'INSERT')
       OR has_table_privilege(v_target, format('public.%I', v_bad), 'UPDATE')
       OR has_table_privilege(v_target, format('public.%I', v_bad), 'DELETE')
       OR has_table_privilege(v_target, format('public.%I', v_bad), 'TRUNCATE') THEN
      RAISE EXCEPTION 'Runtime role "%" retains forbidden write/truncate privilege on RBAC catalogue "%".', v_target, v_bad;
    END IF;
  END LOOP;

  SELECT p.oid::regprocedure::text
  INTO v_bad
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
    AND has_function_privilege(v_target, p.oid, 'EXECUTE')
  LIMIT 1;

  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'Runtime role "%" unexpectedly retains EXECUTE on routine "%".', v_target, v_bad;
  END IF;
END $$;

-- NOTE: Residual risk — database owners retain DDL/DELETE rights.
-- Independent off-database encrypted archival (M12) closes owner-level tamper risk.
