'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { FileText, Image as ImageIcon, Lock, Search, Trash2, Upload, X } from 'lucide-react';
import { Button, StatusBadge } from '@arovyannt/ui';
import type { MediaStorageStatus } from '../lib/media-storage';
import { EmptyState, NoticeBanner, PageHeader, SectionCard } from './ui-helpers';
import { LocalTimestamp } from './local-timestamp';

export interface MediaAssetRow {
  id: string;
  objectKey: string;
  envPrefix: string;
  bucketScope: string;
  mediaKind: 'image' | 'pdf';
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  altText: string;
  caption: string;
  visibility: string;
  status: string;
  uploadedByUserId: string;
  uploadedByName: string;
  createdAtUtc: string;
  references: Array<{ contentItemId: string; slug: string; refRole: string }>;
}

export interface MediaLibraryViewProps {
  initialData: {
    items: MediaAssetRow[];
    total: number;
    page: number;
    pageSize: number;
  };
  storageStatus: MediaStorageStatus;
  canUpload: boolean;
  canDelete: boolean;
  currentUserId: string;
  isPrivilegedDeleter: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(2)} MB`;
}

export function MediaLibraryView({
  initialData,
  storageStatus,
  canUpload,
  canDelete,
  currentUserId,
  isPrivilegedDeleter,
}: MediaLibraryViewProps) {
  const [data, setData] = useState(initialData);
  const [q, setQ] = useState('');
  const [mediaKind, setMediaKind] = useState('');
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(
    null,
  );

  // Upload dialog
  const uploadDialogRef = useRef<HTMLDialogElement>(null);
  const uploadTitleId = useId();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [altText, setAltText] = useState('');
  const [caption, setCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Delete dialog
  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  const [deleteTarget, setDeleteTarget] = useState<MediaAssetRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const d = uploadDialogRef.current;
    if (!d) return;
    if (uploadOpen && !d.open) {
      setSelectedFile(null);
      setAltText('');
      setCaption('');
      setUploadError(null);
      d.showModal();
    } else if (!uploadOpen && d.open) {
      d.close();
    }
  }, [uploadOpen]);

  useEffect(() => {
    const d = deleteDialogRef.current;
    if (!d) return;
    if (deleteTarget && !d.open) d.showModal();
    else if (!deleteTarget && d.open) d.close();
  }, [deleteTarget]);

  async function fetchMedia(nextPage = 1) {
    setLoading(true);
    setBanner(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (mediaKind) params.set('mediaKind', mediaKind);
      params.set('page', String(nextPage));
      params.set('pageSize', String(data.pageSize));
      const res = await fetch(`/api/admin/media?${params.toString()}`);
      const json = (await res.json()) as {
        ok?: boolean;
        data?: typeof initialData;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setBanner({ tone: 'error', text: json.error?.message ?? 'Unable to load media library.' });
        return;
      }
      setData(json.data);
    } finally {
      setLoading(false);
    }
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile) {
      setUploadError('Choose a file to upload.');
      return;
    }
    setUploadError(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', selectedFile);
      form.append('altText', altText.trim());
      form.append('caption', caption.trim());
      const res = await fetch('/api/admin/media', { method: 'POST', body: form });
      const json = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        setUploadError(json.error?.message ?? 'Upload failed validation.');
        setUploading(false);
        return;
      }
      setUploadOpen(false);
      setUploading(false);
      await fetchMedia(1);
      setBanner({ tone: 'success', text: 'Asset verified and stored privately.' });
    } catch {
      setUploadError('Network error during upload.');
      setUploading(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/admin/media/${deleteTarget.id}`, { method: 'DELETE' });
      const json = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        setDeleteTarget(null);
        setBanner({ tone: 'error', text: json.error?.message ?? 'Unable to delete media asset.' });
        return;
      }
      setDeleteTarget(null);
      await fetchMedia(data.page);
      setBanner({ tone: 'success', text: 'Unreferenced media asset deleted.' });
    } finally {
      setDeleting(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Asset Governance"
        title="Media Library"
        description="Private-by-default images (PNG, JPEG, WebP, AVIF up to 10 MB) and PDFs (up to 15 MB). SVGs, videos, HTML, and unverified signatures are blocked."
        actions={
          canUpload ? (
            <Button type="button" variant="primary" onClick={() => setUploadOpen(true)}>
              <Upload className="size-4" aria-hidden="true" />
              <span>Upload asset</span>
            </Button>
          ) : null
        }
      />

      {storageStatus.isSimulated ? (
        <NoticeBanner tone="info">{storageStatus.notice}</NoticeBanner>
      ) : null}

      {banner ? <NoticeBanner tone={banner.tone}>{banner.text}</NoticeBanner> : null}

      <SectionCard title="Filter assets">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchMedia(1);
          }}
          className="flex flex-wrap gap-3"
        >
          <div className="relative min-w-56 flex-1">
            <Search
              className="pointer-events-none absolute top-2.5 left-3 size-4 text-text-secondary"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search media by alt text, caption, or key"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search alt text or caption..."
              className="w-full rounded-sm border border-border-subtle bg-alabaster py-2 pr-3 pl-9 text-sm text-pine"
            />
          </div>
          <select
            aria-label="Asset type filter"
            value={mediaKind}
            onChange={(e) => setMediaKind(e.target.value)}
            className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
          >
            <option value="">All types</option>
            <option value="image">Images</option>
            <option value="pdf">PDF documents</option>
          </select>
          <Button type="submit" variant="secondary" disabled={loading}>
            {loading ? 'Loading…' : 'Apply'}
          </Button>
        </form>
      </SectionCard>

      <SectionCard title={`Stored assets (${data.total})`}>
        {data.items.length === 0 ? (
          <EmptyState
            title="No media assets found"
            description="Upload verified raster images or PDF documents to attach them to governed CMS items."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((asset) => {
              const hasRefs = asset.references.length > 0;
              const isOwner = asset.uploadedByUserId === currentUserId;
              const allowDeleteBtn = canDelete && (isPrivilegedDeleter || isOwner);
              return (
                <article
                  key={asset.id}
                  className="flex flex-col overflow-hidden rounded-md border border-border-subtle bg-surface-white"
                >
                  <div className="flex h-40 items-center justify-center border-b border-border-subtle bg-alabaster">
                    {asset.mediaKind === 'image' ? (
                      <>
                        {/* Authenticated private preview endpoint (no-store, nosniff); Next/Image optimizer bypassed intentionally. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/api/admin/media/${asset.id}/preview`}
                          alt={asset.altText || 'Uploaded media asset'}
                          className="h-full w-full object-contain"
                        />
                      </>
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-pine">
                        <FileText className="size-8 text-sage" aria-hidden="true" />
                        <span className="text-xs font-semibold uppercase">PDF Document</span>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge tone={asset.visibility === 'public' ? 'dark-mint' : 'pine'}>
                          {asset.visibility === 'public' ? (
                            'Published'
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <Lock className="size-3" aria-hidden="true" />
                              Private
                            </span>
                          )}
                        </StatusBadge>
                        <StatusBadge tone="light-neutral">
                          {asset.mediaKind === 'image' ? (
                            <ImageIcon className="mr-1 size-3" aria-hidden="true" />
                          ) : (
                            <FileText className="mr-1 size-3" aria-hidden="true" />
                          )}
                          {formatBytes(asset.byteSize)}
                        </StatusBadge>
                      </div>
                      <p className="mt-2 line-clamp-2 text-sm font-semibold text-pine">
                        {asset.altText || 'No alt text provided'}
                      </p>
                      {asset.caption ? (
                        <p className="mt-0.5 line-clamp-2 text-xs text-text-secondary">
                          {asset.caption}
                        </p>
                      ) : null}
                      <p className="mt-1 text-[11px] text-text-secondary">
                        {asset.mimeType} · {asset.uploadedByName} ·{' '}
                        <LocalTimestamp value={asset.createdAtUtc} />
                      </p>
                      {hasRefs ? (
                        <div className="mt-2 text-[11px] text-pine">
                          Referenced by:{' '}
                          {asset.references.map((r, i) => (
                            <span key={`${r.contentItemId}-${r.refRole}`}>
                              {i > 0 ? ', ' : ''}
                              <Link
                                href={`/content/${r.contentItemId}`}
                                className="font-semibold underline"
                              >
                                /{r.slug}
                              </Link>
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-3">
                      {asset.mediaKind === 'pdf' ? (
                        <a
                          href={`/api/admin/media/${asset.id}/preview`}
                          className="text-xs font-semibold text-pine underline"
                        >
                          Download PDF
                        </a>
                      ) : (
                        <span className="font-mono text-[10px] text-text-secondary">
                          {asset.envPrefix}
                        </span>
                      )}
                      {allowDeleteBtn ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={deleting}
                          onClick={() => setDeleteTarget(asset)}
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          <span>{hasRefs ? 'In use' : 'Delete'}</span>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {totalPages > 1 ? (
          <div className="mt-4 flex items-center justify-between text-xs text-text-secondary">
            <span>
              Page {data.page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={loading || data.page <= 1}
                onClick={() => void fetchMedia(data.page - 1)}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={loading || data.page >= totalPages}
                onClick={() => void fetchMedia(data.page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </SectionCard>

      {/* Upload dialog */}
      <dialog
        ref={uploadDialogRef}
        aria-labelledby={uploadTitleId}
        onCancel={(e) => {
          e.preventDefault();
          if (!uploading) setUploadOpen(false);
        }}
        className="ar-dialog m-auto w-[min(94vw,30rem)] rounded-lg border border-border-gold bg-surface-white p-0 text-pine shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border-subtle bg-pine px-5 py-3.5 text-alabaster">
          <h2 id={uploadTitleId} className="font-sans text-base font-semibold">
            Upload verified media asset
          </h2>
          <button
            type="button"
            disabled={uploading}
            onClick={() => setUploadOpen(false)}
            aria-label="Close upload dialog"
            className="rounded-sm p-1 text-alabaster hover:bg-pine-hover"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={handleUpload} className="space-y-4 p-5">
          <div>
            <label htmlFor="media-file" className="block text-xs font-medium text-pine">
              File (PNG, JPEG, WebP, AVIF ≤ 10 MB; PDF ≤ 15 MB)
            </label>
            <input
              id="media-file"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/avif,application/pdf"
              required
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-xs text-pine"
            />
          </div>
          <div>
            <label htmlFor="media-alt" className="block text-xs font-medium text-pine">
              Alternative text
            </label>
            <input
              id="media-alt"
              type="text"
              maxLength={300}
              value={altText}
              onChange={(e) => setAltText(e.target.value)}
              placeholder="Concise description for accessibility"
              className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
            />
          </div>
          <div>
            <label htmlFor="media-cap" className="block text-xs font-medium text-pine">
              Caption (optional)
            </label>
            <input
              id="media-cap"
              type="text"
              maxLength={500}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
            />
          </div>
          {uploadError ? <NoticeBanner tone="error">{uploadError}</NoticeBanner> : null}
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
            <Button
              type="button"
              variant="secondary"
              disabled={uploading}
              onClick={() => setUploadOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={uploading}>
              {uploading ? 'Verifying & uploading…' : 'Upload asset'}
            </Button>
          </div>
        </form>
      </dialog>

      {/* Delete dialog */}
      <dialog
        ref={deleteDialogRef}
        aria-label="Delete media asset"
        onCancel={(e) => {
          e.preventDefault();
          if (!deleting) setDeleteTarget(null);
        }}
        className="ar-dialog m-auto w-[min(92vw,28rem)] rounded-lg border border-border-gold bg-surface-white p-0 text-pine shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border-subtle bg-pine px-5 py-3.5 text-alabaster">
          <h2 className="font-sans text-base font-semibold">Delete media asset</h2>
          <button
            type="button"
            disabled={deleting}
            onClick={() => setDeleteTarget(null)}
            aria-label="Close delete dialog"
            className="rounded-sm p-1 text-alabaster hover:bg-pine-hover"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div className="space-y-4 p-5">
          {deleteTarget && deleteTarget.references.length > 0 ? (
            <NoticeBanner tone="error">
              Deletion is blocked because this asset is referenced by{' '}
              {deleteTarget.references.length} content item(s). Remove those references before
              deleting.
            </NoticeBanner>
          ) : (
            <p className="text-xs leading-relaxed text-text-secondary">
              This removes the unreferenced asset permanently from the database and active storage
              adapter.
            </p>
          )}
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
            <Button
              type="button"
              variant="secondary"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
            >
              Close
            </Button>
            {deleteTarget && deleteTarget.references.length === 0 ? (
              <Button
                type="button"
                variant="primary"
                disabled={deleting}
                onClick={() => void handleDelete()}
              >
                {deleting ? 'Deleting…' : 'Confirm delete'}
              </Button>
            ) : null}
          </div>
        </div>
      </dialog>
    </div>
  );
}
