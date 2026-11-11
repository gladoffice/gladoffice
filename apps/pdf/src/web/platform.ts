// SPDX-License-Identifier: Apache-2.0
/** The editor's file access, through the GladOffice shell's platform (pickers, downloads). */
import {
  isPlatformCancellation,
  mimeTypeForName,
  type EditorContext,
  type Platform as GladOfficePlatform,
} from '@gladoffice/platform';
import { PDF_FILTER, type OpenedFile, type Platform } from '@/platform';
import { UserFacingError } from '@/app/error-message';

export function gladofficePlatform(
  host: GladOfficePlatform,
  options: {
    openNew?: EditorContext['openNew'];
    isCurrent?: () => boolean;
    exportFile: EditorContext['exportFile'];
    convertToPdf?: EditorContext['convertToPdf'];
  },
): Platform {
  const platform: Platform = {
    // the desktop app sends outside requests itself (docs/spec/desktop-network.md)
    ...(host.network ? { fetch: host.network.fetch } : {}),
    ...(host.app ? { inApp: true } : {}),
    // The shell's own New route, as Home and Docs use: an "Untitled PDF" tab that starts clean.
    newDocument() {
      if (options.isCurrent?.() === false) return false;
      window.dispatchEvent(new CustomEvent('gladoffice-new-request', { detail: { kind: 'pdf' } }));
      return true;
    },
    // Word, Excel and PowerPoint become PDF in their own editor, through the shell
    ...(options.convertToPdf
      ? {
          async convertToPdf(
            file: OpenedFile,
            convert?: Parameters<NonNullable<Platform['convertToPdf']>>[1],
          ) {
            const pdf = await options.convertToPdf!(
              {
                id: crypto.randomUUID(),
                name: file.name,
                bytes: file.bytes,
                mimeType: mimeTypeForName(file.name),
                lastModified: Date.now(),
              },
              convert,
            );
            return pdf.bytes;
          },
        }
      : {}),
    ...(options.openNew
      ? {
          openNew(file: OpenedFile) {
            if (options.isCurrent?.() === false || !file.bytes.length) return false;
            options.openNew!({
              id: crypto.randomUUID(),
              name: file.name,
              bytes: file.bytes.slice(),
              mimeType: mimeTypeForName(file.name),
              lastModified: Date.now(),
            });
            return true;
          },
        }
      : {}),
    async openFiles(opts = {}) {
      const accept = (opts.filters ?? [PDF_FILTER]).flatMap((filter) =>
        filter.extensions.map((ext) => `.${ext}`),
      );
      try {
        const files = await host.files.open({
          accept,
          multiple: opts.multiple ?? false,
          record: false,
        });
        return files.map((file) => ({ name: file.name, bytes: file.bytes }));
      } catch (error) {
        if (isPlatformCancellation(error)) return [];
        throw error;
      }
    },
    async saveAs(name, bytes) {
      if (options.isCurrent?.() === false) return { ok: false, cancelled: true };
      const file = {
        id: crypto.randomUUID(),
        name,
        bytes: bytes.slice(),
        mimeType: mimeTypeForName(name),
        lastModified: Date.now(),
      };
      try {
        if (!(await options.exportFile(file))) return { ok: false, cancelled: true };
        return { ok: true, name: file.name };
      } catch (error) {
        if (isPlatformCancellation(error)) return { ok: false, cancelled: true };
        // the shell words its export failures in the UI language (exportFromEditor)
        throw error instanceof Error ? new UserFacingError(error.message, { cause: error }) : error;
      }
    },
    // A link in a PDF is untrusted: only web and mail addresses leave the editor.
    async openExternal(url) {
      if (/^(https?|mailto):/i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
    },
  };
  // the end-to-end tests' hook, only when they ask for debug hooks (e2e/web/helpers.ts)
  const debug = window as Window & {
    __gladofficeDebugHooks?: boolean;
    __gladofficeDebug?: Record<string, unknown>;
  };
  if (debug.__gladofficeDebugHooks === true && platform.convertToPdf)
    debug.__gladofficeDebug = { ...debug.__gladofficeDebug, convertToPdf: platform.convertToPdf };
  return platform;
}
