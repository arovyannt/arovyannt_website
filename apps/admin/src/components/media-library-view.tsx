'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { FileText, Image as ImageIcon, Lock, Search, Trash2, Upload, X } from 'lucide-react';
import { Button, StatusBadge } from '@arovyannt/ui';
import type { MediaStorageStatus } from '../lib/media-storage';
import { computeOptimizationSavings, formatMediaBytes } from '../lib/media-savings';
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
  originalByteSize?: number | null;
  optimizationProfile?: string | null;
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
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const uploadingRef = useRef(false);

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
      setUploadProgress(null);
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

  function putWithProgress(
    url: string,
    contentType: string,
    file: File,
    onProgress: (pct: number) => void,
  ): Promise<{ ok: boolean; status: number }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url, true);
      xhr.setRequestHeader('Content-Type', contentType);
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
        }
      };
      xhr.onload = () => resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status });
      xhr.onerror = () => reject(new Error('network_error'));
      xhr.onabort = () => reject(new Error('upload_aborted'));
      xhr.send(file);
    });
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (uploadingRef.current) return;
    if (!selectedFile) {
      setUploadError('Choose a file to upload.');
      return;
    }
    const isPdf = selectedFile.type.trim().toLowerCase() === 'application/pdf';
    const maxAllowed = isPdf ? 10_485_760 : 5_242_880;
    if (selectedFile.size > maxAllowed) {
      setUploadError(
        isPdf
          ? 'PDF exceeds maximum allowed size of 10 MB.'
          : 'Image exceeds maximum allowed size of 5 MB.',
      );
      return;
    }

    setUploadError(null);
    setUploadProgress(null);
    setUploading(true);
    uploadingRef.current = true;
    try {
      if (storageStatus.supportsPresignedUpload) {
        // Two-phase staged direct-to-R2 upload (bypasses Vercel 4.5 MB function body limit).
        setUploadProgress(0);
        const presignRes = await fetch('/api/admin/media/presign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: selectedFile.name,
            declaredMimeType: selectedFile.type,
            declaredByteSize: selectedFile.size,
            altText: altText.trim(),
            caption: caption.trim(),
          }),
        });
        const presignJson = (await presignRes.json()) as {
          ok?: boolean;
          data?: {
            mediaAssetId: string;
            uploadUrl: string;
            requiredHeaders: Record<string, string>;
          };
          error?: { message?: string };
        };
        if (!presignRes.ok || !presignJson.ok || !presignJson.data) {
          setUploadError(presignJson.error?.message ?? 'Unable to authorize upload.');
          setUploadProgress(null);
          return;
        }

        const putRes = await putWithProgress(
          presignJson.data.uploadUrl,
          presignJson.data.requiredHeaders['Content-Type'] ?? selectedFile.type,
          selectedFile,
          (pct) => setUploadProgress(pct),
        );
        if (!putRes.ok) {
          setUploadError(
            putRes.status === 403
              ? 'Upload authorization expired or did not match the file. Please retry to request a fresh upload URL.'
              : 'Direct storage upload failed. Confirm R2 bucket CORS allows this Admin origin and retry.',
          );
          setUploadProgress(null);
          return;
        }

        setUploadProgress(100);
        const completeRes = await fetch('/api/admin/media/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mediaAssetId: presignJson.data.mediaAssetId }),
        });
        const completeJson = (await completeRes.json()) as {
          ok?: boolean;
          error?: { message?: string };
        };
        if (!completeRes.ok || !completeJson.ok) {
          setUploadError(
            completeJson.error?.message ?? 'Uploaded file failed server verification.',
          );
          setUploadProgress(null);
          return;
        }
      } else {
        // Direct server-mediated upload (isolated local tests / in-memory driver).
        const form = new FormData();
        form.append('file', selectedFile);
        form.append('altText', altText.trim());
        form.append('caption', caption.trim());
        const res = await fetch('/api/admin/media', { method: 'POST', body: form });
        const json = (await res.json()) as { ok?: boolean; error?: { message?: string } };
        if (!res.ok || !json.ok) {
          setUploadError(json.error?.message ?? 'Upload failed validation.');
          return;
        }
      }

      setUploadOpen(false);
      setUploadProgress(null);
      await fetchMedia(1);
      setBanner({ tone: 'success', text: 'Asset verified, optimized, and stored privately.' });
    } catch (err) {
      const interrupted = err instanceof Error && err.message === 'upload_aborted';
      setUploadError(
        interrupted
          ? 'Upload was interrupted before completion. Please retry.'
          : 'Network error during upload. Please check your connection and retry.',
      );
      setUploadProgress(null);
    } finally {
      uploadingRef.current = false;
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
        description="Private-by-default images (PNG, JPEG, WebP, AVIF up to 5 MB) and PDFs (up to 10 MB). SVGs, videos, HTML, and unverified signatures are blocked."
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

      <SectionCard
        title={`Stored assets (${data.total})`}
        description="Per-asset savings reflect image optimization only. Physical storage savings from SHA-256 deduplication are tracked separately at the environment bucket level."
      >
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
                          {formatMediaBytes(asset.byteSize)}
                        </StatusBadge>
                      </div>
                      <p className="mt-2 line-clamp-2 text-sm font-semibold text-pine">
                        {asset.altText || 'No alt text provided'}
                      </p>
                      {(() => {
                        const savings = computeOptimizationSavings(asset);
                        if (!savings) return null;
                        return (
                          <p className="mt-1 rounded-xs bg-alabaster px-2 py-1 font-sans text-[11px] font-medium text-pine tabular-nums">
                            Original: {savings.originalLabel} · Stored: {savings.storedLabel} ·{' '}
                            <span className="font-semibold text-sage">
                              {savings.percentSavedLabel}
                            </span>
                          </p>
                        );
                      })()}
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
              File (PNG, JPEG, WebP, AVIF ≤ 5 MB; PDF ≤ 10 MB)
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
          {uploading && uploadProgress !== null ? (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-medium text-pine tabular-nums">
                <span>
                  {uploadProgress < 100
                    ? 'Uploading to private storage…'
                    : 'Verifying & optimizing…'}
                </span>
                <span>{uploadProgress}%</span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={uploadProgress}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Media upload progress"
                className="h-2 w-full overflow-hidden rounded-full bg-tint"
              >
                <div
                  className="h-full rounded-full bg-pine transition-all duration-150"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          ) : null}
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
