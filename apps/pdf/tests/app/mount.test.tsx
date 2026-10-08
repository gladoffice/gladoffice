// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import type { EditorContext, OfficeFile } from '@gladoffice/platform';
import { mountEditor, type PdfEditorHandle } from '@/web/index';

let handle: PdfEditorHandle | undefined;
afterEach(() => {
  act(() => handle?.dispose());
  handle = undefined;
});

function context(file?: OfficeFile): EditorContext {
  return {
    file,
    platform: {} as EditorContext['platform'],
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
  };
}

describe('the GladOffice island', () => {
  it('keeps the original bytes while the document is not open yet', async () => {
    // Not a PDF: opening fails, as it does while a password is still asked for.
    const file: OfficeFile = {
      id: 'file-1',
      name: 'locked.pdf',
      bytes: new Uint8Array([1, 2, 3]),
      mimeType: 'application/pdf',
      lastModified: 0,
    };
    const ctx = context(file);
    handle = await act(() => mountEditor(document.createElement('div'), ctx));
    expect(ctx.onTitle).toHaveBeenCalledWith('locked.pdf');
    const saved = await handle.save();
    expect(saved).toMatchObject({ id: 'file-1', name: 'locked.pdf', mimeType: 'application/pdf' });
    expect([...saved.bytes]).toEqual([1, 2, 3]);
    expect(ctx.onDirty).not.toHaveBeenCalled();
  });

  it('switches theme on the document element', async () => {
    handle = await act(() => mountEditor(document.createElement('div'), context()));
    handle.setTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    handle.setTheme('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});
