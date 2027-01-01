import { describe, expect, it } from 'vitest';
import {
  computeOptimizationSavings,
  formatMediaBytes,
  formatOptimizationPercent,
} from '../../apps/admin/src/lib/media-savings';
import { sanitizeWorkflowReturnPath } from '../../apps/admin/src/lib/admin-context';
import {
  sanitizeMediaErrorCode,
  validateRevalidateTargetUrl,
  validateRevalidateTransportHeader,
} from '@arovyannt/auth';

describe('M05 Batch C Final Hardening — Savings indicator & OAuth continuation allowlist', () => {
  it('computes accurate image savings and hides misleading PDF/zero/negative/legacy values', () => {
    const s = computeOptimizationSavings({
      mediaKind: 'image',
      originalByteSize: 3_487_686,
      byteSize: 1_521_430,
    });
    expect(s).not.toBeNull();
    expect(s?.originalLabel).toBe('3.33 MB');
    expect(s?.storedLabel).toBe('1.45 MB');
    expect(s?.percentSavedLabel).toBe('56.4% saved');

    // Never claim PDF compression savings.
    expect(
      computeOptimizationSavings({
        mediaKind: 'pdf',
        originalByteSize: 2_000_000,
        byteSize: 1_000_000,
      }),
    ).toBeNull();

    // Missing legacy metadata, equal size, or larger size -> hidden.
    expect(computeOptimizationSavings({ mediaKind: 'image', byteSize: 5000 })).toBeNull();
    expect(
      computeOptimizationSavings({ mediaKind: 'image', originalByteSize: 5000, byteSize: 5000 }),
    ).toBeNull();
    expect(
      computeOptimizationSavings({ mediaKind: 'image', originalByteSize: 4000, byteSize: 5000 }),
    ).toBeNull();
    expect(
      computeOptimizationSavings({ mediaKind: 'image', originalByteSize: 10000, byteSize: 9998 }),
    ).toBeNull();

    expect(formatMediaBytes(512)).toBe('512 B');
    expect(formatMediaBytes(2048)).toBe('2.0 KB');
  });

  it('never displays 100.0% savings while stored bytes remain (uses >99.9% at boundaries)', () => {
    // Exact 5 MB PNG -> 1,780 B WebP case (~99.966% raw)
    const extreme = computeOptimizationSavings({
      mediaKind: 'image',
      originalByteSize: 5_242_880,
      byteSize: 1_780,
    });
    expect(extreme?.percentSaved).toBe(99.9);
    expect(extreme?.percentSavedLabel).toBe('>99.9% saved');

    // Exact boundary tests for shared aggregate/per-asset formatter
    expect(formatOptimizationPercent(100_000, 60)).toEqual({ percent: 99.9, label: '99.9%' }); // 99.94%
    expect(formatOptimizationPercent(100_000, 50)).toEqual({ percent: 99.9, label: '>99.9%' }); // 99.95%
    expect(formatOptimizationPercent(1_000_000, 1)).toEqual({ percent: 99.9, label: '>99.9%' }); // 99.9999%
    expect(formatOptimizationPercent(1_000, 999)).toEqual({ percent: 0.1, label: '0.1%' });
    expect(formatOptimizationPercent(10_000, 9_995)).toBeNull(); // 0.05% < 0.1%
    expect(formatOptimizationPercent(0, 0)).toBeNull();
    expect(formatOptimizationPercent(1_000, 0)).toBeNull();
    expect(formatOptimizationPercent(1_000, 1_000)).toBeNull();
    expect(formatOptimizationPercent(1_000, 1_200)).toBeNull();
  });

  it('validates outbound Public Web revalidate URL strictly by environment and scheme', () => {
    expect(
      validateRevalidateTargetUrl('http://localhost:3000/api/internal/revalidate', 'development')
        .protocol,
    ).toBe('http:');
    expect(
      validateRevalidateTargetUrl(
        'https://arovyannt-website-git-milestone-05-arovyannt.vercel.app/api/internal/revalidate',
        'preview',
      ).protocol,
    ).toBe('https:');

    expect(() =>
      validateRevalidateTargetUrl('http://localhost:3000/api/internal/revalidate', 'preview'),
    ).toThrow(/HTTPS/i);
    expect(() =>
      validateRevalidateTargetUrl('http://evil.example/api/internal/revalidate', 'development'),
    ).toThrow(/HTTPS/i);
    expect(() =>
      validateRevalidateTargetUrl(
        'https://user:pass@example.com/api/internal/revalidate',
        'preview',
      ),
    ).toThrow(/credentials/i);
    expect(() => validateRevalidateTargetUrl(undefined, 'preview')).toThrow(/not configured/i);
  });

  it('validates generic transport auth headers and blocks partial, malformed, or reserved overrides', () => {
    expect(validateRevalidateTransportHeader(undefined, undefined)).toBeNull();
    expect(validateRevalidateTransportHeader('', '   ')).toBeNull();
    expect(validateRevalidateTransportHeader('X-Vercel-Protection-Bypass', 'a'.repeat(32))).toEqual(
      { name: 'x-vercel-protection-bypass', value: 'a'.repeat(32) },
    );
    expect(validateRevalidateTransportHeader('X-Gateway-Token', 'tok_' + 'b'.repeat(24))).toEqual({
      name: 'x-gateway-token',
      value: 'tok_' + 'b'.repeat(24),
    });

    // Partial configuration fails closed
    expect(() => validateRevalidateTransportHeader('X-Gateway-Token', '')).toThrow(/both be set/i);
    expect(() => validateRevalidateTransportHeader(undefined, 'a'.repeat(32))).toThrow(
      /both be set/i,
    );

    // Invalid header names / values
    expect(() => validateRevalidateTransportHeader('Bad Header:Name', 'a'.repeat(32))).toThrow(
      /invalid HTTP header/i,
    );
    expect(() => validateRevalidateTransportHeader('X-Test-Key', 'short')).toThrow(/length/i);
    expect(() => validateRevalidateTransportHeader('X-Test-Key', 'a'.repeat(20) + '\r\n')).toThrow(
      /both be set|invalid/i,
    );

    // Never echo secret value in validation error messages
    const secretVal = 'SECRET_LEAK_CANARY_' + 'z'.repeat(20);
    expect(() => validateRevalidateTransportHeader('Host', secretVal)).toThrow(/cannot override/i);
    try {
      validateRevalidateTransportHeader('X-Arovyannt-Signature', secretVal);
      expect.unreachable('Should have thrown');
    } catch (err) {
      expect(String(err)).not.toContain(secretVal);
    }

    // Comprehensive reserved, routing, hop-by-hop & HMAC override block
    for (const forbidden of [
      'host',
      'content-type',
      'content-length',
      'transfer-encoding',
      'connection',
      'origin',
      'cookie',
      'forwarded',
      'x-forwarded-for',
      'x-forwarded-host',
      'x-arovyannt-signature',
      'x-arovyannt-timestamp',
      'x-arovyannt-nonce',
      'x-arovyannt-internal',
    ]) {
      expect(() => validateRevalidateTransportHeader(forbidden, 'v'.repeat(32))).toThrow(
        /cannot override/i,
      );
    }
  });

  it('masks internal FINALIZING claim-ownership tokens before UI or API exposure', () => {
    expect(sanitizeMediaErrorCode('FINALIZING:0123456789abcdef01234567')).toBe('FINALIZING');
    expect(sanitizeMediaErrorCode('FINALIZING')).toBe('FINALIZING');
    expect(sanitizeMediaErrorCode('finalizing:secret')).toBe('FINALIZING');
    expect(sanitizeMediaErrorCode('SIGNATURE_MISMATCH')).toBe('SIGNATURE_MISMATCH');
    expect(sanitizeMediaErrorCode(null)).toBeNull();
    expect(sanitizeMediaErrorCode('   ')).toBeNull();
  });

  it('strictly allowlists internal workflow continuation paths and blocks open redirects', () => {
    expect(sanitizeWorkflowReturnPath('/content/ci_0123456789abcdef')).toBe(
      '/content/ci_0123456789abcdef',
    );
    expect(sanitizeWorkflowReturnPath('/content/ci_0123456789abcdef?tab=workflow')).toBe(
      '/content/ci_0123456789abcdef?tab=workflow',
    );

    // Block open redirects, arbitrary queries, sensitive params, or unrelated routes.
    for (const bad of [
      null,
      undefined,
      '',
      'https://evil.example/content/ci_abc',
      '//evil.example/content/ci_abc',
      '/content/ci_abc?tab=workflow&reason=secret',
      '/content/ci_abc?next=/admin',
      '/access',
      '/content/../access',
      'javascript:alert(1)',
    ]) {
      expect(sanitizeWorkflowReturnPath(bad)).toBeNull();
    }
  });
});
