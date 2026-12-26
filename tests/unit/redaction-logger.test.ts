import { describe, expect, it, vi } from 'vitest';
import {
  AppError,
  createCorrelationId,
  createLogger,
  nowUtcIso,
  redactRecord,
} from '@arovyannt/utils';

describe('@arovyannt/utils', () => {
  it('redacts sensitive fields and bearer tokens recursively', () => {
    const redacted = redactRecord({
      action: 'login',
      email: 'director@example.com',
      phone: '+91-9999999999',
      nested: {
        totpSecret: 'SUPER_SECRET',
        apiKey: 'key-123',
        note: 'Authorization header Bearer abc.def.ghi',
      },
      safeCount: 3,
    });

    expect(redacted.email).toBe('[REDACTED]');
    expect(redacted.phone).toBe('[REDACTED]');
    const nested = redacted.nested as Record<string, unknown>;
    expect(nested.totpSecret).toBe('[REDACTED]');
    expect(nested.apiKey).toBe('[REDACTED]');
    expect(nested.note).toBe('Authorization header Bearer [REDACTED]');
    expect(redacted.safeCount).toBe(3);
  });

  it('emits structured JSON logs with automatic redaction', () => {
    const spy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const logger = createLogger('admin');
    logger.info('Director login attempt', { password: 'secret-value', actor: 'test-1' }, 'corr-1');

    expect(spy).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(spy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(payload.service).toBe('admin');
    expect(payload.correlationId).toBe('corr-1');
    expect((payload.context as Record<string, unknown>).password).toBe('[REDACTED]');
    expect((payload.context as Record<string, unknown>).actor).toBe('test-1');
    spy.mockRestore();
  });

  it('creates typed AppError instances, UTC timestamps, and correlation IDs', () => {
    const err = new AppError({
      code: 'FORBIDDEN',
      message: 'Access denied',
      statusCode: 403,
      correlationId: 'c-99',
    });
    expect(err.code).toBe('FORBIDDEN');
    expect(err.statusCode).toBe(403);
    expect(nowUtcIso().endsWith('Z')).toBe(true);
    expect(createCorrelationId().length).toBeGreaterThan(8);
  });
});
