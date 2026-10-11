// SPDX-License-Identifier: Apache-2.0
/** The editor's file access, through the GladOffice shell's platform (pickers, downloads). */
import { pdfMutationGate } from '@/app/document/mutation-reservation';
import {
  isPlatformCancellation,
  mimeTypeForName,
  type EditorContext,
  type Platform as GladOfficePlatform,
} from '@gladoffice/platform';
import { PDF_FILTER, type OpenedFile, type Platform } from '@/platform';

export function gladofficePlatform(
  host: GladOfficePlatform,
  options: {
    openNew?: EditorContext['openNew'];
    isCurrent?: () => boolean;
    exportFile?: EditorContext['exportFile'];
  } = {},
): Platform {
  return {
    // The shell's own New route, as Home and Docs use: an "Untitled PDF" tab that starts clean.
    newDocument() {
      if (options.isCurrent?.() === false) return false;
      window.dispatchEvent(new CustomEvent('gladoffice-new-request', { detail: { kind: 'pdf' } }));
      return true;
    },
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
        const files = await host.files.open({ accept, multiple: opts.multiple ?? false });
        return files.map((file) => ({ name: file.name, bytes: file.bytes }));
      } catch (error) {
        if (isPlatformCancellation(error)) return [];
        throw error;
      }
    },
    async saveAs(name, bytes) {
      const mutationLease = pdfMutationGate.enter();
      try {
        if (options.isCurrent?.() === false) return { ok: false, cancelled: true };
        const file = {
          id: crypto.randomUUID(),
          name,
          bytes: bytes.slice(),
          mimeType: mimeTypeForName(name),
          lastModified: Date.now(),
        };
        try {
          if (options.exportFile) {
            if (!(await options.exportFile(file))) return { ok: false, cancelled: true };
          } else {
            await host.files.export(file);
          }
          return { ok: true, name: file.name };
        } catch (error) {
          if (isPlatformCancellation(error)) return { ok: false, cancelled: true };
          throw error;
        }
      } finally {
        mutationLease?.release();
      }
    },
    async openExternal(url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    },
  };
}
