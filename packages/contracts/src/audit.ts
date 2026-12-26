import { z } from 'zod';

/**
 * Tamper-resistant audit event contract (append-only, redacted before/after).
 * Requirement refs: 06-M01 through 06-M07, 15-M06.
 */
export const AuditOutcomeSchema = z.enum(['success', 'failure', 'denied']);
export type AuditOutcome = z.infer<typeof AuditOutcomeSchema>;

export const AuditActionCategorySchema = z.enum([
  'auth',
  'security',
  'content',
  'media',
  'governance',
  'enquiry',
  'legal',
  'system',
]);
export type AuditActionCategory = z.infer<typeof AuditActionCategorySchema>;

export const AuditEventSchema = z.object({
  id: z.string().min(1),
  occurredAtUtc: z.iso.datetime({ offset: true }),
  actorId: z.string().min(1),
  actorRole: z.enum(['director', 'system', 'anonymous', 'test_director']),
  category: AuditActionCategorySchema,
  action: z.string().min(1).max(120),
  outcome: AuditOutcomeSchema,
  entityType: z.string().min(1).max(80).optional(),
  entityId: z.string().min(1).max(128).optional(),
  revision: z.number().int().nonnegative().optional(),
  correlationId: z.string().min(1),
  before: z.record(z.string(), z.unknown()).optional(),
  after: z.record(z.string(), z.unknown()).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type AuditEvent = z.infer<typeof AuditEventSchema>;
