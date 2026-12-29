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

/** Proposed session policy defaults (documented for owner review). */
export const SESSION_POLICY = {
  inactivityTimeoutMs: 15 * 60 * 1000, // 15 minutes (approved)
  absoluteExpiryMs: 12 * 60 * 60 * 1000, // 12 hours (proposed)
  freshAuthWindowMs: 5 * 60 * 1000, // 5 minutes for critical operations (proposed)
  totpStepSeconds: 30,
  totpMaxFailedAttempts: 5,
  totpLockoutMs: 15 * 60 * 1000,
  invitationDefaultHours: 72,
  passwordResetTokenMs: 30 * 60 * 1000, // 30 minutes
} as const;
