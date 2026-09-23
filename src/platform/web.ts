import type { FileFilter, LocalFontMeta, OpenedFile, OpenOptions, Platform } from './types';
import { PDF_FILTER } from './types';
import { Recents } from './recents';
import { IndexedDbRecentStorage, readHandle } from './webRecents';

interface PickerType {
  description?: string;
  accept: Record<string, string[]>;
}

interface WindowWithPickers {
  showOpenFilePicker?: (opts: {
    multiple?: boolean;
    types?: PickerType[];
  }) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (opts: {
    suggestedName?: string;
    types?: PickerType[];
  }) => Promise<FileSystemFileHandle>;
  queryLocalFonts?: () => Promise<LocalFontData[]>;
}

interface LocalFontData {
  family: string;
  style: string;
  fullName: string;
  postscriptName: string;
  blob(): Promise<Blob>;
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
  txt: 'text/plain',
  xfdf: 'application/vnd.adobe.xfdf',
  p12: 'application/x-pkcs12',
  pfx: 'application/x-pkcs12',
};

function pickerTypes(filters: FileFilter[]): PickerType[] {
  return filters.map((f) => {
    const accept: Record<string, string[]> = {};
    for (const ext of f.extensions) {
      const mime = MIME[ext] ?? 'application/octet-stream';
      (accept[mime] ??= []).push(`.${ext}`);
    }
    return { description: f.name, accept };
  });
}

function acceptAttr(filters: FileFilter[]): string {
  return filters.flatMap((f) => f.extensions.map((e) => `.${e}`)).join(',');
}

function isAbort(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}

async function pickWithInput(opts: OpenOptions): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = opts.multiple ?? false;
    input.accept = acceptAttr(opts.filters ?? [PDF_FILTER]);
    input.style.display = 'none';
    input.dataset.testid = 'file-input';
    input.addEventListener('change', () => {
      const files = input.files ? Array.from(input.files) : [];
      input.remove();
      resolve(files);
    });
    input.addEventListener('cancel', () => {
      input.remove();
      resolve([]);
    });
    document.body.appendChild(input);
    input.click();
  });
}

function download(name: string, bytes: Uint8Array): void {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const blob = new Blob([bytes as BlobPart], { type: MIME[ext] ?? 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

let localFontCache: LocalFontData[] | null = null;
const recents = new Recents(new IndexedDbRecentStorage());

export const webPlatform: Platform = {
  kind: 'web',
  isDesktop: () => false,

  async openFiles(opts = {}) {
    const w = window as unknown as WindowWithPickers;
    const filters = opts.filters ?? [PDF_FILTER];
    if (w.showOpenFilePicker) {
      try {
        const handles = await w.showOpenFilePicker({
          multiple: opts.multiple ?? false,
          types: pickerTypes(filters),
        });
        const out: OpenedFile[] = [];
        for (const handle of handles) {
          const file = await handle.getFile();
          out.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), handle });
        }
        return out;
      } catch (e) {
        if (isAbort(e)) return [];
        // Fall through to the classic input on any other failure (e.g. cross-origin iframe).
      }
    }
    const files = await pickWithInput({ ...opts, filters });
    const out: OpenedFile[] = [];
    for (const file of files) {
      out.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
    }
    return out;
  },

  async save(file, bytes) {
    const handle = file.handle as FileSystemFileHandle | undefined;
    if (handle && typeof handle.createWritable === 'function') {
      try {
        const writable = await handle.createWritable();
        await writable.write(bytes as BufferSource);
        await writable.close();
        return { ok: true, name: file.name, handle };
      } catch (e) {
        if (isAbort(e)) return { ok: false, cancelled: true };
        // Permission denied or similar: fall back to Save As.
      }
    }
    return this.saveAs(file.name, bytes, [PDF_FILTER]);
  },

  async saveAs(suggestedName, bytes, filters = [PDF_FILTER]) {
    const w = window as unknown as WindowWithPickers;
    if (w.showSaveFilePicker) {
      try {
        const handle = await w.showSaveFilePicker({ suggestedName, types: pickerTypes(filters) });
        const writable = await handle.createWritable();
        await writable.write(bytes as BufferSource);
        await writable.close();
        return { ok: true, name: handle.name, handle };
      } catch (e) {
        if (isAbort(e)) return { ok: false, cancelled: true };
      }
    }
    download(suggestedName, bytes);
    return { ok: true, name: suggestedName };
  },

  assetUrl(relative) {
    const base = import.meta.env.BASE_URL || '/';
    return `${base.endsWith('/') ? base : base + '/'}${relative.replace(/^\//, '')}`;
  },

  onCloseRequested(guard) {
    // Browsers only allow their own generic "leave site?" prompt.
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (guard.hasUnsaved()) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  },

  onOpenWithFile() {
    return () => {};
  },

  async listLocalFonts() {
    const w = window as unknown as WindowWithPickers;
    if (!w.queryLocalFonts) return [];
    try {
      localFontCache = await w.queryLocalFonts();
    } catch {
      return [];
    }
    return localFontCache.map<LocalFontMeta>((f) => ({
      id: f.postscriptName,
      family: f.family,
      style: f.style,
      fullName: f.fullName,
      postscriptName: f.postscriptName,
    }));
  },

  async readLocalFont(id) {
    if (!localFontCache) await this.listLocalFonts();
    const font = localFontCache?.find((f) => f.postscriptName === id);
    if (!font) return null;
    return new Uint8Array(await (await font.blob()).arrayBuffer());
  },

  async hasLibreOffice() {
    return false;
  },
  recentFiles() {
    return recents.list();
  },
  async addRecent(file) {
    if (file.handle) {
      await recents.add({ name: file.name, handle: file.handle });
    } else {
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', file.bytes as BufferSource));
      const recentId = file.recentId ?? `${file.name}:${Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('')}`;
      file.recentId = recentId;
      await recents.add({ name: file.name, recentId, snapshot: file.bytes.slice() });
    }
    window.dispatchEvent(new Event('gladoffice-pdf-recents'));
  },
  async removeRecent(entry) {
    await recents.remove(entry);
    window.dispatchEvent(new Event('gladoffice-pdf-recents'));
  },
  async clearRecents() {
    await recents.clear();
    window.dispatchEvent(new Event('gladoffice-pdf-recents'));
  },
  async openRecent(entry) {
    if (entry.snapshot) return { name: entry.name, bytes: entry.snapshot.slice(), recentId: entry.recentId };
    const read = await readHandle(entry.handle);
    if (!read) return null;
    return { name: read.name, bytes: read.bytes, handle: entry.handle };
  },

  async convertWithLibreOffice() {
    throw new Error('LibreOffice conversion is only available in the desktop app');
  },

  async openExternal(url) {
    window.open(url, '_blank', 'noopener');
  },
};
