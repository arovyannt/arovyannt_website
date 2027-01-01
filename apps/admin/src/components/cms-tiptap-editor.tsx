'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { EditorContent, useEditor, type JSONContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import {
  Bold,
  Code,
  Heading2,
  Heading3,
  Heading4,
  Link2,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Underline as UnderlineIcon,
  Unlink,
  X,
} from 'lucide-react';
import { SafeCmsHrefSchema, type CmsBodyAst } from '@arovyannt/contracts';
import { Button } from '@arovyannt/ui';
import { normalizeCmsBodyAst, stripHtmlItalicsAndUnsafeAttrs } from '../lib/cms-ast';

export interface CmsTiptapEditorProps {
  value: CmsBodyAst;
  readOnly?: boolean;
  onChange: (nextAst: CmsBodyAst) => void;
}

/**
 * Locked MIT Open-Source Tiptap Core Editor (D-44):
 * - Zero italics (`italic: false`), zero strikethrough (`strike: false`), H2–H4 only.
 * - Paste sanitizer strips `<em>`, `<i>`, inline italic styles, unsafe tags/attrs.
 * - Link dialog enforces `SafeCmsHrefSchema` allowlist.
 * - Normalizes output to canonical Zod-compatible JSON AST (server re-validates independently).
 */
export function CmsTiptapEditor({ value, readOnly = false, onChange }: CmsTiptapEditorProps) {
  const linkDialogRef = useRef<HTMLDialogElement>(null);
  const linkInputId = useId();
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkHref, setLinkHref] = useState('');
  const [linkNewTab, setLinkNewTab] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const editor = useEditor({
    immediatelyRender: false,
    editable: !readOnly,
    extensions: [
      StarterKit.configure({
        italic: false,
        strike: false,
        heading: { levels: [2, 3, 4] },
        link: false,
        underline: false,
      }),
      Underline,
      Link.configure({
        openOnClick: false,
        autolink: false,
        HTMLAttributes: {
          rel: 'noopener noreferrer',
          class: 'underline decoration-gold underline-offset-2 font-medium text-pine',
        },
        validate: (href) => SafeCmsHrefSchema.safeParse(href).success,
      }),
    ],
    content: value as unknown as JSONContent,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': 'Structured content editor',
        class:
          'min-h-64 w-full px-4 py-3 font-sans text-sm leading-relaxed text-pine focus:outline-none [&_h2]:pt-2 [&_h2]:text-lg [&_h2]:font-bold [&_h3]:pt-1 [&_h3]:text-base [&_h3]:font-semibold [&_h4]:text-sm [&_h4]:font-semibold [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_blockquote]:border-l-2 [&_blockquote]:border-gold [&_blockquote]:bg-alabaster [&_blockquote]:px-3 [&_blockquote]:py-1.5 [&_pre]:overflow-x-auto [&_pre]:rounded-sm [&_pre]:bg-pine [&_pre]:p-3 [&_pre]:font-mono [&_pre]:text-xs [&_pre]:text-alabaster [&_code]:rounded-xs [&_code]:bg-tint [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.88em]',
      },
      transformPastedHTML: (html) => stripHtmlItalicsAndUnsafeAttrs(html),
    },
    onUpdate: ({ editor: ed }) => {
      onChange(normalizeCmsBodyAst(ed.getJSON()));
    },
  });

  useEffect(() => {
    if (editor && editor.isEditable !== !readOnly) {
      editor.setEditable(!readOnly);
    }
  }, [editor, readOnly]);

  useEffect(() => {
    const dialog = linkDialogRef.current;
    if (!dialog) return;
    if (linkOpen && !dialog.open) {
      const existing = editor?.getAttributes('link') as
        { href?: string; target?: string } | undefined;
      setLinkHref(existing?.href ?? '');
      setLinkNewTab(existing?.target === '_blank');
      setLinkError(null);
      dialog.showModal();
    } else if (!linkOpen && dialog.open) {
      dialog.close();
    }
  }, [editor, linkOpen]);

  function applyLink(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = linkHref.trim();
    if (!SafeCmsHrefSchema.safeParse(trimmed).success) {
      setLinkError('Enter a safe https, http, mailto, tel, or single-slash relative URL.');
      return;
    }
    editor
      ?.chain()
      .focus()
      .extendMarkRange('link')
      .setLink(linkNewTab ? { href: trimmed, target: '_blank' } : { href: trimmed })
      .run();
    setLinkOpen(false);
  }

  function toolbarBtn(
    label: string,
    icon: React.ReactNode,
    active: boolean,
    onClick: () => void,
    disabled = false,
  ) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={readOnly || disabled || !editor}
        aria-label={label}
        aria-pressed={active}
        title={label}
        className={`inline-flex items-center justify-center rounded-sm border px-2 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine disabled:opacity-40 ${
          active
            ? 'border-pine bg-pine text-alabaster'
            : 'border-border-subtle bg-surface-white text-pine hover:bg-tint'
        }`}
      >
        {icon}
      </button>
    );
  }

  return (
    <div className="overflow-hidden rounded-sm border border-border-subtle bg-surface-white">
      <div
        role="toolbar"
        aria-label="Content formatting toolbar"
        className="flex flex-wrap items-center gap-1 border-b border-border-subtle bg-alabaster px-2 py-2"
      >
        {toolbarBtn(
          'Paragraph',
          <Pilcrow className="size-3.5" aria-hidden="true" />,
          Boolean(editor?.isActive('paragraph')),
          () => editor?.chain().focus().setParagraph().run(),
        )}
        {toolbarBtn(
          'Heading 2',
          <Heading2 className="size-3.5" aria-hidden="true" />,
          Boolean(editor?.isActive('heading', { level: 2 })),
          () => editor?.chain().focus().toggleHeading({ level: 2 }).run(),
        )}
        {toolbarBtn(
          'Heading 3',
          <Heading3 className="size-3.5" aria-hidden="true" />,
          Boolean(editor?.isActive('heading', { level: 3 })),
          () => editor?.chain().focus().toggleHeading({ level: 3 }).run(),
        )}
        {toolbarBtn(
          'Heading 4',
          <Heading4 className="size-3.5" aria-hidden="true" />,
          Boolean(editor?.isActive('heading', { level: 4 })),
          () => editor?.chain().focus().toggleHeading({ level: 4 }).run(),
        )}
        <span className="mx-1 h-5 w-px bg-border-subtle" aria-hidden="true" />
        {toolbarBtn(
          'Bold',
          <Bold className="size-3.5" aria-hidden="true" />,
          Boolean(editor?.isActive('bold')),
          () => editor?.chain().focus().toggleBold().run(),
        )}
        {toolbarBtn(
          'Underline',
          <UnderlineIcon className="size-3.5" aria-hidden="true" />,
          Boolean(editor?.isActive('underline')),
          () => editor?.chain().focus().toggleUnderline().run(),
        )}
        {toolbarBtn(
          'Inline code',
          <Code className="size-3.5" aria-hidden="true" />,
          Boolean(editor?.isActive('code')),
          () => editor?.chain().focus().toggleCode().run(),
        )}
        <span className="mx-1 h-5 w-px bg-border-subtle" aria-hidden="true" />
        {toolbarBtn(
          'Bullet list',
          <List className="size-3.5" aria-hidden="true" />,
          Boolean(editor?.isActive('bulletList')),
          () => editor?.chain().focus().toggleBulletList().run(),
        )}
        {toolbarBtn(
          'Ordered list',
          <ListOrdered className="size-3.5" aria-hidden="true" />,
          Boolean(editor?.isActive('orderedList')),
          () => editor?.chain().focus().toggleOrderedList().run(),
        )}
        {toolbarBtn(
          'Blockquote',
          <Quote className="size-3.5" aria-hidden="true" />,
          Boolean(editor?.isActive('blockquote')),
          () => editor?.chain().focus().toggleBlockquote().run(),
        )}
        {toolbarBtn(
          'Horizontal rule',
          <Minus className="size-3.5" aria-hidden="true" />,
          false,
          () => editor?.chain().focus().setHorizontalRule().run(),
        )}
        <span className="mx-1 h-5 w-px bg-border-subtle" aria-hidden="true" />
        {toolbarBtn(
          'Add or edit link',
          <Link2 className="size-3.5" aria-hidden="true" />,
          Boolean(editor?.isActive('link')),
          () => setLinkOpen(true),
        )}
        {toolbarBtn(
          'Remove link',
          <Unlink className="size-3.5" aria-hidden="true" />,
          false,
          () => editor?.chain().focus().unsetLink().run(),
          !editor?.isActive('link'),
        )}
      </div>

      <EditorContent editor={editor} />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-alabaster px-3 py-1.5 font-sans text-[11px] text-text-secondary">
        <span>Structured JSON only · Raw HTML and italics are blocked automatically.</span>
        <span>H2–H4 headings · Safe URL allowlist enforced on save.</span>
      </div>

      <dialog
        ref={linkDialogRef}
        aria-label="Insert or edit hyperlink"
        onCancel={(e) => {
          e.preventDefault();
          setLinkOpen(false);
        }}
        className="ar-dialog m-auto w-[min(92vw,28rem)] rounded-lg border border-border-gold bg-surface-white p-0 text-pine shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border-subtle bg-pine px-5 py-3 text-alabaster">
          <h3 className="font-sans text-sm font-semibold">Insert link</h3>
          <button
            type="button"
            onClick={() => setLinkOpen(false)}
            aria-label="Close link dialog"
            className="rounded-sm p-1 text-alabaster hover:bg-pine-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={applyLink} className="space-y-3 p-5">
          <div>
            <label htmlFor={linkInputId} className="block font-sans text-xs font-medium text-pine">
              Destination URL
            </label>
            <input
              id={linkInputId}
              type="text"
              required
              value={linkHref}
              onChange={(e) => setLinkHref(e.target.value)}
              placeholder="https://arovyannt.in/services or /about"
              className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            />
          </div>
          <label className="flex items-center gap-2 font-sans text-xs text-pine">
            <input
              type="checkbox"
              checked={linkNewTab}
              onChange={(e) => setLinkNewTab(e.target.checked)}
              className="size-4 accent-pine"
            />
            <span>Open in new tab (external links)</span>
          </label>
          {linkError ? (
            <p
              role="alert"
              className="rounded-sm border border-pine bg-tint px-3 py-2 text-xs font-medium text-pine"
            >
              {linkError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setLinkOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Apply link
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
