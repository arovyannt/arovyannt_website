-- M05: Remove the `administrator` role completely (4-role foundation:
-- super_administrator, director, content_manager, viewer).
-- Broader permission realignment is deferred to the next approved step.
-- Safety: `user_roles`, `email_allowlist`, and `invitations` retain ON DELETE RESTRICT
-- against `roles(key)`, so this migration FAILS CLOSED if any database still references
-- `administrator` in active/historical account tables.

DELETE FROM "role_permissions" WHERE "role_key" = 'administrator';
--> statement-breakpoint
DELETE FROM "roles" WHERE "key" = 'administrator';
