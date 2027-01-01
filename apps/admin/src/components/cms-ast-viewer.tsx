import type { ReactNode } from 'react';
import { SafeCmsHrefSchema } from '@arovyannt/contracts';

/**
 * Pure React renderer for canonical Tiptap JSON AST (D-44).
 * Zero `dangerouslySetInnerHTML`, zero italics, strict URL allowlist.
 */

interface AstMark {
  type: string;
  attrs?: Record<string, unknown>;
}

interface AstNode {
  type?: string;
  text?: string;
  marks?: AstMark[];
  attrs?: Record<string, unknown>;
  content?: AstNode[];
}

function renderTextWithMarks(node: AstNode, key: string): ReactNode {
  let el: ReactNode = node.text ?? '';
  const marks = Array.isArray(node.marks) ? node.marks : [];
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i]!;
    if (m.type === 'bold') {
      el = <strong key={`${key}-b-${i}`}>{el}</strong>;
    } else if (m.type === 'underline') {
      el = (
        <span key={`${key}-u-${i}`} className="underline underline-offset-2">
          {el}
        </span>
      );
    } else if (m.type === 'code') {
      el = (
        <code
          key={`${key}-c-${i}`}
          className="rounded-xs bg-tint px-1 py-0.5 font-mono text-[0.88em] text-pine"
        >
          {el}
        </code>
      );
    } else if (m.type === 'link') {
      const href = typeof m.attrs?.href === 'string' ? m.attrs.href : '';
      if (SafeCmsHrefSchema.safeParse(href).success) {
        const external = m.attrs?.target === '_blank' || href.startsWith('http');
        el = (
          <a
            key={`${key}-l-${i}`}
            href={href}
            rel={external ? 'noopener noreferrer' : undefined}
            target={m.attrs?.target === '_blank' ? '_blank' : undefined}
            className="font-medium text-pine underline decoration-gold underline-offset-2 hover:text-pine-hover"
          >
            {el}
          </a>
        );
      }
    }
  }
  return <span key={key}>{el}</span>;
}

function renderNode(node: AstNode, key: string): ReactNode {
  const children = (node.content ?? []).map((child, idx) => renderNode(child, `${key}-${idx}`));

  switch (node.type) {
    case 'doc':
      return (
        <div className="space-y-3 font-sans text-sm leading-relaxed text-pine">{children}</div>
      );
    case 'text':
      return renderTextWithMarks(node, key);
    case 'paragraph':
      return (
        <p key={key} className="text-sm leading-relaxed text-pine">
          {children.length > 0 ? children : <span className="text-text-secondary">&nbsp;</span>}
        </p>
      );
    case 'heading': {
      const lvl = Number(node.attrs?.level ?? 2);
      if (lvl === 2) {
        return (
          <h2 key={key} className="pt-2 text-lg font-bold tracking-tight text-pine">
            {children}
          </h2>
        );
      }
      if (lvl === 3) {
        return (
          <h3 key={key} className="pt-1 text-base font-semibold text-pine">
            {children}
          </h3>
        );
      }
      return (
        <h4 key={key} className="text-sm font-semibold text-pine">
          {children}
        </h4>
      );
    }
    case 'bulletList':
      return (
        <ul key={key} className="list-disc space-y-1 pl-6 text-sm text-pine">
          {children}
        </ul>
      );
    case 'orderedList':
      return (
        <ol key={key} className="list-decimal space-y-1 pl-6 text-sm text-pine">
          {children}
        </ol>
      );
    case 'listItem':
      return <li key={key}>{children}</li>;
    case 'blockquote':
      return (
        <blockquote
          key={key}
          className="border-l-2 border-gold bg-alabaster px-4 py-2 text-sm text-text-secondary"
        >
          {children}
        </blockquote>
      );
    case 'codeBlock':
      return (
        <pre
          key={key}
          className="overflow-x-auto rounded-sm border border-border-subtle bg-pine p-3 font-mono text-xs text-alabaster"
        >
          <code>{children}</code>
        </pre>
      );
    case 'hardBreak':
      return <br key={key} />;
    case 'horizontalRule':
      return <hr key={key} className="border-border-subtle" />;
    case 'table':
      return (
        <div key={key} className="overflow-x-auto rounded-sm border border-border-subtle">
          <table className="w-full border-collapse text-left text-xs">{children}</table>
        </div>
      );
    case 'tableRow':
      return (
        <tr key={key} className="border-b border-border-subtle last:border-b-0">
          {children}
        </tr>
      );
    case 'tableHeader':
      return (
        <th key={key} className="bg-tint px-3 py-2 font-semibold text-pine">
          {children}
        </th>
      );
    case 'tableCell':
      return (
        <td key={key} className="px-3 py-2 text-pine">
          {children}
        </td>
      );
    case 'image':
      return (
        <figure
          key={key}
          className="rounded-sm border border-border-subtle bg-alabaster p-3 text-xs text-text-secondary"
        >
          <p className="font-medium text-pine">
            Media reference: {String(node.attrs?.alt ?? 'Image')}
          </p>
          {typeof node.attrs?.caption === 'string' && node.attrs.caption ? (
            <figcaption className="mt-1">{node.attrs.caption}</figcaption>
          ) : null}
        </figure>
      );
    default:
      return null;
  }
}

export function CmsAstViewer({ doc }: { doc: Record<string, unknown> | null | undefined }) {
  if (!doc || doc.type !== 'doc') {
    return <p className="font-sans text-xs text-text-secondary">No content body recorded.</p>;
  }
  return renderNode(doc as AstNode, 'ast-root');
}
