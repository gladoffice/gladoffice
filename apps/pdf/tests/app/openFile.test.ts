// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PdfError } from '@/engine/errors';
import { setPlatform, type OpenedFile, type Platform } from '@/platform';
import { uiStore } from '@/app/stores/uiStore';
import { documentStore } from '@/app/stores/documentStore';
import { LARGE_FILE_BYTES, fileActions } from '@/app/hooks/fileActions';
import { initI18n } from '@/app/i18n.svelte';
import { en } from '@/locales/en';
import { recordToasts } from './toasts';

/** A file that reports `size` bytes without allocating them. */
const fileOfSize = (size: number): OpenedFile => ({
  name: 'big.pdf',
  bytes: { length: size } as Uint8Array,
});

const openBytes = vi.fn<(file: OpenedFile, password?: string) => Promise<boolean>>();
const saveAs = vi.fn<Platform['saveAs']>();

beforeAll(() => initI18n());

let toasts = recordToasts();
beforeEach(() => {
  toasts = recordToasts();
  uiStore.setState({ errorDialog: null });
  documentStore.setState({ doc: null, openBytes });
  setPlatform({ openFiles: vi.fn(), saveAs, openExternal: vi.fn() });
});

afterEach(() => {
  openBytes.mockReset();
  saveAs.mockReset();
});

describe('opening large files', () => {
  it('warns before opening a file of 200 MB or more', async () => {
    openBytes.mockResolvedValue(true);
    const actions = fileActions();
    await actions.openFile(fileOfSize(LARGE_FILE_BYTES - 1));
    expect(toasts).toHaveLength(0);
    await actions.openFile(fileOfSize(300 * 2 ** 20));
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatchObject({ kind: 'info', text: expect.stringContaining('300 MB') });
  });

  it('warns from 100 MB on a phone or tablet', async () => {
    openBytes.mockResolvedValue(true);
    const touch = '(pointer: coarse) and (hover: none)';
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === touch }));
    const actions = fileActions();
    await actions.openFile(fileOfSize(100 * 2 ** 20 - 1));
    expect(toasts).toHaveLength(0);
    await actions.openFile(fileOfSize(100 * 2 ** 20));
    vi.unstubAllGlobals();
    expect(toasts).toMatchObject([{ kind: 'info', text: expect.stringContaining('100 MB') }]);
  });

  it('explains a failed wasm allocation instead of showing the raw error', async () => {
    openBytes.mockRejectedValue(new PdfError('OUT_OF_MEMORY', 'pdfium: malloc(1) failed'));
    const actions = fileActions();
    await actions.openFile(fileOfSize(10));
    expect(uiStore.getState().errorDialog?.message).toMatch(/too large to open/);
  });

  it('PDF open failures show a translated message, never the engine text', async () => {
    openBytes.mockRejectedValue(new PdfError('PAGE_LOAD', 'Cannot load page 1'));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const actions = fileActions();
    await actions.openFile(fileOfSize(10));
    expect(uiStore.getState().errorDialog?.message).toBe(en['dialogs.error.unexpected']);
    quiet.mockRestore();
  });

  it('treats a refused ArrayBuffer the same way', async () => {
    openBytes.mockRejectedValue(new RangeError('Array buffer allocation failed'));
    const actions = fileActions();
    await actions.openFile(fileOfSize(10));
    expect(uiStore.getState().errorDialog?.message).toMatch(/too large to open/);
  });
});

describe('one document per editor', () => {
  it('PDF made from the open document opens in a new tab instead of replacing it', async () => {
    const openNew = vi.fn(() => true);
    setPlatform({ openFiles: vi.fn(), saveAs, openExternal: vi.fn(), openNew });
    documentStore.setState({ doc: {} as never });
    const actions = fileActions();
    const file = { name: 'images.pdf', bytes: new Uint8Array([1]) };
    actions.openGeneratedFile(file);
    expect(openNew).toHaveBeenCalledWith(file);
    expect(openBytes).not.toHaveBeenCalled();
    expect(saveAs).not.toHaveBeenCalled();
  });

  it('asks the shell to save and to open files', () => {
    const events: string[] = [];
    const record = (event: Event) =>
      events.push(`${event.type}:${JSON.stringify((event as CustomEvent).detail ?? null)}`);
    window.addEventListener('gladoffice-save-request', record);
    window.addEventListener('gladoffice-open-request', record);
    const actions = fileActions();
    actions.save();
    actions.saveAs();
    actions.open();
    window.removeEventListener('gladoffice-save-request', record);
    window.removeEventListener('gladoffice-open-request', record);
    expect(events).toEqual([
      'gladoffice-save-request:{"saveAs":false}',
      'gladoffice-save-request:{"saveAs":true}',
      'gladoffice-open-request:null',
    ]);
  });
});
