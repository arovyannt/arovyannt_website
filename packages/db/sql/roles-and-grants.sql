-- AROVYANNT Least-Privilege PostgreSQL Roles, Append-Only Audit Grants & Marker Protection
-- Apply using the privileged migration/owner role (DATABASE_MIGRATION_URL) — NEVER runtime role.
-- Usage with psql:
--   psql "$DATABASE_MIGRATION_URL" -v runtime_role=arovyannt_runtime_dev -f packages/db/sql/roles-and-grants.sql
--
-- On Neon, create the role first via `neon roles create` so pooled PgBouncer auth is registered.

\if :{?runtime_role}
\else
  \set runtime_role arovyannt_runtime
\endif

SELECT set_config('arovyannt.runtime_role', :'runtime_role', false);

-- Ensure role exists and cannot inherit elevated privileges or execute DDL/role changes
SELECT format('CREATE ROLE %I NOINHERIT LOGIN', :'runtime_role')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'runtime_role') \gexec

ALTER ROLE :"runtime_role" NOINHERIT NOCREATEDB NOCREATEROLE;

-- Revoke Neon default inherited elevated membership if present (e.g., neon_superuser)
DO $$
DECLARE
  v_parent text;
  v_target text := current_setting('arovyannt.runtime_role');
  v_role record;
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

  -- Fail loudly if any elevated role attribute remains enabled (handles managed PG where SUPERUSER cannot be altered).
  SELECT rolsuper, rolinherit, rolcreatedb, rolcreaterole, rolbypassrls, rolreplication
  INTO v_role
  FROM pg_roles
  WHERE rolname = v_target;

  IF v_role.rolsuper OR v_role.rolinherit OR v_role.rolcreatedb OR v_role.rolcreaterole OR v_role.rolbypassrls OR v_role.rolreplication THEN
    RAISE EXCEPTION 'Runtime role "%" retains disallowed elevated privilege flags.', v_target;
  END IF;
END $$;

-- Schema access (zero CREATE / DDL privilege for runtime)
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM :"runtime_role";
GRANT USAGE ON SCHEMA public TO :"runtime_role";

-- Revoke ALL defaults first so effective permissions are strictly explicit
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM :"runtime_role";
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM :"runtime_role";

-- Ordinary application tables: SELECT, INSERT, UPDATE, DELETE only (no TRUNCATE / REFERENCES / TRIGGER)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  users,
  sessions,
  accounts,
  verifications,
  two_factor,
  mfa_recovery_codes,
  roles,
  permissions,
  role_permissions,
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
  notification_attempts
TO :"runtime_role";

-- Append-only tamper-resistant audit tables: SELECT + INSERT ONLY
GRANT SELECT, INSERT ON TABLE audit_events, audit_revisions TO :"runtime_role";
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_events, audit_revisions FROM :"runtime_role";

-- Prevent runtime (and non-owner) mutation of environment identity markers and mandatory core settings
CREATE OR REPLACE FUNCTION protect_critical_app_settings()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (TG_OP = 'DELETE' OR TG_OP = 'UPDATE') THEN
    IF OLD.key IN ('environment.identity', 'security.session_policy') THEN
      IF current_user <> (SELECT relowner::regrole::text FROM pg_class WHERE relname = 'app_settings' LIMIT 1) THEN
        RAISE EXCEPTION 'Protected setting "%" cannot be modified or deleted by role "%"', OLD.key, current_user;
      END IF;
    END IF;
    IF OLD.key = 'environment.identity' AND TG_OP = 'UPDATE' AND NEW.value_json IS DISTINCT FROM OLD.value_json THEN
      RAISE EXCEPTION 'Environment identity marker cannot be mutated in place.';
    END IF;
    IF OLD.key = 'environment.identity' AND TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Environment identity marker cannot be deleted.';
    END IF;
  END IF;
  IF (TG_OP = 'INSERT') THEN
    IF NEW.key IN ('environment.identity', 'security.session_policy') THEN
      IF current_user <> (SELECT relowner::regrole::text FROM pg_class WHERE relname = 'app_settings' LIMIT 1) THEN
        RAISE EXCEPTION 'Protected setting "%" cannot be inserted by role "%"', NEW.key, current_user;
      END IF;
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_critical_app_settings ON app_settings;
CREATE TRIGGER trg_protect_critical_app_settings
BEFORE INSERT OR UPDATE OR DELETE ON app_settings
FOR EACH ROW
EXECUTE FUNCTION protect_critical_app_settings();

-- Lock down future default privileges created by owner
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM :"runtime_role";

-- NOTE: Residual risk — database owners retain DDL/DELETE rights.
-- Independent off-database encrypted archival (M12) closes owner-level tamper risk.
