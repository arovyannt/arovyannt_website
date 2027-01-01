import { z } from 'zod';

/**
 * Authentication, allowlist, invitation, session, MFA, and RBAC contracts.
 * Requirement refs: 05-M01..05-M08, 11-M03, 11-M04, 15-M05, 15-M09.
 */

export const AccountStatusSchema = z.enum(['active', 'suspended']);
export type AccountStatus = z.infer<typeof AccountStatusSchema>;

export const AllowlistStatusSchema = z.enum(['allowed', 'revoked']);
export type AllowlistStatus = z.infer<typeof AllowlistStatusSchema>;

export const InvitationStatusSchema = z.enum(['pending', 'accepted', 'expired', 'revoked']);
export type InvitationStatus = z.infer<typeof InvitationStatusSchema>;

export const RoleKeySchema = z.enum([
  'super_administrator',
  'director',
  'administrator',
  'content_manager',
  'viewer',
]);
export type RoleKey = z.infer<typeof RoleKeySchema>;

export const ROLE_LABELS: Record<RoleKey, string> = {
  super_administrator: 'Super Administrator',
  director: 'Director',
  administrator: 'Administrator',
  content_manager: 'Content Manager',
  viewer: 'Viewer',
};

/** Only the Director role holds equal voting rights in governance quorum. */
export const GOVERNANCE_VOTER_ROLE: RoleKey = 'director';

export const PermissionKeySchema = z.enum([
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
  'governance:requests:review',
  'governance:requests:execute',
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
  // M05 Batch B2 permissions (D-36..D-46)
  'content:preview',
  'content:approve_ordinary',
  'content:publish_ordinary',
  'content:publish_urgent',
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
  'analytics:read',
]);
export type PermissionKey = z.infer<typeof PermissionKeySchema>;

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter a valid email address.')
  .max(254);

export const PasswordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters.')
  .max(128, 'Password must be at most 128 characters.')
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), {
    message: 'Password must include uppercase, lowercase, and numeric characters.',
  });

export const TotpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit authenticator code.');

export const RecoveryCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{4,5}-[A-Z0-9]{4,5}$/, 'Enter a valid recovery code.');

export const SignInInputSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1, 'Password is required.').max(128),
});

export const AcceptInvitationInputSchema = z.object({
  token: z.string().min(20, 'Invalid invitation token.').max(256),
  name: z.string().trim().min(2, 'Full name is required.').max(120),
  password: PasswordSchema,
});

export const CreateInvitationInputSchema = z.object({
  email: EmailSchema,
  /** Optional legacy field — server strictly derives role from email_allowlist and rejects mismatch. */
  roleKey: RoleKeySchema.optional(),
  expiresInHours: z.number().int().min(1).max(168).default(72),
  revokePreviousPending: z.boolean().default(false),
});

export const RequestPasswordResetInputSchema = z.object({
  email: EmailSchema,
});

export const CompletePasswordResetInputSchema = z.object({
  token: z.string().min(20).max(256),
  password: PasswordSchema,
});

export const AllowlistEntryInputSchema = z.object({
  email: EmailSchema,
  /** Explicit role selection required — never defaults to Director. */
  roleKey: RoleKeySchema,
  note: z.string().trim().max(240).optional(),
});

export const ReassignUserRoleInputSchema = z.object({
  targetUserId: z.string().min(1).max(128),
  roleKey: RoleKeySchema,
});

export const SafeRedirectPathSchema = z
  .string()
  .default('/')
  .transform((val) => {
    // Prevent open redirects: allow single-leading-slash relative paths only.
    if (!val.startsWith('/') || val.startsWith('//') || val.includes('\\')) {
      return '/';
    }
    return val;
  });

/** Owner-approved session and tiered re-authentication policy defaults (D-30, D-35). */
export const SESSION_POLICY = {
  inactivityTimeoutMs: 15 * 60 * 1000, // 15 minutes (approved, D-30/D-35)
  absoluteExpiryMs: 12 * 60 * 60 * 1000, // 12 hours (approved, D-30/D-35)
  routineFreshAuthWindowMs: 40 * 60 * 1000, // 40 minutes for routine sensitive operations (D-35)
  criticalFreshAuthWindowMs: 5 * 60 * 1000, // 5 minutes for critical/director/policy operations (D-30/D-35)
  /** Fail-closed backward-compatible alias equal strictly to the 5-minute critical window. */
  freshAuthWindowMs: 5 * 60 * 1000,
  totpStepSeconds: 30,
  totpMaxFailedAttempts: 5,
  totpLockoutMs: 15 * 60 * 1000,
  invitationDefaultHours: 72,
  passwordResetTokenMs: 30 * 60 * 1000, // 30 minutes
} as const;

export const ReauthTierSchema = z.enum(['routine', 'critical']);
export type ReauthTier = z.infer<typeof ReauthTierSchema>;

export const SessionPolicyConfigSchema = z
  .object({
    inactivityTimeoutMinutes: z.number().int().min(1).max(60).default(15),
    absoluteExpiryHours: z.number().int().min(1).max(24).default(12),
    routineFreshAuthWindowMinutes: z.number().int().min(1).max(60).default(40),
    criticalFreshAuthWindowMinutes: z.number().int().min(1).max(15).default(5),
    totpMaxFailedAttempts: z.number().int().min(3).max(10).default(5),
    totpLockoutMinutes: z.number().int().min(5).max(60).default(15),
  })
  .refine((v) => v.routineFreshAuthWindowMinutes >= v.criticalFreshAuthWindowMinutes, {
    message: 'Routine re-authentication window must be >= critical re-authentication window.',
    path: ['routineFreshAuthWindowMinutes'],
  });
export type SessionPolicyConfig = z.infer<typeof SessionPolicyConfigSchema>;

export const UpdateSessionPolicyInputSchema = SessionPolicyConfigSchema.and(
  z.object({
    confirmationPhrase: z.string(),
    reason: z.string().trim().min(5, 'Audit reason must be at least 5 characters.').max(500),
  }),
);
export type UpdateSessionPolicyInput = z.infer<typeof UpdateSessionPolicyInputSchema>;

/**
 * Authoritative classification of all sensitive Admin Console operations (D-35).
 * Any operation not explicitly listed defaults FAIL-CLOSED to 'critical' (5-minute window).
 */
export const SENSITIVE_OPERATION_REAUTH_TIERS = {
  // Routine sensitive operations (40-minute window default)
  'access.allowlist.add_non_director': 'routine',
  'access.allowlist.revoke_non_director': 'routine',
  'access.invitation.create': 'routine',
  'access.invitation.reissue': 'routine',
  'access.invitation.revoke': 'routine',
  'access.user.set_status_non_privileged': 'routine',
  'governance.request.execute_routine': 'routine',
  'content.publish_ordinary': 'routine',
  'content.schedule': 'routine',
  'content.unpublish_ordinary': 'routine',
  'media.delete': 'routine',
  // Critical governance, director privilege, MFA & security policy operations (5-minute window default)
  'access.allowlist.director': 'critical',
  'access.user.set_status_privileged': 'critical',
  'access.role.reassign': 'critical',
  'access.permission.override': 'critical',
  'governance.request.execute_critical': 'critical',
  'governance.policy.toggle': 'critical',
  'governance.policy.threshold_update': 'critical',
  'governance.mode.change': 'critical',
  'security.recovery_codes.regenerate': 'critical',
  'security.session_policy.update': 'critical',
  'content.publish_urgent': 'critical',
  'content.publish_legal': 'critical',
  'content.unpublish_legal': 'critical',
} as const satisfies Record<string, ReauthTier>;

export type SensitiveOperationKey = keyof typeof SENSITIVE_OPERATION_REAUTH_TIERS;

/**
 * Returns the required re-authentication tier for an operation key.
 * Unclassified or unknown keys ALWAYS default fail-closed to 'critical' (5-minute window).
 */
export function getRequiredReauthTier(operationKey: string): ReauthTier {
  if (Object.prototype.hasOwnProperty.call(SENSITIVE_OPERATION_REAUTH_TIERS, operationKey)) {
    return SENSITIVE_OPERATION_REAUTH_TIERS[operationKey as SensitiveOperationKey];
  }
  return 'critical';
}
