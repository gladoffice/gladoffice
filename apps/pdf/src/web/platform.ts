// SPDX-License-Identifier: Apache-2.0
/** The editor's file access, through the GladOffice shell's platform (pickers, downloads). */
import {
  isPlatformCancellation,
  mimeTypeForName,
  type Platform as GladOfficePlatform,
} from '@gladoffice/platform';
import { PDF_FILTER, type Platform } from '@/platform';

export function gladofficePlatform(host: GladOfficePlatform): Platform {
  return {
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
      const file = {
        id: crypto.randomUUID(),
        name,
        bytes,
        mimeType: mimeTypeForName(name),
        lastModified: Date.now(),
      };
      try {
        const saved = await host.files.save(file, { saveAs: true });
        return { ok: true, name: saved.name };
      } catch (error) {
        if (isPlatformCancellation(error)) return { ok: false, cancelled: true };
        throw error;
      }
    },
    async openExternal(url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    },
  };
}
