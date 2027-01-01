import { z } from 'zod';

/**
 * M05 Batch B2 contracts: Structured CMS JSON AST, approvals, scheduling, media,
 * cache invalidation, and provider-independent durable background jobs.
 * Requirement refs: 04-M02..04-M12, 04-N01, 04-N02, 04-S04..04-S07, 16-S08, 17-S02.
 * Decisions: D-36..D-46.
 */

export const URGENT_PUBLISH_ACK_PHRASE = 'I AM RESPONSIBLE' as const;
export const ORDINARY_PUBLISHED_SNAPSHOT_LIMIT = 3 as const;
export const MEDIA_IMAGE_MAX_BYTES = 5_242_880 as const; // 5 MB source cap (owner-revised)
export const MEDIA_PDF_MAX_BYTES = 10_485_760 as const; // 10 MB source cap (owner-revised)
export const MEDIA_DIRECT_UPLOAD_MAX_BYTES = 4_194_304 as const; // 4 MB (under Vercel 4.5 MB limit)
export const MEDIA_MAX_IMAGE_DIMENSION = 2560 as const; // max output long edge (no upscaling)
export const MEDIA_MAX_INPUT_DIMENSION = 16_384 as const; // max decoded input edge (bomb guard)
export const MEDIA_MAX_INPUT_PIXELS = 40_000_000 as const; // 40 MP decoded pixel ceiling
export const MEDIA_PRESIGN_EXPIRES_SECONDS = 300 as const; // 5-minute staged PUT URL TTL
export const MEDIA_ABANDONED_UPLOAD_HOURS = 24 as const; // proposed Batch E cleanup default
export const MEDIA_ORPHAN_GRACE_DAYS = 30 as const; // proposed Batch E orphan grace default
export const INTERNAL_HMAC_MAX_SKEW_SECONDS = 300 as const; // ±5 minutes (D-46)
export const CMS_AST_MAX_DEPTH = 12 as const;
export const CMS_AST_MAX_NODES = 500 as const;

export const ContentTypeSchema = z.enum([
  'homepage',
  'service_category',
  'service',
  'product',
  'insight',
  'about_leadership',
  'legal_policy',
  'site_navigation',
  'seo_global',
]);
export type ContentType = z.infer<typeof ContentTypeSchema>;

export const ContentClassificationSchema = z.enum(['ordinary', 'legal', 'critical']);
export type ContentClassification = z.infer<typeof ContentClassificationSchema>;

export const ContentStatusSchema = z.enum([
  'draft',
  'in_review',
  'changes_requested',
  'approved',
  'scheduled',
  'published',
  'unpublished',
  'archived',
]);
export type ContentStatus = z.infer<typeof ContentStatusSchema>;

export const ContentSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'Slug must be lowercase kebab-case alphanumeric.');

export const Sha256HexSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, 'Expected a lowercase 64-character SHA-256 hex digest.');

/**
 * Fixed predefined optional sections per content type (D-36: zero arbitrary reordering).
 * Mandatory sections (e.g. Hero V4, legal body) cannot be toggled hidden.
 */
export const OPTIONAL_SECTIONS_BY_TYPE: Record<ContentType, readonly string[]> = {
  homepage: ['capabilities_highlight', 'insights_preview', 'cta_banner'],
  service_category: ['overview_stats', 'related_insights', 'faq'],
  service: ['deliverables', 'methodology', 'faq', 'related_services'],
  product: ['architecture_notes', 'roadmap_note', 'faq'],
  insight: ['key_takeaways', 'author_note', 'related_insights'],
  about_leadership: ['philosophy_note', 'milestones'],
  legal_policy: [],
  site_navigation: ['footer_secondary_group'],
  seo_global: [],
};

export function validateSectionVisibility(
  contentType: ContentType,
  visibility: Record<string, boolean>,
): Record<string, boolean> {
  const allowed = new Set(OPTIONAL_SECTIONS_BY_TYPE[contentType]);
  const sanitized: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(visibility)) {
    if (!allowed.has(key)) {
      throw new Error(
        `Section "${key}" is not an optional toggleable section for content type "${contentType}".`,
      );
    }
    if (typeof value !== 'boolean') {
      throw new Error(`Section visibility flag "${key}" must be boolean.`);
    }
    sanitized[key] = value;
  }
  return sanitized;
}

/**
 * Strict safe link URL allowlist (blocks javascript:, data:, vbscript:, file:, protocol-relative //).
 */
export const SafeCmsHrefSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine((raw) => {
    if (raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\')) return true;
    try {
      const u = new URL(raw);
      return (
        u.protocol === 'https:' ||
        u.protocol === 'http:' ||
        u.protocol === 'mailto:' ||
        u.protocol === 'tel:'
      );
    } catch {
      return false;
    }
  }, 'URL must be a safe https, http, mailto, tel, or single-slash relative path.');

/**
 * Locked Tiptap-compatible inline marks (D-44): ZERO italics (`italic` / `em` rejected).
 */
const BoldMarkSchema = z.object({ type: z.literal('bold') }).strict();
const UnderlineMarkSchema = z.object({ type: z.literal('underline') }).strict();
const CodeMarkSchema = z.object({ type: z.literal('code') }).strict();
const LinkMarkSchema = z
  .object({
    type: z.literal('link'),
    attrs: z
      .object({
        href: SafeCmsHrefSchema,
        target: z.enum(['_self', '_blank']).optional(),
      })
      .strict(),
  })
  .strict();

export const CmsMarkSchema = z.discriminatedUnion('type', [
  BoldMarkSchema,
  UnderlineMarkSchema,
  CodeMarkSchema,
  LinkMarkSchema,
]);

export const CmsTextNodeSchema = z
  .object({
    type: z.literal('text'),
    text: z.string().max(10_000),
    marks: z.array(CmsMarkSchema).max(6).optional(),
  })
  .strict();

const AllowedNodeTypes = new Set([
  'doc',
  'text',
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
  'blockquote',
  'codeBlock',
  'hardBreak',
  'horizontalRule',
  'table',
  'tableRow',
  'tableHeader',
  'tableCell',
  'image',
]);

function validateAstNode(
  node: unknown,
  depth: number,
  counter: { count: number },
  ctx: z.RefinementCtx,
  path: Array<string | number>,
): void {
  if (depth > CMS_AST_MAX_DEPTH) {
    ctx.addIssue({
      code: 'custom',
      path,
      message: `Content AST exceeds maximum nesting depth of ${CMS_AST_MAX_DEPTH}.`,
    });
    return;
  }
  counter.count += 1;
  if (counter.count > CMS_AST_MAX_NODES) {
    ctx.addIssue({
      code: 'custom',
      path,
      message: `Content AST exceeds maximum node count of ${CMS_AST_MAX_NODES}.`,
    });
    return;
  }
  if (!node || typeof node !== 'object' || Array.isArray(node)) {
    ctx.addIssue({ code: 'custom', path, message: 'AST node must be a plain object.' });
    return;
  }
  const rec = node as Record<string, unknown>;
  const type = rec.type;
  if (typeof type !== 'string' || !AllowedNodeTypes.has(type)) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'type'],
      message: `Disallowed or unknown AST node type: ${String(type)}.`,
    });
    return;
  }

  for (const key of Object.keys(rec)) {
    if (!['type', 'content', 'text', 'marks', 'attrs'].includes(key)) {
      ctx.addIssue({
        code: 'custom',
        path: [...path, key],
        message: `Unexpected AST property "${key}".`,
      });
      return;
    }
  }

  if (type === 'text') {
    const parsed = CmsTextNodeSchema.safeParse(node);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({ ...issue, path: [...path, ...issue.path] });
      }
    }
    return;
  }

  if (type === 'heading') {
    const attrs = rec.attrs as Record<string, unknown> | undefined;
    const level = attrs?.level;
    if (
      !attrs ||
      Object.keys(attrs).some((k) => k !== 'level') ||
      (level !== 2 && level !== 3 && level !== 4)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: [...path, 'attrs'],
        message: 'Heading nodes must specify level 2, 3, or 4 only.',
      });
    }
  } else if (type === 'image') {
    const attrs = rec.attrs as Record<string, unknown> | undefined;
    if (
      !attrs ||
      typeof attrs.mediaAssetId !== 'string' ||
      attrs.mediaAssetId.trim().length < 1 ||
      typeof attrs.alt !== 'string' ||
      attrs.alt.trim().length < 1 ||
      attrs.alt.length > 300 ||
      Object.keys(attrs).some((k) => k !== 'mediaAssetId' && k !== 'alt' && k !== 'caption')
    ) {
      ctx.addIssue({
        code: 'custom',
        path: [...path, 'attrs'],
        message: 'Image nodes require mediaAssetId and non-empty alt text (max 300 chars).',
      });
    }
  } else if (type === 'codeBlock') {
    const attrs = rec.attrs as Record<string, unknown> | undefined;
    if (attrs && Object.keys(attrs).some((k) => k !== 'language')) {
      ctx.addIssue({
        code: 'custom',
        path: [...path, 'attrs'],
        message: 'codeBlock attrs may only specify language.',
      });
    }
  } else if (rec.attrs !== undefined) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'attrs'],
      message: `Attributes are not permitted on "${type}" nodes.`,
    });
  }

  if (rec.marks !== undefined) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'marks'],
      message: 'Marks are permitted strictly on text nodes.',
    });
  }

  if (rec.content !== undefined) {
    if (!Array.isArray(rec.content)) {
      ctx.addIssue({
        code: 'custom',
        path: [...path, 'content'],
        message: 'Node content must be an array.',
      });
      return;
    }
    for (let i = 0; i < rec.content.length; i++) {
      validateAstNode(rec.content[i], depth + 1, counter, ctx, [...path, 'content', i]);
    }
  }
}

/**
 * Canonical Zod-validated Tiptap JSON AST (D-44):
 * - Zero raw HTML, zero arbitrary attrs, zero event handlers, zero italics.
 * - Safe URL schemes only; bounded depth and node count.
 */
export const CmsBodyAstSchema = z
  .object({
    type: z.literal('doc'),
    content: z.array(z.unknown()).max(CMS_AST_MAX_NODES).default([]),
  })
  .strict()
  .superRefine((doc, ctx) => {
    const counter = { count: 1 };
    for (let i = 0; i < doc.content.length; i++) {
      validateAstNode(doc.content[i], 1, counter, ctx, ['content', i]);
    }
  });
export type CmsBodyAst = { type: 'doc'; content: unknown[] };

export const CmsSeoMetaSchema = z
  .object({
    title: z.string().trim().max(120).optional(),
    description: z.string().trim().max(320).optional(),
    canonicalPath: SafeCmsHrefSchema.optional(),
    noIndex: z.boolean().optional(),
    ogMediaAssetId: z.string().min(1).max(128).optional(),
  })
  .strict();
export type CmsSeoMeta = z.infer<typeof CmsSeoMetaSchema>;

export const CreateContentDraftInputSchema = z
  .object({
    contentType: ContentTypeSchema,
    slug: ContentSlugSchema,
    classification: ContentClassificationSchema.default('ordinary'),
    sectionVisibility: z.record(z.string(), z.boolean()).default({}),
    seoMeta: CmsSeoMetaSchema.default({}),
    bodyAst: CmsBodyAstSchema,
    changeSummary: z.string().trim().max(400).default('Initial draft'),
    mediaAssetIds: z
      .array(
        z.object({
          mediaAssetId: z.string().min(1).max(128),
          refRole: z.enum(['body', 'cover', 'og', 'document']),
        }),
      )
      .max(100)
      .default([]),
  })
  .superRefine((v, ctx) => {
    if (v.contentType === 'legal_policy' && v.classification === 'ordinary') {
      ctx.addIssue({
        code: 'custom',
        path: ['classification'],
        message: 'Legal policy items must be classified as legal or critical.',
      });
    }
  });
export type CreateContentDraftInput = z.infer<typeof CreateContentDraftInputSchema>;

export const SaveContentRevisionInputSchema = z.object({
  contentItemId: z.string().min(1).max(128),
  expectedVersion: z.number().int().min(1),
  sectionVisibility: z.record(z.string(), z.boolean()).optional(),
  seoMeta: CmsSeoMetaSchema.optional(),
  bodyAst: CmsBodyAstSchema,
  changeSummary: z.string().trim().min(1).max(400),
  mediaAssetIds: z
    .array(
      z.object({
        mediaAssetId: z.string().min(1).max(128),
        refRole: z.enum(['body', 'cover', 'og', 'document']),
      }),
    )
    .max(100)
    .default([]),
});
export type SaveContentRevisionInput = z.infer<typeof SaveContentRevisionInputSchema>;

export const RequestContentApprovalInputSchema = z.object({
  contentItemId: z.string().min(1).max(128),
  revisionId: z.string().min(1).max(128),
  linkedGovernanceRequestId: z.string().min(1).max(128).optional(),
});

export const SubmitContentApprovalDecisionInputSchema = z.object({
  requestId: z.string().min(1).max(128),
  expectedPayloadHash: Sha256HexSchema,
  decision: z.enum(['approve', 'reject', 'request_changes']),
  comment: z.string().trim().max(1000).default(''),
});

export const PublishContentInputSchema = z.object({
  contentItemId: z.string().min(1).max(128),
  revisionId: z.string().min(1).max(128),
  expectedVersion: z.number().int().min(1),
  approvalRequestId: z.string().min(1).max(128).optional(),
  urgentBypass: z.boolean().default(false),
  urgentAckPhrase: z.string().optional(),
  urgentReason: z.string().trim().max(1000).optional(),
  /** Required for legal/critical publishing (`I CONFIRM`). */
  confirmationPhrase: z.string().optional(),
  /** Required for legal/critical version archive (`e.g. v1.0`). */
  legalVersionLabel: z.string().trim().min(1).max(64).optional(),
  legalEffectiveAtUtc: z.iso.datetime({ offset: true }).optional(),
});

export const UnpublishContentInputSchema = z.object({
  contentItemId: z.string().min(1).max(128),
  expectedVersion: z.number().int().min(1),
  confirmationPhrase: z.string().optional(),
  reason: z.string().trim().min(5).max(500),
});

export const RollbackContentToDraftInputSchema = z.object({
  contentItemId: z.string().min(1).max(128),
  expectedVersion: z.number().int().min(1),
  sourceRevisionId: z.string().min(1).max(128).optional(),
  sourceLegalVersionId: z.string().min(1).max(128).optional(),
  changeSummary: z.string().trim().min(3).max(400),
});

export const ScheduleContentPublicationInputSchema = z.object({
  contentItemId: z.string().min(1).max(128),
  revisionId: z.string().min(1).max(128),
  scheduledForUtc: z.iso.datetime({ offset: true }),
  displayTimezone: z.string().trim().min(1).max(64).default('Asia/Kolkata'),
  reminderMinutesBefore: z.number().int().min(0).max(10_080).default(60),
  approvalRequestId: z.string().min(1).max(128).optional(),
});

export const MediaMimeTypeSchema = z.enum([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
  'application/pdf',
]);
export type MediaMimeType = z.infer<typeof MediaMimeTypeSchema>;

export const MediaPresignRequestSchema = z
  .object({
    filename: z.string().trim().min(1).max(255),
    declaredMimeType: MediaMimeTypeSchema,
    declaredByteSize: z.number().int().positive().max(MEDIA_PDF_MAX_BYTES),
    altText: z.string().max(300).optional(),
    caption: z.string().max(500).optional(),
  })
  .strict();

export const MediaCompleteRequestSchema = z
  .object({
    mediaAssetId: z.string().trim().min(1).max(128),
  })
  .strict();

export const JobTypeSchema = z.enum([
  'content.publish_scheduled',
  'content.publish_reminder',
  'subscription.renewal_reminder',
  'notification.dispatch_retry',
  'cache.invalidate_public',
  'cache.maintenance_sweep',
  'health.nightly_check',
  'media.orphan_scan',
]);
export type JobType = z.infer<typeof JobTypeSchema>;

export const JobStatusSchema = z.enum([
  'queued',
  'running',
  'succeeded',
  'failed',
  'dead_letter',
  'cancelled_stale',
]);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const InternalTickRequestSchema = z
  .object({
    limit: z.number().int().min(1).max(25).default(10),
    source: z.enum(['event_nudge', 'hourly_sweep', 'manual_admin']).default('hourly_sweep'),
  })
  .strict();

/**
 * Bounded public cache tag taxonomy (`D-42`: zero query/user cardinality, all tags < 256 chars).
 */
export function buildContentCacheTags(contentType: ContentType, slug: string): string[] {
  const tags = new Set<string>(['cms:sitemap']);
  switch (contentType) {
    case 'homepage':
      tags.add('cms:home');
      break;
    case 'service_category':
    case 'service':
      tags.add('cms:services');
      tags.add(`cms:service:${slug}`);
      break;
    case 'product':
      tags.add('cms:products');
      tags.add(`cms:product:${slug}`);
      break;
    case 'insight':
      tags.add('cms:insights');
      tags.add(`cms:insight:${slug}`);
      break;
    case 'about_leadership':
      tags.add('cms:about');
      break;
    case 'legal_policy':
      tags.add(`cms:legal:${slug}`);
      break;
    case 'site_navigation':
      tags.add('cms:nav');
      break;
    case 'seo_global':
      tags.add('cms:seo');
      break;
  }
  return Array.from(tags);
}
