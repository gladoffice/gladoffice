import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { PdfError } from '@/engine/errors';
import type { OpenedFile } from '@/platform';
import { useUiStore } from '@/app/stores/uiStore';
import { openInNewTab } from '@/app/document/tabs';
import { LARGE_FILE_BYTES, useFileActions } from '@/app/hooks/useFileActions';
import { initI18n } from '@/app/i18n';

vi.mock('@/app/document/tabs', () => ({
  activateTab: vi.fn(),
  closeActiveTab: vi.fn(),
  dirtyTabIds: vi.fn(() => []),
  findTabFor: vi.fn(() => null),
  openInNewTab: vi.fn(),
}));

/** A file that reports `size` bytes without allocating them. */
const fileOfSize = (size: number): OpenedFile => ({ name: 'big.pdf', bytes: { length: size } as Uint8Array });

beforeAll(() => initI18n());

beforeEach(() => {
  useUiStore.setState({ toasts: [], errorDialog: null });
});

afterEach(() => {
  vi.mocked(openInNewTab).mockReset();
});

describe('opening large files', () => {
  it('warns before opening a file of 200 MB or more', async () => {
    vi.mocked(openInNewTab).mockResolvedValue(null);
    const { result } = renderHook(() => useFileActions());
    await result.current.openFile(fileOfSize(LARGE_FILE_BYTES - 1));
    expect(useUiStore.getState().toasts).toHaveLength(0);
    await result.current.openFile(fileOfSize(300 * 2 ** 20));
    const toasts = useUiStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0]!.message).toContain('300 MB');
  });

  it('explains a failed wasm allocation instead of showing the raw error', async () => {
    vi.mocked(openInNewTab).mockRejectedValue(new PdfError('OUT_OF_MEMORY', 'pdfium: malloc(1) failed'));
    const { result } = renderHook(() => useFileActions());
    await result.current.openFile(fileOfSize(10));
    expect(useUiStore.getState().errorDialog?.message).toMatch(/too large to open/);
  });

  it('treats a refused ArrayBuffer the same way', async () => {
    vi.mocked(openInNewTab).mockRejectedValue(new RangeError('Array buffer allocation failed'));
    const { result } = renderHook(() => useFileActions());
    await result.current.openFile(fileOfSize(10));
    expect(useUiStore.getState().errorDialog?.message).toMatch(/too large to open/);
  });
});
