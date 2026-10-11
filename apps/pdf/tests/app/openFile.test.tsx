import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { PdfError } from '@/engine/errors';
import { setPlatform, type OpenedFile, type Platform } from '@/platform';
import { useUiStore } from '@/app/stores/uiStore';
import { useDocumentStore } from '@/app/stores/documentStore';
import { LARGE_FILE_BYTES, useFileActions } from '@/app/hooks/useFileActions';
import { initI18n } from '@/app/i18n';
import en from '@/locales/en.json';

/** A file that reports `size` bytes without allocating them. */
const fileOfSize = (size: number): OpenedFile => ({
  name: 'big.pdf',
  bytes: { length: size } as Uint8Array,
});

const openBytes = vi.fn<(file: OpenedFile, password?: string) => Promise<void>>();
const saveAs = vi.fn<Platform['saveAs']>();

beforeAll(() => initI18n());

beforeEach(() => {
  useUiStore.setState({ toasts: [], errorDialog: null });
  useDocumentStore.setState({ doc: null, openBytes });
  setPlatform({ openFiles: vi.fn(), saveAs, openExternal: vi.fn() });
});

afterEach(() => {
  openBytes.mockReset();
  saveAs.mockReset();
});

describe('opening large files', () => {
  it('warns before opening a file of 200 MB or more', async () => {
    openBytes.mockResolvedValue();
    const { result } = renderHook(() => useFileActions());
    await result.current.openFile(fileOfSize(LARGE_FILE_BYTES - 1));
    expect(useUiStore.getState().toasts).toHaveLength(0);
    await result.current.openFile(fileOfSize(300 * 2 ** 20));
    const toasts = useUiStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0]!.message).toContain('300 MB');
  });

  it('explains a failed wasm allocation instead of showing the raw error', async () => {
    openBytes.mockRejectedValue(new PdfError('OUT_OF_MEMORY', 'pdfium: malloc(1) failed'));
    const { result } = renderHook(() => useFileActions());
    await result.current.openFile(fileOfSize(10));
    expect(useUiStore.getState().errorDialog?.message).toMatch(/too large to open/);
  });

  it('PDF open failures show a translated message, never the engine text', async () => {
    openBytes.mockRejectedValue(new PdfError('PAGE_LOAD', 'Cannot load page 1'));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useFileActions());
    await result.current.openFile(fileOfSize(10));
    expect(useUiStore.getState().errorDialog?.message).toBe(en.dialogs.error.unexpected);
    quiet.mockRestore();
  });

  it('treats a refused ArrayBuffer the same way', async () => {
    openBytes.mockRejectedValue(new RangeError('Array buffer allocation failed'));
    const { result } = renderHook(() => useFileActions());
    await result.current.openFile(fileOfSize(10));
    expect(useUiStore.getState().errorDialog?.message).toMatch(/too large to open/);
  });
});

describe('one document per editor', () => {
  it('saves a PDF made from the open document as a new file instead of replacing it', async () => {
    useDocumentStore.setState({ doc: {} as never });
    saveAs.mockResolvedValue({ ok: true, name: 'combined.pdf' });
    const { result } = renderHook(() => useFileActions());
    await result.current.openFile({ name: 'combined.pdf', bytes: new Uint8Array([1]) });
    expect(openBytes).not.toHaveBeenCalled();
    expect(saveAs).toHaveBeenCalledWith('combined.pdf', new Uint8Array([1]), expect.anything());
    expect(useUiStore.getState().toasts[0]!.message).toContain('combined.pdf');
  });

  it('asks the shell to save and to open files', () => {
    const events: string[] = [];
    const record = (event: Event) =>
      events.push(`${event.type}:${JSON.stringify((event as CustomEvent).detail ?? null)}`);
    window.addEventListener('gladoffice-save-request', record);
    window.addEventListener('gladoffice-open-request', record);
    const { result } = renderHook(() => useFileActions());
    result.current.save();
    result.current.saveAs();
    result.current.open();
    window.removeEventListener('gladoffice-save-request', record);
    window.removeEventListener('gladoffice-open-request', record);
    expect(events).toEqual([
      'gladoffice-save-request:{"saveAs":false}',
      'gladoffice-save-request:{"saveAs":true}',
      'gladoffice-open-request:null',
    ]);
  });
});
