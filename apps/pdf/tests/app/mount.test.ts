// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { encryptDocument } from '@/engine/pdfium/security';
import { pageActions } from '@/app/document/pageActions';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { viewStore } from '@/app/stores/viewStore';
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
  flushSync(() => handle?.dispose());
  handle = undefined;
  uiStore.setState({ busy: null, errorDialog: null });
  document.body.replaceChildren();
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
    handle = await mountEditor(document.createElement('div'), ctx);
    expect(ctx.onTitle).toHaveBeenCalledWith('locked.pdf');
    const saved = await handle.save();
    expect(saved).toMatchObject({ id: 'file-1', name: 'locked.pdf', mimeType: 'application/pdf' });
    expect([...saved.bytes]).toEqual([1, 2, 3]);
    expect(ctx.onDirty).not.toHaveBeenCalled();
  });

  it('a conversion hears at once why a PDF cannot be opened: a password, or damage', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    encryptDocument(doc, { userPassword: 'open', ownerPassword: 'owner', permissions: -1 });
    const locked = doc.save();
    doc.dispose();
    const heard = async (bytes: Uint8Array) => {
      const file = { id: 'a', name: 'a.pdf', bytes, mimeType: 'application/pdf', lastModified: 0 };
      const ctx = { ...context(file), conversion: true, onOpenFailed: vi.fn() };
      const editor = await mountEditor(document.createElement('div'), ctx);
      flushSync(() => editor.dispose());
      uiStore.setState({ passwordPrompt: null, errorDialog: null });
      return ctx.onOpenFailed.mock.calls;
    };
    expect(await heard(locked)).toEqual([[expect.stringContaining('protected with a password')]]);
    expect(await heard(new Uint8Array([1, 2, 3]))).toEqual([[expect.stringContaining('a.pdf')]]);
    expect(await heard(await makeFixture('text'))).toEqual([]);
  });

  it('a new PDF mounts its document workspace without an intermediate welcome screen', async () => {
    const target = document.body.appendChild(document.createElement('div'));
    let welcomeSeen = false;
    const observer = new MutationObserver(() => {
      welcomeSeen ||= target.querySelector('[data-testid="welcome"]') !== null;
    });
    observer.observe(target, { childList: true, subtree: true });
    try {
      handle = await mountEditor(target, context());
      flushSync();
      expect(within(target).getByTestId('page-stage')).toBeInTheDocument();
      expect(welcomeSeen).toBe(false);
    } finally {
      observer.disconnect();
    }
  });

  it('the tab is busy while the PDF is converted, not while a font loads', async () => {
    const ctx = { ...context(), onBusy: vi.fn() };
    handle = await mountEditor(document.body.appendChild(document.createElement('div')), ctx);
    ctx.onBusy.mockClear();
    uiStore.getState().setBusy('convert');
    expect(ctx.onBusy).toHaveBeenLastCalledWith('Working…');
    uiStore.getState().setBusy(null);
    expect(ctx.onBusy).toHaveBeenLastCalledWith(null);
    uiStore.getState().setBusy('textFonts');
    expect(ctx.onBusy).toHaveBeenLastCalledWith(null);
  });

  it('PDF quick access follows the history and the unsaved state', async () => {
    // docs/spec/shell.md, Quick access
    const target = document.body.appendChild(document.createElement('div'));
    handle = await mountEditor(target, context());
    flushSync();
    const ui = within(target);
    const button = (name: string) => ui.getByRole('button', { name }) as HTMLButtonElement;
    const row = target.querySelector('.gladoffice-file-row')!;
    expect(row.querySelector('.gladoffice-quick-access')).not.toBeNull();
    expect([button('Save'), button('Undo'), button('Redo')].map((b) => b.disabled)).toEqual([
      true,
      true,
      true,
    ]);
    await pageActions.rotate([0], 1);
    flushSync();
    expect(button('Save').disabled).toBe(false);
    expect(button('Undo').disabled).toBe(false);
    fireEvent.click(button('Undo'));
    await waitFor(() => expect(historyStore.getState().future).toHaveLength(1));
    flushSync();
    expect(button('Redo').disabled).toBe(false);
    expect(button('Undo').disabled).toBe(true);
  });

  it('a PDF made from dropped files is unsaved from the start', async () => {
    const bytes = await makeFixture('two-pages');
    const source: OfficeFile = {
      id: 'a',
      name: 'a.pdf',
      bytes,
      mimeType: 'application/pdf',
      lastModified: 0,
    };
    const target = document.body.appendChild(document.createElement('div'));
    const ctx = { ...context(), sources: [source, { ...source, id: 'b', name: 'b.pdf' }] };
    handle = await mountEditor(target, ctx);
    flushSync();
    expect(ctx.onDirty).toHaveBeenCalledWith(true);
    expect(
      (within(target).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('switches theme on the document element', async () => {
    handle = await mountEditor(document.createElement('div'), context());
    handle.setTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    handle.setTheme('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('does not advertise an agent for a legacy mount without a shell session', async () => {
    handle = await mountEditor(document.createElement('div'), context());
    expect(handle.agent).toBeUndefined();
  });

  it('exposes a session-bound PDF agent and disposes it before document teardown', async () => {
    const ctx = { ...context(), agentSessionId: 'mounted-pdf-session' };
    handle = await mountEditor(document.createElement('div'), ctx);
    const agent = handle.agent;
    expect(agent).toBeDefined();
    const inspected = await agent!.inspect({});
    expect(inspected.ok).toBe(true);
    if (!inspected.ok) throw new Error('Expected open PDF context');
    expect(inspected.value.manifest.tools.some((tool) => tool.name === 'pdf_pages_rotate')).toBe(
      true,
    );
    flushSync(() => handle!.dispose());
    handle = undefined;
    expect(await agent!.inspect({})).toMatchObject({ ok: false, code: 'disposed' });
  });
  it('offers derived-PDF tools only when the mount can open a new tab', async () => {
    const without = { ...context(), agentSessionId: 'mounted-no-output' };
    handle = await mountEditor(document.createElement('div'), without);
    const plain = await handle.agent!.inspect({});
    if (!plain.ok) throw new Error('Expected mounted PDF context');
    expect(plain.value.manifest.tools.map((tool) => tool.name)).not.toContain('pdf_pages_nup');
    flushSync(() => handle!.dispose());
    const openNew = vi.fn();
    const ctx = { ...context(), agentSessionId: 'mounted-output-session', openNew };
    handle = await mountEditor(document.createElement('div'), ctx);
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
    handle = await mountEditor(document.createElement('div'), without);
    const plain = await handle.agent!.inspect({});
    if (!plain.ok) throw new Error('Expected mounted PDF context');
    expect(plain.value.manifest.tools.map((tool) => tool.name)).not.toContain(
      'pdf_pages_insert_file',
    );
    flushSync(() => handle!.dispose());
    const readAttachment = vi.fn();
    const ctx = {
      ...context(),
      agentSessionId: 'mounted-attachments',
      agentHost: { requestAgent: vi.fn(), readAttachment },
    };
    handle = await mountEditor(document.createElement('div'), ctx);
    const inspected = await handle.agent!.inspect({});
    if (!inspected.ok) throw new Error('Expected mounted PDF context');
    expect(inspected.value.manifest.tools.map((tool) => tool.name)).toContain(
      'pdf_pages_insert_file',
    );
    expect(readAttachment).not.toHaveBeenCalled();
  });
});

it('PDF root blocks keys and beforeinput while text fonts load and resumes afterward', async () => {
  const target = document.body.appendChild(document.createElement('div'));
  handle = await mountEditor(target, context());
  flushSync();
  const view = within(target);
  const input = view.getByTestId('page-input');
  uiStore.getState().setBusy('textFonts');
  flushSync();
  expect(fireEvent.keyDown(input, { key: 'f', ctrlKey: true })).toBe(false);
  const blocked = new InputEvent('beforeinput', { bubbles: true, cancelable: true, data: '2' });
  fireEvent(input, blocked);
  expect(blocked.defaultPrevented).toBe(true);
  expect(view.queryByTestId('find-bar')).toBeNull();
  uiStore.getState().setBusy(null);
  flushSync();
  const allowed = new InputEvent('beforeinput', { bubbles: true, cancelable: true, data: '2' });
  fireEvent(input, allowed);
  expect(allowed.defaultPrevented).toBe(false);
  fireEvent.keyDown(input, { key: 'f', ctrlKey: true });
  flushSync();
  expect(view.getByTestId('find-input')).toHaveFocus();
});

it('PDF root installs editing shortcuts only while editing and removes them on disposal', async () => {
  const target = document.body.appendChild(document.createElement('div'));
  handle = await mountEditor(target, context());
  flushSync();
  const view = within(target);
  const saved = vi.fn();
  window.addEventListener('gladoffice-save-request', saved);
  try {
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(saved).not.toHaveBeenCalled();
    viewStore.getState().setTool('addText');
    flushSync();
    const stage = view.getByTestId('page-stage');
    stage.focus();
    fireEvent.keyDown(stage, { key: 'Escape' });
    flushSync();
    expect(viewStore.getState().tool).toBe('edit');
    expect(view.getByTestId('properties-panel')).toBeVisible();
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(saved).toHaveBeenCalledOnce();
    viewStore.getState().setTool('hand');
    flushSync();
    expect(view.queryByTestId('properties-panel')).toBeNull();
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(saved).toHaveBeenCalledOnce();
    viewStore.getState().setTool('edit');
    flushSync();
    handle.dispose();
    flushSync();
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(saved).toHaveBeenCalledOnce();
  } finally {
    window.removeEventListener('gladoffice-save-request', saved);
  }
});
