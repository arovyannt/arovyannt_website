-- M05 Stage 3: Four-Role Permission Realignment
-- Target role_permissions totals:
--   super_administrator: 26 (removed content:*, media:*, newsletter:*; added analytics:read)
--   director:            35 (added content:write, media:upload, media:delete, newsletter:manage, newsletter:export_delete)
--   content_manager:     19 (removed content:publish_urgent; added newsletter:read, newsletter:manage, analytics:read)
--   viewer:               4 (removed governance:*, content:*, media:read; added analytics:read)
--   total:               84 (down from 94; zero new permission keys added)
-- Preserves all users, user_roles, accounts, email_allowlist, invitations, MFA, sessions,
-- governance_policies, and audit history.

UPDATE "roles"
SET "description" = 'Technical administration, identity, security, governance configuration, audit, diagnostics, vendor subscriptions, and analytics. No default editorial/media privileges, governance voting, execution, or urgent publish bypass.'
WHERE "key" = 'super_administrator';
--> statement-breakpoint
UPDATE "roles"
SET "description" = 'Broad business and operational role with full ordinary content authoring, media management, independent ordinary approval, urgent publish by default, critical/legal governance voting and execution, subscriptions, newsletter, audit, and diagnostics.'
WHERE "key" = 'director';
--> statement-breakpoint
UPDATE "roles"
SET "description" = 'Full ordinary editorial workflow, media management, independent ordinary approval, newsletter management, and analytics. Urgent publication privilege may only be granted or revoked via approved governance.'
WHERE "key" = 'content_manager';
--> statement-breakpoint
UPDATE "roles"
SET "description" = 'Read-only business overview and analytics, personal notifications, and own account security. No content, media, governance, access control, audit, or raw diagnostics access.'
WHERE "key" = 'viewer';
--> statement-breakpoint
-- super_administrator: remove default editorial, media, and newsletter privileges
DELETE FROM "role_permissions"
WHERE "role_key" = 'super_administrator'
  AND "permission_key" IN (
    'content:read',
    'content:write',
    'content:preview',
    'content:publish_ordinary',
    'content:publish_legal',
    'content:unpublish',
    'content:rollback',
    'content:schedule',
    'media:read',
    'media:upload',
    'media:delete',
    'newsletter:read',
    'newsletter:manage',
    'newsletter:export_delete'
  );
--> statement-breakpoint
-- content_manager: remove default urgent publication bypass (governance-only grant/revoke)
DELETE FROM "role_permissions"
WHERE "role_key" = 'content_manager'
  AND "permission_key" = 'content:publish_urgent';
--> statement-breakpoint
-- viewer: remove governance, content, and media read access
DELETE FROM "role_permissions"
WHERE "role_key" = 'viewer'
  AND "permission_key" IN (
    'governance:requests:read',
    'governance:policies:read',
    'content:read',
    'content:preview',
    'media:read'
  );
--> statement-breakpoint
-- Add newly aligned privileges (idempotent AND safe on empty DBs before seedDatabase runs)
INSERT INTO "role_permissions" ("role_key", "permission_key")
SELECT v.role_key, v.permission_key
FROM (
  VALUES
    ('super_administrator', 'analytics:read'),
    ('director', 'content:write'),
    ('director', 'media:upload'),
    ('director', 'media:delete'),
    ('director', 'newsletter:manage'),
    ('director', 'newsletter:export_delete'),
    ('content_manager', 'newsletter:read'),
    ('content_manager', 'newsletter:manage'),
    ('content_manager', 'analytics:read'),
    ('viewer', 'analytics:read')
) AS v(role_key, permission_key)
INNER JOIN "roles" r ON r."key" = v.role_key
INNER JOIN "permissions" p ON p."key" = v.permission_key
ON CONFLICT DO NOTHING;
