import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ApiErrorResponseSchema,
  AuditEventSchema,
  HealthResponseSchema,
  NotificationEventSchema,
  createApiSuccessSchema,
} from '@arovyannt/contracts';

describe('@arovyannt/contracts', () => {
  it('validates a standard API success envelope', () => {
    const schema = createApiSuccessSchema(z.object({ id: z.string() }));
    const result = schema.safeParse({
      ok: true,
      data: { id: 'svc-01' },
      correlationId: 'corr-123',
      timestamp: '2026-12-25T17:30:00.000Z',
    });
    expect(result.success).toBe(true);
  });

  it('validates a standard API error envelope', () => {
    const result = ApiErrorResponseSchema.safeParse({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid input',
        correlationId: 'corr-456',
        details: [{ field: 'email', message: 'Required' }],
      },
      timestamp: '2026-12-25T17:30:00.000Z',
    });
    expect(result.success).toBe(true);
  });

  it('validates health payloads for web and admin', () => {
    const parsed = HealthResponseSchema.parse({
      status: 'ok',
      service: 'web',
      environment: 'development',
      version: '0.1.0',
      timestamp: '2026-12-25T17:30:00.000Z',
      checks: { app: 'ok', database: 'not_configured' },
    });
    expect(parsed.service).toBe('web');
  });

  it('validates audit event schema', () => {
    const parsed = AuditEventSchema.parse({
      id: 'evt-1',
      occurredAtUtc: '2026-12-25T17:30:00.000Z',
      actorId: 'test-director-1',
      actorRole: 'test_director',
      category: 'governance',
      action: 'revision.approved',
      outcome: 'success',
      revision: 3,
      correlationId: 'corr-789',
      before: { status: 'draft' },
      after: { status: 'approved' },
    });
    expect(parsed.revision).toBe(3);
  });

  it('rejects customer PII dispatched over Telegram', () => {
    const result = NotificationEventSchema.safeParse({
      eventId: 'n-1',
      dedupKey: 'enquiry:1:created',
      templateKey: 'enquiry.created',
      channel: 'telegram',
      severity: 'info',
      status: 'pending',
      attempts: 0,
      createdAtUtc: '2026-12-25T17:30:00.000Z',
      correlationId: 'corr-1',
      containsCustomerPii: true,
      payload: {},
    });
    expect(result.success).toBe(false);
  });
});
