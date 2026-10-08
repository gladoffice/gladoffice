import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import { LazyStore } from '@tauri-apps/plugin-store';
import { Recents, type RecentEntry } from './recents';
import type { FileFilter, OpenedFile, Platform } from './types';
import { PDF_FILTER } from './types';

let libreOffice: Promise<boolean> | null = null;
const store = new LazyStore('recents.json');
const recents = new Recents({
  load: async () => (await store.get<RecentEntry[]>('list')) ?? [],
  save: async (entries) => {
    await store.set('list', entries);
    await store.save();
  },
});

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

async function readFile(path: string): Promise<OpenedFile> {
  const bytes = await invoke<ArrayBuffer>('read_file', { path });
  return { name: baseName(path), bytes: new Uint8Array(bytes), path };
}

async function writeFile(path: string, bytes: Uint8Array): Promise<void> {
  await invoke('write_file', bytes, { headers: { path } });
}

function dialogFilters(filters: FileFilter[]) {
  return filters.map((f) => ({ name: f.name, extensions: f.extensions }));
}

export const tauriPlatform: Platform = {
  kind: 'tauri',
  isDesktop: () => true,

  async openFiles(opts = {}) {
    const filters = opts.filters ?? [PDF_FILTER];
    const picked = await openDialog({ multiple: opts.multiple ?? false, filters: dialogFilters(filters) });
    if (!picked) return [];
    const paths = Array.isArray(picked) ? picked : [picked];
    return Promise.all(paths.map(readFile));
  },

  async save(file, bytes) {
    if (!file.path) return this.saveAs(file.name, bytes, [PDF_FILTER]);
    await writeFile(file.path, bytes);
    return { ok: true, name: file.name, path: file.path };
  },

  async saveAs(suggestedName, bytes, filters = [PDF_FILTER]) {
    const path = await saveDialog({ defaultPath: suggestedName, filters: dialogFilters(filters) });
    if (!path) return { ok: false, cancelled: true };
    await writeFile(path, bytes);
    return { ok: true, name: baseName(path), path };
  },

  assetUrl(relative) {
    const base = import.meta.env.BASE_URL || '/';
    return `${base.endsWith('/') ? base : base + '/'}${relative.replace(/^\//, '')}`;
  },

  onCloseRequested(guard) {
    // The webview ignores `beforeunload`; the window's close request is the only hook.
    // Registering a listener makes Tauri wait for it; without preventDefault() the
    // API destroys the window once the handler resolves.
    let busy = false;
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      if (busy) {
        event.preventDefault();
        return;
      }
      busy = true;
      try {
        if (!(await guard.confirm())) event.preventDefault();
      } catch (e) {
        console.error('close guard failed', e);
        event.preventDefault();
      } finally {
        busy = false;
      }
    });
    return () => void unlisten.then((f) => f());
  },

  onOpenWithFile(cb) {
    let disposed = false;
    const deliver = async (paths: string[]) => {
      for (const p of paths) {
        if (disposed) return;
        try {
          cb(await readFile(p));
        } catch (e) {
          console.error('open-with failed', e);
        }
      }
    };
    void invoke<string[]>('get_launch_files').then(deliver);
    const unlisten = listen<string[]>('open-files', (e) => void deliver(e.payload));
    return () => {
      disposed = true;
      void unlisten.then((f) => f());
    };
  },

  async listLocalFonts() {
    return [];
  },
  async readLocalFont() {
    return null;
  },
  async hasLibreOffice() {
    if (libreOffice === null) libreOffice = invoke<string | null>('detect_libreoffice').then((p) => !!p).catch(() => false);
    return libreOffice;
  },
  async convertWithLibreOffice(bytes, from, to, options = {}) {
    options.signal?.throwIfAborted();
    const id = await invoke<string>('begin_libreoffice_conversion');
    const cancel = () => { void invoke('cancel_libreoffice_conversion', { id }).catch(() => {}); };
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listen<{ id: string; stage: 'preparing' | 'converting' | 'reading'; seconds: number }>('conversion-progress', ({ payload }) => {
        if (payload.id === id) options.onProgress?.(payload);
      });
      options.signal?.addEventListener('abort', cancel, { once: true });
      options.signal?.throwIfAborted();
      const out = await invoke<ArrayBuffer>('libreoffice_convert', bytes, { headers: { from, to, 'conversion-id': id } });
      options.signal?.throwIfAborted();
      return new Uint8Array(out);
    } catch (error) {
      options.signal?.throwIfAborted();
      throw error;
    } finally {
      options.signal?.removeEventListener('abort', cancel);
      unlisten?.();
      cancel();
    }
  },
  async openExternal(url) {
    await openUrl(url);
  },
  recentFiles() {
    return recents.list();
  },
  async addRecent(file) {
    if (!file.path) return;
    await recents.add({ name: file.name, path: file.path });
  },
  removeRecent(entry) {
    return recents.remove(entry);
  },
  clearRecents() {
    return recents.clear();
  },
  async openRecent(entry) {
    if (!entry.path) return null;
    try {
      return await readFile(entry.path);
    } catch {
      return null;
    }
  },
};
