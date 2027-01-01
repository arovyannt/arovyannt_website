import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaLibraryView } from '../../apps/admin/src/components/media-library-view';

describe('MediaLibraryView — staged presigned upload & savings badge UI', () => {
  const originalFetch = globalThis.fetch;
  const originalXhr = globalThis.XMLHttpRequest;

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function showModalMock(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function closeMock(this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.XMLHttpRequest = originalXhr;
    vi.restoreAllMocks();
  });

  const baseProps = {
    initialData: {
      items: [
        {
          id: 'med_1',
          objectKey: 'development/assets/opt.webp',
          envPrefix: 'development',
          bucketScope: 'private',
          mediaKind: 'image' as const,
          mimeType: 'image/webp',
          byteSize: 1_521_430,
          originalByteSize: 3_487_686,
          optimizationProfile: 'webp_q82_max2560',
          width: 2560,
          height: 1707,
          altText: 'Optimized hero photo',
          caption: '',
          visibility: 'private',
          status: 'ready',
          uploadedByUserId: 'u_1',
          uploadedByName: 'Author',
          createdAtUtc: new Date().toISOString(),
          references: [],
        },
        {
          id: 'med_pdf',
          objectKey: 'development/assets/doc.pdf',
          envPrefix: 'development',
          bucketScope: 'private',
          mediaKind: 'pdf' as const,
          mimeType: 'application/pdf',
          byteSize: 204800,
          originalByteSize: 204800,
          optimizationProfile: 'pdf_validated_passthrough',
          width: null,
          height: null,
          altText: 'Company profile PDF',
          caption: '',
          visibility: 'private',
          status: 'ready',
          uploadedByUserId: 'u_1',
          uploadedByName: 'Author',
          createdAtUtc: new Date().toISOString(),
          references: [],
        },
      ],
      total: 2,
      page: 1,
      pageSize: 12,
    },
    storageStatus: {
      driver: 'r2' as const,
      isSimulated: false,
      supportsPresignedUpload: true,
      notice: 'Live private Cloudflare R2 storage active (S3-compatible API).',
    },
    canUpload: true,
    canDelete: true,
    currentUserId: 'u_1',
    isPrivilegedDeleter: false,
  };

  it('displays optimization savings for reduced images only (never PDFs)', () => {
    render(<MediaLibraryView {...baseProps} />);
    expect(screen.getByText(/56\.4% saved/i)).toBeTruthy();
    expect(screen.getByText(/Original: 3\.33 MB/i)).toBeTruthy();
    expect(screen.getByText(/Stored: 1\.45 MB/i)).toBeTruthy();
    expect(screen.queryAllByText(/% saved/i)).toHaveLength(1);
  });

  it('enforces 5 MB image / 10 MB PDF limits client-side before requesting presign URL', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    render(<MediaLibraryView {...baseProps} />);

    fireEvent.click(screen.getByRole('button', { name: 'Upload asset' }));
    const fileInput = screen.getByLabelText(/File/i);
    const form = fileInput.closest('form')!;

    const bigImg = new File([new Uint8Array(5_242_881)], 'huge.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [bigImg] } });
    fireEvent.submit(form);
    expect(await screen.findByText(/exceeds maximum allowed size of 5 MB/i)).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();

    const bigPdf = new File([new Uint8Array(10_485_761)], 'huge.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [bigPdf] } });
    fireEvent.submit(form);
    expect(await screen.findByText(/exceeds maximum allowed size of 10 MB/i)).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('handles presign -> cross-origin XHR PUT (no Content-Length) -> complete, 403 expired, interrupt, and failed finalize', async () => {
    const sentHeaders: Record<string, string> = {};
    let xhrMode: 'ok' | 'expired' | 'interrupt' = 'ok';
    let completeStatus = 200;
    let putCount = 0;

    class MockXhr {
      public status = 0;
      public upload = { onprogress: null as null | ((e: ProgressEvent) => void) };
      public onload: null | (() => void) = null;
      public onerror: null | (() => void) = null;
      public onabort: null | (() => void) = null;
      open(method: string, url: string) {
        expect(method).toBe('PUT');
        expect(url).toContain('r2-mock.invalid');
      }
      setRequestHeader(k: string, v: string) {
        sentHeaders[k.toLowerCase()] = v;
      }
      send() {
        putCount += 1;
        this.upload.onprogress?.({
          lengthComputable: true,
          loaded: 50,
          total: 100,
        } as ProgressEvent);
        if (xhrMode === 'interrupt') {
          this.onabort?.();
          return;
        }
        this.status = xhrMode === 'expired' ? 403 : 200;
        this.onload?.();
      }
    }
    globalThis.XMLHttpRequest = MockXhr as unknown as typeof XMLHttpRequest;

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/presign')) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              mediaAssetId: 'med_new',
              uploadUrl: 'https://r2-mock.invalid/development/staging/abc.png?sig=1',
              requiredHeaders: { 'Content-Type': 'image/png', 'Content-Length': '64' },
            },
          }),
          { status: 201 },
        );
      }
      if (url.includes('/complete')) {
        if (completeStatus !== 200) {
          return new Response(
            JSON.stringify({
              ok: false,
              error: { message: 'Unsupported or disallowed file signature.' },
            }),
            { status: completeStatus },
          );
        }
        return new Response(JSON.stringify({ ok: true, data: { id: 'med_new' } }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, data: baseProps.initialData }), {
        status: 200,
      });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<MediaLibraryView {...baseProps} />);
    const validFile = new File([new Uint8Array(64)], 'valid.png', { type: 'image/png' });

    // 1. Happy path + duplicate-submit double fire -> only 1 PUT executed.
    fireEvent.click(screen.getByRole('button', { name: 'Upload asset' }));
    const fileInput = screen.getByLabelText(/File/i);
    const form = fileInput.closest('form')!;
    fireEvent.change(fileInput, { target: { files: [validFile] } });
    fireEvent.submit(form);
    fireEvent.submit(form);

    await waitFor(() => {
      expect(screen.getByText(/Asset verified, optimized, and stored privately/i)).toBeTruthy();
    });
    expect(putCount).toBe(1);
    expect(sentHeaders['content-type']).toBe('image/png');
    expect(sentHeaders['content-length']).toBeUndefined();

    // 2. Expired presigned URL (403)
    xhrMode = 'expired';
    fireEvent.click(screen.getByRole('button', { name: 'Upload asset' }));
    fireEvent.change(screen.getByLabelText(/File/i), { target: { files: [validFile] } });
    fireEvent.submit(screen.getByLabelText(/File/i).closest('form')!);
    expect(await screen.findByText(/authorization expired/i)).toBeTruthy();

    // 3. Interrupted upload (abort)
    xhrMode = 'interrupt';
    fireEvent.submit(screen.getByLabelText(/File/i).closest('form')!);
    expect(await screen.findByText(/interrupted before completion/i)).toBeTruthy();

    // 4. Failed finalization (server rejects signature)
    xhrMode = 'ok';
    completeStatus = 400;
    fireEvent.submit(screen.getByLabelText(/File/i).closest('form')!);
    expect(await screen.findByText(/Unsupported or disallowed file signature/i)).toBeTruthy();
  });
});
