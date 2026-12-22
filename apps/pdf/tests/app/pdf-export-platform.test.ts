// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import {
  createPlatform,
  PlatformCancelledError,
  type OfficeFile,
  type PlatformStorage,
  type StorageMutation,
  type StoreName,
} from '@gladoffice/platform';
import { gladofficePlatform } from '@/web/platform';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';

function memoryStorage(): PlatformStorage {
  const stores = new Map<StoreName, Map<string, unknown>>();
  const entries = (name: StoreName) => {
    let store = stores.get(name);
    if (!store) stores.set(name, (store = new Map()));
    return store;
  };
  const storage: PlatformStorage = {
    async get<T>(name: StoreName, key: string) {
      return entries(name).get(key) as T | undefined;
    },
    async all<T>(name: StoreName, prefix = '') {
      return [...entries(name)].flatMap(([key, value]) =>
        key.startsWith(prefix) ? [value as T] : [],
      );
    },
    async keys(name) {
      return [...entries(name).keys()];
    },
    async write(mutations: StorageMutation[]) {
      for (const mutation of mutations) {
        if (mutation.delete) entries(mutation.store).delete(mutation.key);
        else entries(mutation.store).set(mutation.key, mutation.value);
      }
    },
    async update<T>(
      read: { store: StoreName; key: string },
      keysOf: StoreName[],
      plan: (value: T | undefined, ...keys: string[][]) => StorageMutation[],
    ) {
      const value = await storage.get<T>(read.store, read.key);
      const keys = await Promise.all(keysOf.map((store) => storage.keys(store)));
      await storage.write(plan(value, ...keys));
    },
  };
  return storage;
}

function fixture() {
  const storage = memoryStorage();
  const download = vi.fn<(file: OfficeFile) => Promise<void>>().mockResolvedValue();
  const host = createPlatform({ storage, download, pickers: () => ({}) });
  return { storage, download, host };
}

describe('PDF derived export platform route', () => {
  it('derived PDF exports preserve real bytes without recents save receipts or recovery writes', async () => {
    const { host, download, storage } = fixture();
    const mutations = vi.spyOn(storage, 'write');
    const bytes = await makeFixture('text');
    // the shell's export goes through the platform's export
    const exportFile = async (file: OfficeFile) => {
      await host.files.export(file);
      return true;
    };
    const result = await gladofficePlatform(host, { exportFile }).saveAs('excerpt.pdf', bytes);
    expect(result).toEqual({ ok: true, name: 'excerpt.pdf' });
    expect(download).toHaveBeenCalledOnce();
    const file = download.mock.calls[0]![0];
    expect(file).toMatchObject({ name: 'excerpt.pdf', mimeType: 'application/pdf', bytes });
    expect(file.id).toBeTruthy();
    expect(Number.isFinite(file.lastModified)).toBe(true);
    const reopened = await PdfDocument.open(file.bytes);
    try {
      expect(extractPageText(reopened, 0)).toContain('Hello One True Doc');
    } finally {
      reopened.dispose();
    }
    expect(await host.files.recent()).toEqual([]);
    expect(await host.autosave.list()).toEqual([]);
    expect(host.files.lastSaveResult(file.id)).toBeUndefined();
    expect(mutations).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'injected shell export controls delivery and cancellation: %s',
    async (ok) => {
      const { host, download } = fixture();
      const exporter = vi.fn<(file: OfficeFile) => Promise<boolean>>().mockResolvedValue(ok);
      const bytes = await makeFixture('blank');
      const result = await gladofficePlatform(host, { exportFile: exporter }).saveAs(
        'copy.pdf',
        bytes,
      );
      expect(exporter).toHaveBeenCalledOnce();
      expect(exporter.mock.calls[0]![0]).toMatchObject({ name: 'copy.pdf', bytes });
      expect(download).not.toHaveBeenCalled();
      expect(result).toEqual(ok ? { ok: true, name: 'copy.pdf' } : { ok: false, cancelled: true });
      expect(await host.files.recent()).toEqual([]);
    },
  );

  it('export cancellation is quiet while non-cancellation failures remain visible', async () => {
    const { host } = fixture();
    const bytes = await makeFixture('blank');
    const exporter = vi
      .fn<(file: OfficeFile) => Promise<boolean>>()
      .mockRejectedValueOnce(new PlatformCancelledError('Export file'))
      .mockRejectedValueOnce(new Error('Disk unavailable'));
    const adapter = gladofficePlatform(host, { exportFile: exporter });
    expect(await adapter.saveAs('copy.pdf', bytes)).toEqual({ ok: false, cancelled: true });
    await expect(adapter.saveAs('copy.pdf', bytes)).rejects.toThrow('Disk unavailable');
    expect(await host.files.recent()).toEqual([]);
  });

  it('disposed export adapters reject delivery before invoking the host', async () => {
    const { host, download } = fixture();
    const exporter = vi.fn<(file: OfficeFile) => Promise<boolean>>().mockResolvedValue(true);
    const adapter = gladofficePlatform(host, { exportFile: exporter, isCurrent: () => false });
    expect(await adapter.saveAs('copy.pdf', await makeFixture('blank'))).toEqual({
      ok: false,
      cancelled: true,
    });
    expect(exporter).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
  });

  it('export snapshots its bytes before asynchronous shell delivery', async () => {
    const { host } = fixture();
    const bytes = await makeFixture('blank');
    const expected = bytes.slice();
    let finish!: (ok: boolean) => void;
    const exporter = vi.fn(
      (_: OfficeFile) =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    );
    const pending = gladofficePlatform(host, { exportFile: exporter }).saveAs('copy.pdf', bytes);
    bytes.fill(0);
    expect(exporter.mock.calls[0]![0].bytes).toEqual(expected);
    finish(true);
    expect(await pending).toEqual({ ok: true, name: 'copy.pdf' });
  });
});

describe('PDF link targets', () => {
  it('PDF links open only http, https and mailto addresses', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const platform = gladofficePlatform(fixture().host, { exportFile: async () => true });
    const allowed = ['https://example.com/a', 'HTTP://example.com/', 'mailto:someone@example.com'];
    for (const uri of [
      ...allowed,
      'javascript:alert(1)',
      'file:///etc/passwd',
      'data:text/html,<p>x</p>',
      'blob:https://example.com/id',
      'not a url',
    ])
      await platform.openExternal(uri);
    expect(open.mock.calls.map(([url]) => url)).toEqual(allowed);
    open.mockRestore();
  });
});
