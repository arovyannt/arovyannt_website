import { describe, expect, it } from 'vitest';
import {
  CmsBodyAstSchema,
  MEDIA_IMAGE_MAX_BYTES,
  MEDIA_PDF_MAX_BYTES,
  buildContentCacheTags,
  getRequiredReauthTier,
  validateSectionVisibility,
} from '@arovyannt/contracts';
import {
  signInternalRequest,
  sniffMediaSignature,
  validateMediaUpload,
  verifyInternalRequestSignature,
} from '@arovyannt/auth';

const PNG_HEADER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG_HEADER = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const WEBP_HEADER = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const AVIF_HEADER = new Uint8Array([
  0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66,
]);
const MP4_HEADER = new Uint8Array([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32,
]);
const PDF_HEADER = new Uint8Array(Buffer.from('%PDF-1.7\n1 0 obj\n', 'ascii'));
const SVG_HEADER = new Uint8Array(
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8'),
);
const HTML_HEADER = new Uint8Array(Buffer.from('<!doctype html><script>alert(1)</script>', 'utf8'));

describe('M05 Batch B2 — Unit Tests (Contracts, AST XSS, Media, HMAC & Re-Auth)', () => {
  it('validates canonical Tiptap AST, rejects raw HTML, italics, and unsafe URLs', () => {
    const valid = CmsBodyAstSchema.safeParse({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Architecture' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Strong', marks: [{ type: 'bold' }] },
            {
              type: 'text',
              text: ' Link',
              marks: [
                { type: 'link', attrs: { href: 'https://arovyannt.in/services', target: '_self' } },
              ],
            },
          ],
        },
        { type: 'image', attrs: { mediaAssetId: 'med_1', alt: 'Diagram' } },
      ],
    });
    expect(valid.success).toBe(true);

    // Rejects italic mark (D-44)
    expect(
      CmsBodyAstSchema.safeParse({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'No', marks: [{ type: 'italic' }] }],
          },
        ],
      }).success,
    ).toBe(false);

    // Rejects javascript: & data: links
    for (const badHref of ['javascript:alert(1)', 'data:text/html,hi', '//evil.example/x']) {
      expect(
        CmsBodyAstSchema.safeParse({
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: badHref } }] },
              ],
            },
          ],
        }).success,
      ).toBe(false);
    }

    // Rejects raw HTML / unknown nodes / unexpected attrs
    expect(
      CmsBodyAstSchema.safeParse({
        type: 'doc',
        content: [{ type: 'script', content: [{ type: 'text', text: 'alert(1)' }] }],
      }).success,
    ).toBe(false);
    expect(
      CmsBodyAstSchema.safeParse({
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { onclick: 'alert(1)' } }],
      }).success,
    ).toBe(false);
  });

  it('enforces fixed optional sections and bounded cache tags', () => {
    expect(validateSectionVisibility('service', { faq: false, deliverables: true })).toEqual({
      faq: false,
      deliverables: true,
    });
    expect(() => validateSectionVisibility('legal_policy', { body: false })).toThrow();
    expect(() => validateSectionVisibility('homepage', { hero_v4: false })).toThrow();

    const tags = buildContentCacheTags('service', 'cloud-engineering');
    expect(tags).toEqual(['cms:sitemap', 'cms:services', 'cms:service:cloud-engineering']);
    expect(tags.every((t) => t.length < 256)).toBe(true);
  });

  it('sniffs media magic bytes, rejects SVG/HTML/video/spoofed MIME/oversized uploads', () => {
    expect(sniffMediaSignature(PNG_HEADER)?.mimeType).toBe('image/png');
    expect(sniffMediaSignature(JPEG_HEADER)?.mimeType).toBe('image/jpeg');
    expect(sniffMediaSignature(WEBP_HEADER)?.mimeType).toBe('image/webp');
    expect(sniffMediaSignature(AVIF_HEADER)?.mimeType).toBe('image/avif');
    expect(sniffMediaSignature(PDF_HEADER)?.mimeType).toBe('application/pdf');
    expect(sniffMediaSignature(SVG_HEADER)).toBeNull();
    expect(sniffMediaSignature(HTML_HEADER)).toBeNull();
    expect(sniffMediaSignature(MP4_HEADER)).toBeNull();

    const ok = validateMediaUpload({
      bytes: PNG_HEADER,
      declaredMimeType: 'image/png',
      filename: '../../sneaky.png',
      envPrefix: 'test',
    });
    expect(ok.objectKey).toMatch(/^test\/[0-9a-f-]{36}\.png$/);
    expect(ok.contentDisposition).toBe('inline');

    const okPdf = validateMediaUpload({
      bytes: PDF_HEADER,
      declaredMimeType: 'application/pdf',
      filename: 'spec.pdf',
      envPrefix: 'test',
    });
    expect(okPdf.contentDisposition).toBe('attachment');

    // Spoofed MIME & extension mismatch rejected
    expect(() =>
      validateMediaUpload({
        bytes: PNG_HEADER,
        declaredMimeType: 'image/jpeg',
        filename: 'a.jpg',
        envPrefix: 'test',
      }),
    ).toThrow(/does not match/i);
    expect(() =>
      validateMediaUpload({
        bytes: SVG_HEADER,
        declaredMimeType: 'image/svg+xml',
        filename: 'x.svg',
        envPrefix: 'test',
      }),
    ).toThrow(/Unsupported/i);
    expect(() =>
      validateMediaUpload({
        bytes: new Uint8Array(0),
        declaredMimeType: 'image/png',
        filename: 'empty.png',
        envPrefix: 'test',
      }),
    ).toThrow(/empty/i);

    const oversizedImg = new Uint8Array(MEDIA_IMAGE_MAX_BYTES + 1);
    oversizedImg.set(PNG_HEADER);
    expect(() =>
      validateMediaUpload({
        bytes: oversizedImg,
        declaredMimeType: 'image/png',
        filename: 'big.png',
        envPrefix: 'test',
      }),
    ).toThrow(/10 MB/i);

    const oversizedPdf = new Uint8Array(MEDIA_PDF_MAX_BYTES + 1);
    oversizedPdf.set(PDF_HEADER);
    expect(() =>
      validateMediaUpload({
        bytes: oversizedPdf,
        declaredMimeType: 'application/pdf',
        filename: 'big.pdf',
        envPrefix: 'test',
      }),
    ).toThrow(/15 MB/i);
  });

  it('signs/verifies internal HMAC requests and classifies M05 re-auth tiers fail-closed', () => {
    const secret = 's'.repeat(40);
    const nowSec = 1_800_000_000;
    const rawBody = JSON.stringify({ limit: 5, source: 'hourly_sweep' });
    const nonce = 'nonce_1234567890abcdef';
    const sig = signInternalRequest({ secret, timestampSec: nowSec, nonce, rawBody });

    expect(
      verifyInternalRequestSignature({
        secret,
        signature: sig,
        timestampHeader: String(nowSec),
        nonce,
        rawBody,
        nowSec,
      }),
    ).toEqual({ timestampSec: nowSec, nonce });

    expect(() =>
      verifyInternalRequestSignature({
        secret,
        signature: sig,
        timestampHeader: String(nowSec),
        nonce,
        rawBody: '{"limit":6}',
        nowSec,
      }),
    ).toThrow(/Invalid internal request signature/i);

    expect(() =>
      verifyInternalRequestSignature({
        secret,
        signature: sig,
        timestampHeader: String(nowSec - 301),
        nonce,
        rawBody,
        nowSec,
      }),
    ).toThrow(/outside the permitted window/i);

    expect(() =>
      verifyInternalRequestSignature({
        secret: 'too-short',
        signature: sig,
        timestampHeader: String(nowSec),
        nonce,
        rawBody,
        nowSec,
      }),
    ).toThrow(/not configured/i);

    expect(getRequiredReauthTier('content.publish_ordinary')).toBe('routine');
    expect(getRequiredReauthTier('content.publish_urgent')).toBe('critical');
    expect(getRequiredReauthTier('content.publish_legal')).toBe('critical');
    expect(getRequiredReauthTier('content.unknown_op')).toBe('critical');
  });
});
