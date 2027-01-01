import { SafeCmsHrefSchema, type CmsBodyAst } from '@arovyannt/contracts';

/**
 * Pure client/server AST normalization & diff helpers for the locked Tiptap editor (D-44).
 * - Strips italics (`italic`/`em`), strike, raw HTML attributes, H1 (downgraded to H2),
 *   and unsafe URLs before submitting to the server (server still re-validates via Zod).
 */

const ALLOWED_MARKS = new Set(['bold', 'underline', 'code', 'link']);
const ALLOWED_NODES = new Set([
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

function normalizeNode(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const node = raw as Record<string, unknown>;
  const type = typeof node.type === 'string' ? node.type : '';
  if (!ALLOWED_NODES.has(type)) {
    // Unwrap disallowed wrappers (preserve safe nested text where possible)
    if (Array.isArray(node.content)) {
      const inner = node.content.map(normalizeNode).filter(Boolean) as Record<string, unknown>[];
      if (inner.length > 0) return { type: 'paragraph', content: inner };
    }
    return null;
  }

  if (type === 'text') {
    const text = typeof node.text === 'string' ? node.text : '';
    const marksRaw = Array.isArray(node.marks) ? node.marks : [];
    const safeMarks: Record<string, unknown>[] = [];
    for (const m of marksRaw) {
      if (!m || typeof m !== 'object') continue;
      const mark = m as Record<string, unknown>;
      const mType = typeof mark.type === 'string' ? mark.type : '';
      if (!ALLOWED_MARKS.has(mType)) continue; // Strips italic, strike, textStyle, etc.
      if (mType === 'link') {
        const attrs = mark.attrs as Record<string, unknown> | undefined;
        const href = typeof attrs?.href === 'string' ? attrs.href.trim() : '';
        if (!SafeCmsHrefSchema.safeParse(href).success) continue;
        const target = attrs?.target === '_blank' ? '_blank' : undefined;
        safeMarks.push(
          target ? { type: 'link', attrs: { href, target } } : { type: 'link', attrs: { href } },
        );
      } else {
        safeMarks.push({ type: mType });
      }
    }
    return safeMarks.length > 0 ? { type: 'text', text, marks: safeMarks } : { type: 'text', text };
  }

  const out: Record<string, unknown> = { type };

  if (type === 'heading') {
    const attrs = node.attrs as Record<string, unknown> | undefined;
    const rawLevel = Number(attrs?.level ?? 2);
    const level = rawLevel <= 2 ? 2 : rawLevel >= 4 ? 4 : 3;
    out.attrs = { level };
  } else if (type === 'codeBlock') {
    const attrs = node.attrs as Record<string, unknown> | undefined;
    if (typeof attrs?.language === 'string' && attrs.language.trim()) {
      out.attrs = { language: attrs.language.trim().slice(0, 32) };
    }
  } else if (type === 'image') {
    const attrs = node.attrs as Record<string, unknown> | undefined;
    if (typeof attrs?.mediaAssetId !== 'string' || typeof attrs?.alt !== 'string') return null;
    out.attrs = {
      mediaAssetId: attrs.mediaAssetId,
      alt: attrs.alt.slice(0, 300),
      ...(typeof attrs.caption === 'string' && attrs.caption.trim()
        ? { caption: attrs.caption.trim().slice(0, 300) }
        : {}),
    };
  }

  if (Array.isArray(node.content)) {
    const children = node.content.map(normalizeNode).filter(Boolean);
    if (children.length > 0) out.content = children;
  }

  return out;
}

export function normalizeCmsBodyAst(raw: unknown): CmsBodyAst {
  const rec =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const rawContent = Array.isArray(rec.content) ? rec.content : [];
  const content = rawContent.map(normalizeNode).filter(Boolean);
  return { type: 'doc', content };
}

/**
 * Extracts readable plain-text lines from a canonical AST for revision comparison.
 */
export function extractAstLines(doc: Record<string, unknown>): string[] {
  const lines: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const rec = node as Record<string, unknown>;
    if (rec.type === 'text' && typeof rec.text === 'string') return;
    if (
      rec.type === 'paragraph' ||
      rec.type === 'heading' ||
      rec.type === 'blockquote' ||
      rec.type === 'codeBlock' ||
      rec.type === 'listItem'
    ) {
      const text = collectInlineText(rec);
      if (text.trim()) {
        const prefix =
          rec.type === 'heading'
            ? `H${String((rec.attrs as Record<string, unknown> | undefined)?.level ?? 2)}: `
            : rec.type === 'listItem'
              ? '• '
              : '';
        lines.push(`${prefix}${text.trim()}`);
      }
      return;
    }
    if (rec.type === 'image') {
      const attrs = rec.attrs as Record<string, unknown> | undefined;
      lines.push(`[Image: ${String(attrs?.alt ?? '')}]`);
      return;
    }
    if (Array.isArray(rec.content)) {
      for (const c of rec.content) walk(c);
    }
  };
  walk(doc);
  return lines;
}

function collectInlineText(node: Record<string, unknown>): string {
  if (node.type === 'text' && typeof node.text === 'string') return node.text;
  if (node.type === 'hardBreak') return ' ';
  if (!Array.isArray(node.content)) return '';
  return node.content
    .map((c) => (c && typeof c === 'object' ? collectInlineText(c as Record<string, unknown>) : ''))
    .join('');
}

export function diffTextLines(
  fromLines: readonly string[],
  toLines: readonly string[],
): Array<{ kind: 'same' | 'removed' | 'added'; text: string }> {
  const out: Array<{ kind: 'same' | 'removed' | 'added'; text: string }> = [];
  const max = Math.max(fromLines.length, toLines.length);
  for (let i = 0; i < max; i++) {
    const a = fromLines[i];
    const b = toLines[i];
    if (a === b && a !== undefined) {
      out.push({ kind: 'same', text: a });
    } else {
      if (a !== undefined) out.push({ kind: 'removed', text: a });
      if (b !== undefined) out.push({ kind: 'added', text: b });
    }
  }
  return out;
}

export function stripHtmlItalicsAndUnsafeAttrs(html: string): string {
  // Neutralize italic/em tags and inline italic styles during paste before ProseMirror parses.
  return html
    .replace(/<\s*\/?\s*(em|i|s|strike|del|script|style|iframe|object|embed)\b[^>]*>/gi, '')
    .replace(/font-style\s*:\s*italic\s*;?/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}
