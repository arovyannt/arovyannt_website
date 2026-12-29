import 'server-only';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { SESSION_POLICY } from '@arovyannt/contracts';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** Deterministic sorted-key JSON serialization for immutable payload hashing. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function hashPayload(payload: Record<string, unknown>): string {
  return sha256Hex(canonicalJson(payload));
}

function deriveAesKey(keyMaterial: string): Buffer {
  if (!keyMaterial || keyMaterial.length < 16) {
    throw new Error('AUTH_ENCRYPTION_KEY is missing or too short.');
  }
  return createHash('sha256').update(keyMaterial, 'utf8').digest();
}

export function encryptSecret(plaintext: string, keyMaterial: string): string {
  const key = deriveAesKey(keyMaterial);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptSecret(envelope: string, keyMaterial: string): string {
  const parts = envelope.split(':');
  if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== 'v1') {
    throw new Error('Unsupported encrypted secret format.');
  }
  const [, , ivB64, tagB64, ctB64] = parts;
  if (!ivB64 || !tagB64 || !ctB64) {
    throw new Error('Malformed encrypted secret envelope.');
  }
  const key = deriveAesKey(keyMaterial);
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ctB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function generateOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function generateRecoveryCodes(count = 10): string[] {
  const codes: string[] = [];
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let i = 0; i < count; i++) {
    const raw = randomBytes(10);
    let out = '';
    for (let j = 0; j < 10; j++) {
      const byte = raw[j] ?? 0;
      out += chars[byte % chars.length] ?? 'A';
      if (j === 4) out += '-';
    }
    codes.push(out);
  }
  return codes;
}

export function hashRecoveryCode(code: string, salt: string): string {
  const normalized = code.trim().toUpperCase().replace(/\s+/g, '');
  return sha256Hex(`recovery:v1:${salt}:${normalized}`);
}

export function encodeBase32(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31] ?? '';
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31] ?? '';
  }
  return output;
}

export function decodeBase32(encoded: string): Buffer {
  const clean = encoded.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return encodeBase32(randomBytes(20));
}

export function buildTotpUri(
  secretBase32: string,
  accountEmail: string,
  issuer = 'AROVYANNT',
): string {
  const label = encodeURIComponent(`${issuer}:${accountEmail}`);
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: String(SESSION_POLICY.totpStepSeconds),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function computeTotpAtStep(secretBase32: string, step: number): string {
  const key = decodeBase32(secretBase32);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', key).update(counter).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binCode =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return String(binCode % 1_000_000).padStart(6, '0');
}

/**
 * Verifies an RFC 6238 6-digit TOTP code with replay prevention.
 * Returns `matchedStep` so callers can persist `lastUsedTotpStep` and reject replays.
 */
export function verifyTotpCode(
  secretBase32: string,
  submittedCode: string,
  options: { nowMs?: number; lastUsedStep?: number | null; window?: number } = {},
): { valid: boolean; matchedStep: number | null; replayed: boolean } {
  const normalized = submittedCode.trim();
  if (!/^\d{6}$/.test(normalized)) {
    return { valid: false, matchedStep: null, replayed: false };
  }
  const nowSec = Math.floor((options.nowMs ?? Date.now()) / 1000);
  const currentStep = Math.floor(nowSec / SESSION_POLICY.totpStepSeconds);
  const window = options.window ?? 1;

  for (let delta = -window; delta <= window; delta++) {
    const step = currentStep + delta;
    const expected = computeTotpAtStep(secretBase32, step);
    if (timingSafeEqualStrings(expected, normalized)) {
      if (
        options.lastUsedStep !== null &&
        options.lastUsedStep !== undefined &&
        step <= options.lastUsedStep
      ) {
        return { valid: false, matchedStep: step, replayed: true };
      }
      return { valid: true, matchedStep: step, replayed: false };
    }
  }
  return { valid: false, matchedStep: null, replayed: false };
}
