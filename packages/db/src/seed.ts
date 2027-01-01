import { MANDATORY_CORE_POLICY_KEYS, type PermissionKey, type RoleKey } from '@arovyannt/contracts';
import { assertDatabaseEnvironmentMatch, type AppDb } from './client';
import {
  appSettings,
  emailAllowlist,
  governancePolicies,
  permissions,
  rolePermissions,
  roles,
} from './schema/index';

/**
 * Idempotent M04 reference & synthetic test data seed.
 * ZERO real director emails, credentials, or personal data.
 *
 * Five explicit roles:
 * - super_administrator: Controlled admin role (NOT a governance bypass or director quorum voter).
 * - director: Equal governance voting privileges across all directors; operational mutations separately assignable.
 * - administrator: Scoped operational & invitation management (NOT a governance voter).
 * - content_manager: Scoped content management & request submission (NOT a governance voter).
 * - viewer: Read-only oversight access (NOT a governance voter).
 */

export const SYNTHETIC_DIRECTOR_EMAILS = [
  'director-1@test.arovyannt.invalid',
  'director-2@test.arovyannt.invalid',
  'director-3@test.arovyannt.invalid',
] as const;

const SEED_ROLES: ReadonlyArray<{
  key: RoleKey;
  label: string;
  description: string;
  isSystem: boolean;
}> = [
  {
    key: 'super_administrator',
    label: 'Super Administrator',
    description:
      'Controlled administrative role for access, policy proposals, and diagnostics. Never bypasses MFA, audit integrity, or director governance quorum.',
    isSystem: true,
  },
  {
    key: 'director',
    label: 'Director',
    description:
      'Equal governance privileges across all directors for peer approvals and oversight. Operational permissions are separately assignable.',
    isSystem: true,
  },
  {
    key: 'administrator',
    label: 'Administrator',
    description:
      'Scoped operational role for invitations, diagnostics, notifications, and content support without director voting authority.',
    isSystem: true,
  },
  {
    key: 'content_manager',
    label: 'Content Manager',
    description:
      'Scoped role for drafting content and submitting governance review requests without approval or policy privileges.',
    isSystem: true,
  },
  {
    key: 'viewer',
    label: 'Viewer',
    description: 'Read-only access to overview, governance status, notifications, and content.',
    isSystem: true,
  },
];

const SEED_PERMISSIONS: ReadonlyArray<{
  key: PermissionKey;
  label: string;
  category: string;
  description: string;
}> = [
  {
    key: 'admin:overview:read',
    label: 'View Overview',
    category: 'admin',
    description: 'View database-backed admin overview metrics.',
  },
  {
    key: 'access:allowlist:read',
    label: 'View Allowlist',
    category: 'access',
    description: 'View server-side email allowlist entries.',
  },
  {
    key: 'access:allowlist:manage',
    label: 'Manage Allowlist',
    category: 'access',
    description: 'Add or revoke email allowlist entries (critical action).',
  },
  {
    key: 'access:invitations:read',
    label: 'View Invitations',
    category: 'access',
    description: 'View invitation records and lifecycle status.',
  },
  {
    key: 'access:invitations:manage',
    label: 'Manage Invitations',
    category: 'access',
    description: 'Create and revoke expiring single-use invitations.',
  },
  {
    key: 'access:users:read',
    label: 'View Users',
    category: 'access',
    description: 'View authorized admin accounts and MFA status.',
  },
  {
    key: 'access:users:suspend',
    label: 'Suspend / Activate Users',
    category: 'access',
    description: 'Suspend or reactivate accounts and revoke sessions (critical action).',
  },
  {
    key: 'access:roles:manage',
    label: 'Manage Roles & Permissions',
    category: 'access',
    description: 'Assign roles or per-user permission overrides (critical action).',
  },
  {
    key: 'governance:requests:read',
    label: 'View Governance Requests',
    category: 'governance',
    description: 'View approval requests, decisions, and review comments.',
  },
  {
    key: 'governance:requests:create',
    label: 'Create Governance Requests',
    category: 'governance',
    description: 'Submit routine or critical governance requests.',
  },
  {
    key: 'governance:requests:review',
    label: 'Review Governance Requests',
    category: 'governance',
    description: 'Approve, reject, or request changes on peer submissions (Director quorum only).',
  },
  {
    key: 'governance:requests:execute',
    label: 'Execute Approved Requests',
    category: 'governance',
    description: 'Execute requests once required peer quorum is met.',
  },
  {
    key: 'governance:policies:read',
    label: 'View Governance Policies',
    category: 'governance',
    description: 'View mandatory core safeguards and configurable policies.',
  },
  {
    key: 'governance:policies:manage',
    label: 'Manage Governance Policies',
    category: 'governance',
    description:
      'Propose or toggle configurable non-core policies with typed confirmation (never bypasses formal quorum).',
  },
  {
    key: 'governance:mode:manage',
    label: 'Manage Operating Mode',
    category: 'governance',
    description: 'Switch between initial_delivery and formal_director_governance.',
  },
  {
    key: 'audit:events:read',
    label: 'View Audit Trail',
    category: 'audit',
    description: 'Search, filter, and inspect redacted audit events.',
  },
  {
    key: 'audit:events:export',
    label: 'Export Audit Trail',
    category: 'audit',
    description: 'Export authorized redacted audit event slices.',
  },
  {
    key: 'notifications:read',
    label: 'View Notifications',
    category: 'notifications',
    description: 'Read in-app notifications and delivery attempts.',
  },
  {
    key: 'notifications:manage',
    label: 'Manage Notifications',
    category: 'notifications',
    description: 'Mark notifications read and trigger safe retries.',
  },
  {
    key: 'settings:security:manage',
    label: 'Manage Own Security',
    category: 'security',
    description: 'Manage own MFA recovery codes, sessions, and password.',
  },
  {
    key: 'system:diagnostics:read',
    label: 'View Diagnostics',
    category: 'system',
    description: 'View authorized operational readiness diagnostics.',
  },
  {
    key: 'content:read',
    label: 'View Content',
    category: 'content',
    description: 'View CMS content records (future M05 module scope).',
  },
  {
    key: 'content:write',
    label: 'Edit Content Drafts',
    category: 'content',
    description: 'Create and edit structured CMS content drafts prior to governance review.',
  },
  {
    key: 'content:preview',
    label: 'Preview Content Drafts',
    category: 'content',
    description: 'View authenticated non-cached CMS previews inside the Admin Console.',
  },
  {
    key: 'content:approve_ordinary',
    label: 'Approve Ordinary Content',
    category: 'content',
    description: 'Provide independent peer approval for ordinary content (no self-approval).',
  },
  {
    key: 'content:publish_ordinary',
    label: 'Publish Ordinary Content',
    category: 'content',
    description: 'Publish peer-approved ordinary content revisions.',
  },
  {
    key: 'content:publish_urgent',
    label: 'Urgent Ordinary Publish Bypass',
    category: 'content',
    description:
      'Publish ordinary content urgently with I AM RESPONSIBLE acknowledgement and mandatory justification (never legal/critical).',
  },
  {
    key: 'content:publish_legal',
    label: 'Publish Legal / Critical Content',
    category: 'content',
    description: 'Publish legal/critical content strictly after executed 2-director quorum.',
  },
  {
    key: 'content:unpublish',
    label: 'Unpublish Content',
    category: 'content',
    description:
      'Withdraw published content immediately (legal requires post-quorum confirmation).',
  },
  {
    key: 'content:rollback',
    label: 'Rollback Content to Draft',
    category: 'content',
    description: 'Create a new draft from a historical snapshot (always follows approval rules).',
  },
  {
    key: 'content:schedule',
    label: 'Schedule Content Publication',
    category: 'content',
    description: 'Schedule approved revisions for future UTC/IST publication.',
  },
  {
    key: 'media:read',
    label: 'View Media Library',
    category: 'media',
    description: 'Browse media asset metadata and references.',
  },
  {
    key: 'media:upload',
    label: 'Upload Media Assets',
    category: 'media',
    description: 'Upload validated raster images (<=10 MB) and PDFs (<=15 MB).',
  },
  {
    key: 'media:delete',
    label: 'Delete Unreferenced Media',
    category: 'media',
    description: 'Delete unreferenced media assets after reference safety check.',
  },
  {
    key: 'subscriptions:read',
    label: 'View Vendor Subscriptions',
    category: 'subscriptions',
    description: 'Read paid vendor subscription metadata and renewal history.',
  },
  {
    key: 'subscriptions:manage',
    label: 'Manage Vendor Subscriptions',
    category: 'subscriptions',
    description: 'Create, renew, and update paid vendor subscription records.',
  },
  {
    key: 'newsletter:read',
    label: 'View Newsletter Subscribers',
    category: 'newsletter',
    description: 'View newsletter subscriber status and consent evidence.',
  },
  {
    key: 'newsletter:manage',
    label: 'Manage Newsletter Subscribers',
    category: 'newsletter',
    description: 'Manage suppression, unsubscribe, and confirmation workflows.',
  },
  {
    key: 'newsletter:export_delete',
    label: 'Export / Delete Newsletter PII',
    category: 'newsletter',
    description: 'Execute privacy export and deletion workflows for newsletter subscribers.',
  },
  {
    key: 'jobs:read',
    label: 'View Background Jobs',
    category: 'ops',
    description: 'Inspect durable job queue, attempts, and dead-letter status.',
  },
  {
    key: 'jobs:retry',
    label: 'Retry Dead-Letter Jobs',
    category: 'ops',
    description: 'Re-queue eligible failed or dead-letter jobs safely.',
  },
  {
    key: 'ops:health:read',
    label: 'View Health Reports',
    category: 'ops',
    description: 'View nightly health-check runs and component findings.',
  },
  {
    key: 'ops:maintenance:run',
    label: 'Run Maintenance Sweeps',
    category: 'ops',
    description: 'Trigger bounded on-demand health checks and failed invalidation retries.',
  },
  {
    key: 'analytics:read',
    label: 'View Analytics Summary',
    category: 'analytics',
    description: 'Director-only analytics summary slot (consented GA4 integration pending M10).',
  },
];

const ROLE_PERMISSION_MAP: Record<RoleKey, readonly PermissionKey[]> = {
  // Controlled administrative role: NO `governance:requests:review` or `governance:requests:execute`
  // so Super Administrator cannot vote in director quorum or bypass peer approvals.
  super_administrator: [
    'admin:overview:read',
    'access:allowlist:read',
    'access:allowlist:manage',
    'access:invitations:read',
    'access:invitations:manage',
    'access:users:read',
    'access:users:suspend',
    'access:roles:manage',
    'governance:requests:read',
    'governance:requests:create',
    'governance:policies:read',
    'governance:policies:manage',
    'governance:mode:manage',
    'audit:events:read',
    'audit:events:export',
    'notifications:read',
    'notifications:manage',
    'settings:security:manage',
    'system:diagnostics:read',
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
    'subscriptions:read',
    'subscriptions:manage',
    'newsletter:read',
    'newsletter:manage',
    'newsletter:export_delete',
    'jobs:read',
    'jobs:retry',
    'ops:health:read',
    'ops:maintenance:run',
  ],
  // Equal governance privileges across all directors. Operational mutations
  // (`access:*:manage`, `access:users:suspend`, `governance:policies:manage`,
  // `governance:mode:manage`, `audit:events:export`) are separately assignable per user.
  director: [
    'admin:overview:read',
    'access:allowlist:read',
    'access:invitations:read',
    'access:users:read',
    'governance:requests:read',
    'governance:requests:create',
    'governance:requests:review',
    'governance:requests:execute',
    'governance:policies:read',
    'audit:events:read',
    'notifications:read',
    'notifications:manage',
    'settings:security:manage',
    'system:diagnostics:read',
    'content:read',
    'content:preview',
    'content:approve_ordinary',
    'content:publish_ordinary',
    'content:publish_urgent',
    'content:publish_legal',
    'content:unpublish',
    'content:rollback',
    'content:schedule',
    'media:read',
    'subscriptions:read',
    'subscriptions:manage',
    'newsletter:read',
    'jobs:read',
    'ops:health:read',
    'analytics:read',
  ],
  administrator: [
    'admin:overview:read',
    'access:allowlist:read',
    'access:invitations:read',
    'access:invitations:manage',
    'access:users:read',
    'audit:events:read',
    'notifications:read',
    'notifications:manage',
    'settings:security:manage',
    'system:diagnostics:read',
    'content:read',
    'content:write',
    'content:preview',
    'media:read',
    'media:upload',
    'media:delete',
    'subscriptions:read',
    'newsletter:read',
    'newsletter:manage',
    'jobs:read',
    'ops:health:read',
  ],
  content_manager: [
    'admin:overview:read',
    'governance:requests:read',
    'governance:requests:create',
    'notifications:read',
    'settings:security:manage',
    'content:read',
    'content:write',
    'content:preview',
    'content:approve_ordinary',
    'content:publish_ordinary',
    'content:publish_urgent',
    'content:unpublish',
    'content:rollback',
    'content:schedule',
    'media:read',
    'media:upload',
    'media:delete',
  ],
  viewer: [
    'admin:overview:read',
    'governance:requests:read',
    'governance:policies:read',
    'notifications:read',
    'settings:security:manage',
    'content:read',
    'content:preview',
    'media:read',
  ],
};

const SEED_POLICIES = [
  {
    key: MANDATORY_CORE_POLICY_KEYS[0],
    label: 'Core Authentication Enforcement',
    description: 'Validates session tokens server-side on every protected request.',
    category: 'operational_restriction' as const,
    isEnabled: true,
    isMandatoryCore: true,
    requiresTypedConfirmation: true,
    requiredQuorum: 2,
    thresholdMode: 'all_other_active_directors' as const,
    thresholdFixedCount: null,
    votingPopulation: 'active_directors_excluding_requester' as const,
  },
  {
    key: MANDATORY_CORE_POLICY_KEYS[1],
    label: 'Server-Side Authorization (RBAC)',
    description: 'Default-deny permission checks at service, route, and mutation boundaries.',
    category: 'operational_restriction' as const,
    isEnabled: true,
    isMandatoryCore: true,
    requiresTypedConfirmation: true,
    requiredQuorum: 2,
    thresholdMode: 'all_other_active_directors' as const,
    thresholdFixedCount: null,
    votingPopulation: 'active_directors_excluding_requester' as const,
  },
  {
    key: MANDATORY_CORE_POLICY_KEYS[2],
    label: 'Mandatory Application-Level MFA',
    description: 'Requires TOTP verification for both password and Google OAuth sessions.',
    category: 'operational_restriction' as const,
    isEnabled: true,
    isMandatoryCore: true,
    requiresTypedConfirmation: true,
    requiredQuorum: 2,
    thresholdMode: 'all_other_active_directors' as const,
    thresholdFixedCount: null,
    votingPopulation: 'active_directors_excluding_requester' as const,
  },
  {
    key: MANDATORY_CORE_POLICY_KEYS[3],
    label: 'Secret & Credential Protection',
    description: 'Prevents secret exposure in responses, client bundles, and audit logs.',
    category: 'operational_restriction' as const,
    isEnabled: true,
    isMandatoryCore: true,
    requiresTypedConfirmation: true,
    requiredQuorum: 2,
    thresholdMode: 'all_other_active_directors' as const,
    thresholdFixedCount: null,
    votingPopulation: 'active_directors_excluding_requester' as const,
  },
  {
    key: MANDATORY_CORE_POLICY_KEYS[4],
    label: 'Append-Only Audit Integrity',
    description: 'Maintains hash-chained redacted audit events with runtime UPDATE/DELETE revoked.',
    category: 'operational_restriction' as const,
    isEnabled: true,
    isMandatoryCore: true,
    requiresTypedConfirmation: true,
    requiredQuorum: 2,
    thresholdMode: 'all_other_active_directors' as const,
    thresholdFixedCount: null,
    votingPopulation: 'active_directors_excluding_requester' as const,
  },
  {
    key: MANDATORY_CORE_POLICY_KEYS[5],
    label: 'Server-Side Input Validation',
    description: 'Validates all API inputs with strict Zod contracts prior to persistence.',
    category: 'operational_restriction' as const,
    isEnabled: true,
    isMandatoryCore: true,
    requiresTypedConfirmation: true,
    requiredQuorum: 2,
    thresholdMode: 'all_other_active_directors' as const,
    thresholdFixedCount: null,
    votingPopulation: 'active_directors_excluding_requester' as const,
  },
  {
    key: 'workflow.routine_peer_approval',
    label: 'Routine Publication Peer Approval',
    description:
      'Requires one other active director approval before routine publishing in formal mode.',
    category: 'business_workflow' as const,
    isEnabled: true,
    isMandatoryCore: false,
    requiresTypedConfirmation: true,
    requiredQuorum: 1,
    thresholdMode: 'fixed_count' as const,
    thresholdFixedCount: 1,
    votingPopulation: 'active_directors_excluding_requester' as const,
  },
  {
    key: 'workflow.critical_dual_approval',
    label: 'Critical Action Dual Peer Approval',
    description:
      'Requires both other active directors (with 3 active directors) to approve deletions, access, and policy weakening.',
    category: 'business_workflow' as const,
    isEnabled: true,
    isMandatoryCore: false,
    requiresTypedConfirmation: true,
    requiredQuorum: 2,
    thresholdMode: 'all_other_active_directors' as const,
    thresholdFixedCount: null,
    votingPopulation: 'active_directors_excluding_requester' as const,
  },
  {
    key: 'restriction.strict_invite_only',
    label: 'Strict Invitation-Only Onboarding',
    description: 'Restricts account creation exclusively to unexpired single-use invitations.',
    category: 'operational_restriction' as const,
    isEnabled: true,
    isMandatoryCore: false,
    requiresTypedConfirmation: true,
    requiredQuorum: 2,
    thresholdMode: 'all_other_active_directors' as const,
    thresholdFixedCount: null,
    votingPopulation: 'active_directors_excluding_requester' as const,
  },
  {
    key: 'github.peer_review_policy',
    label: 'GitHub Peer Review Policy (Integration Ready)',
    description:
      'Placeholder toggle for future supported GitHub API governance sync (no live GitHub mutation in M04).',
    category: 'github_policy' as const,
    isEnabled: false,
    isMandatoryCore: false,
    requiresTypedConfirmation: true,
    requiredQuorum: 2,
    thresholdMode: 'all_other_active_directors' as const,
    thresholdFixedCount: null,
    votingPopulation: 'active_directors_excluding_requester' as const,
  },
];

export async function seedDatabase(
  db: AppDb,
  options: { includeSyntheticAllowlist?: boolean; appEnv?: string } = {},
): Promise<{ roles: number; permissions: number; policies: number; allowlist: number }> {
  const activeEnv = options.appEnv ?? process.env.APP_ENV ?? 'development';

  // Fail closed if someone accidentally runs seed against a database stamped for another environment.
  // Explicit provisioning allows initial stamping only when the marker row does not exist yet.
  await assertDatabaseEnvironmentMatch(db, activeEnv, { requireMarker: false });

  // Strictly additive & transactional: never deletes existing role grants, overrides, users,
  // governance policies, or audit history (safe to re-run against populated environments).
  await db.transaction(async (tx) => {
    for (const role of SEED_ROLES) {
      await tx.insert(roles).values(role).onConflictDoNothing({ target: roles.key });
    }

    for (const perm of SEED_PERMISSIONS) {
      await tx.insert(permissions).values(perm).onConflictDoNothing({ target: permissions.key });
    }

    for (const [roleKey, perms] of Object.entries(ROLE_PERMISSION_MAP) as Array<
      [RoleKey, readonly PermissionKey[]]
    >) {
      for (const permKey of perms) {
        await tx
          .insert(rolePermissions)
          .values({ roleKey, permissionKey: permKey })
          .onConflictDoNothing();
      }
    }

    for (const policy of SEED_POLICIES) {
      await tx
        .insert(governancePolicies)
        .values(policy)
        .onConflictDoNothing({ target: governancePolicies.key });
    }

    await tx
      .insert(appSettings)
      .values({
        key: 'environment.identity',
        valueJson: { appEnv: activeEnv },
        description: 'Immutable environment marker preventing accidental cross-environment access.',
        isProtected: true,
      })
      .onConflictDoNothing({ target: appSettings.key });

    await tx
      .insert(appSettings)
      .values({
        key: 'governance.operating_mode',
        valueJson: { mode: 'initial_delivery' },
        description: 'Active governance mode: initial_delivery or formal_director_governance.',
        isProtected: true,
      })
      .onConflictDoNothing({ target: appSettings.key });

    await tx
      .insert(appSettings)
      .values({
        key: 'security.session_policy',
        valueJson: {
          inactivityTimeoutMinutes: 15,
          absoluteExpiryHours: 12,
          routineFreshAuthWindowMinutes: 40,
          criticalFreshAuthWindowMinutes: 5,
          freshAuthWindowMinutes: 5,
          totpMaxFailedAttempts: 5,
          totpLockoutMinutes: 15,
        },
        description:
          'Server-enforced session expiry and tiered re-authentication windows (D-30, D-35).',
        isProtected: true,
      })
      .onConflictDoNothing({ target: appSettings.key });

    if (options.includeSyntheticAllowlist) {
      for (let idx = 0; idx < SYNTHETIC_DIRECTOR_EMAILS.length; idx++) {
        const email = SYNTHETIC_DIRECTOR_EMAILS[idx];
        if (!email) continue;
        await tx
          .insert(emailAllowlist)
          .values({
            id: `allow-synth-dir-${idx + 1}`,
            email,
            status: 'allowed',
            roleKey: 'director',
            note: `Synthetic test director ${idx + 1} (Phase 1 testing only).`,
          })
          .onConflictDoNothing({ target: emailAllowlist.email });
      }
    }
  });

  const allowlistCount = options.includeSyntheticAllowlist ? SYNTHETIC_DIRECTOR_EMAILS.length : 0;

  return {
    roles: SEED_ROLES.length,
    permissions: SEED_PERMISSIONS.length,
    policies: SEED_POLICIES.length,
    allowlist: allowlistCount,
  };
}
