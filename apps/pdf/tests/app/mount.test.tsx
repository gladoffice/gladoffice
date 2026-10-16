// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import type { EditorContext, OfficeFile } from '@gladoffice/platform';
import { mountEditor, type PdfEditorHandle } from '@/web/index';

let handle: PdfEditorHandle | undefined;
const scrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
beforeEach(() => {
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('IntersectionObserver', Observer);
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
});
afterEach(() => {
  act(() => handle?.dispose());
  handle = undefined;
  vi.unstubAllGlobals();
  if (scrollIntoView)
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', scrollIntoView);
  else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
});

function context(file?: OfficeFile): EditorContext {
  return {
    file,
    platform: {} as EditorContext['platform'],
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => true),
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

  it('does not advertise an agent for a legacy mount without a shell session', async () => {
    handle = await act(() => mountEditor(document.createElement('div'), context()));
    expect(handle.agent).toBeUndefined();
  });

  it('exposes a session-bound PDF agent and disposes it before document teardown', async () => {
    const ctx = { ...context(), agentSessionId: 'mounted-pdf-session' };
    handle = await act(() => mountEditor(document.createElement('div'), ctx));
    const agent = handle.agent;
    expect(agent).toBeDefined();
    const inspected = await agent!.inspect({});
    expect(inspected.ok).toBe(true);
    if (!inspected.ok) throw new Error('Expected open PDF context');
    expect(inspected.value.manifest.tools.some((tool) => tool.name === 'pdf_pages_rotate')).toBe(
      true,
    );
    act(() => handle!.dispose());
    handle = undefined;
    expect(await agent!.inspect({})).toMatchObject({ ok: false, code: 'disposed' });
  });
  it('offers derived-PDF tools only when the mount can open a new tab', async () => {
    const without = { ...context(), agentSessionId: 'mounted-no-output' };
    handle = await act(() => mountEditor(document.createElement('div'), without));
    const plain = await handle.agent!.inspect({});
    if (!plain.ok) throw new Error('Expected mounted PDF context');
    expect(plain.value.manifest.tools.map((tool) => tool.name)).not.toContain('pdf_pages_nup');
    act(() => handle!.dispose());
    const openNew = vi.fn();
    const ctx = { ...context(), agentSessionId: 'mounted-output-session', openNew };
    handle = await act(() => mountEditor(document.createElement('div'), ctx));
    const inspected = await handle.agent!.inspect({});
    if (!inspected.ok) throw new Error('Expected mounted PDF context');
    expect(inspected.value.manifest.tools.map((tool) => tool.name)).toContain('pdf_pages_nup');
    expect(inspected.value.manifest.tools.map((tool) => tool.name)).toContain(
      'pdf_pages_split_grid',
    );
    expect(openNew).not.toHaveBeenCalled();
  });
  it('offers attachment tools only when the shell can read run attachments', async () => {
    const without = {
      ...context(),
      agentSessionId: 'mounted-no-attachments',
      agentHost: { requestAgent: vi.fn() },
    };
    handle = await act(() => mountEditor(document.createElement('div'), without));
    const plain = await handle.agent!.inspect({});
    if (!plain.ok) throw new Error('Expected mounted PDF context');
    expect(plain.value.manifest.tools.map((tool) => tool.name)).not.toContain(
      'pdf_pages_insert_file',
    );
    act(() => handle!.dispose());
    const readAttachment = vi.fn();
    const ctx = {
      ...context(),
      agentSessionId: 'mounted-attachments',
      agentHost: { requestAgent: vi.fn(), readAttachment },
    };
    handle = await act(() => mountEditor(document.createElement('div'), ctx));
    const inspected = await handle.agent!.inspect({});
    if (!inspected.ok) throw new Error('Expected mounted PDF context');
    expect(inspected.value.manifest.tools.map((tool) => tool.name)).toContain(
      'pdf_pages_insert_file',
    );
    expect(readAttachment).not.toHaveBeenCalled();
  });
});
