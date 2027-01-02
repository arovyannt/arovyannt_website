-- M05 Stage 3 Final: Approved media maintenance deletion policy for Super Administrator.
-- Grants super_administrator ONLY media:read and media:delete (NO media:upload, NO content:*).
-- Role_permissions totals:
--   super_administrator: 28 (+2: media:read, media:delete)
--   director:            35
--   content_manager:     19
--   viewer:               4
--   total:               86 (up from 84; zero new permission keys)
-- Safe on both empty fresh databases (before seedDatabase) and live populated databases.

UPDATE "roles"
SET "description" = 'Technical administration, identity, security, governance configuration, audit, diagnostics, vendor subscriptions, analytics, and unreferenced media maintenance deletion (media:read, media:delete only). No media upload, editorial privileges, governance voting, execution, or urgent publish bypass.'
WHERE "key" = 'super_administrator';
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_key", "permission_key")
SELECT v.role_key, v.permission_key
FROM (
  VALUES
    ('super_administrator', 'media:read'),
    ('super_administrator', 'media:delete')
) AS v(role_key, permission_key)
INNER JOIN "roles" r ON r."key" = v.role_key
INNER JOIN "permissions" p ON p."key" = v.permission_key
ON CONFLICT DO NOTHING;
