// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import type { EditorContext, OfficeFile } from '@gladoffice/platform';
import { mountEditor, type PdfEditorHandle } from '@/web/index';
import { pdfMutationGate } from '@/app/document/mutation-reservation';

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

  it('exposes a disabled session-bound PDF agent and revokes it before document teardown', async () => {
    const ctx = { ...context(), agentSessionId: 'mounted-pdf-session' };
    handle = await act(() => mountEditor(document.createElement('div'), ctx));
    const agent = handle.agent;
    expect(agent).toBeDefined();
    const request = { sessionId: ctx.agentSessionId, requestId: 'inspect-disabled' };
    const disabled = await agent!.inspect(request);
    expect(disabled.ok).toBe(true);
    if (!disabled.ok) throw new Error('Expected open PDF context');
    expect(disabled.value.stamp.sessionId).toBe(ctx.agentSessionId);
    expect(disabled.value.manifest.tools).toEqual([]);
    expect((await agent!.setAccess({ generation: 1, available: true })).ok).toBe(true);
    const enabled = await agent!.inspect({ ...request, requestId: 'inspect-enabled' });
    expect(enabled.ok).toBe(true);
    if (!enabled.ok) throw new Error('Expected enabled PDF context');
    expect(enabled.value.manifest.tools.some(({ tool }) => tool.name === 'pdf_pages_rotate')).toBe(
      true,
    );
    act(() => handle!.dispose());
    handle = undefined;
    expect(await agent!.inspect({ ...request, requestId: 'inspect-after-dispose' })).toMatchObject({
      ok: false,
      code: 'disposed',
    });
  });
  it('forwards mounted host output authority to the PDF agent', async () => {
    const host: NonNullable<EditorContext['agentHost']> = {
      requestAgent: vi.fn(),
      publishOutput: vi.fn(),
      prepareOutputUndo: vi.fn(),
      undoOutputs: vi.fn(),
    };
    const ctx = { ...context(), agentSessionId: 'mounted-output-session', agentHost: host };
    handle = await act(() => mountEditor(document.createElement('div'), ctx));
    const agent = handle.agent!;
    await agent.setAccess({ generation: 1, available: true });
    const inspected = await agent.inspect({
      sessionId: ctx.agentSessionId,
      requestId: 'output-tools',
    });
    if (!inspected.ok) throw new Error('Expected mounted PDF context');
    expect(inspected.value.manifest.tools.map(({ tool }) => tool.name)).toContain('pdf_pages_nup');
    expect(inspected.value.manifest.tools.map(({ tool }) => tool.name)).toContain(
      'pdf_pages_split_grid',
    );
    expect(host.publishOutput).not.toHaveBeenCalled();
  });
  it('reserves mounted PDF mutations and save until the exact token releases', async () => {
    const container = document.createElement('div');
    handle = await act(() => mountEditor(container, context()));
    const reserved = await handle.reserveAgentOutput!();
    expect(reserved.ok).toBe(true);
    if (!reserved.ok) throw new Error('Expected reservation');
    expect(container.inert).toBe(true);
    await expect(handle.save()).rejects.toThrow('reserved');
    expect((await handle.reserveAgentOutput!()).ok).toBe(false);
    reserved.value.release();
    expect(container.inert).toBe(false);
    expect((await handle.save()).mimeType).toBe('application/pdf');
  });

  it('rejects reservations while a mounted save authority lease is active and releases on dispose', async () => {
    const container = document.createElement('div');
    handle = await act(() => mountEditor(container, context()));
    const busy = pdfMutationGate.enter();
    try {
      expect((await handle.reserveAgentOutput!()).ok).toBe(false);
    } finally {
      busy.release();
    }
    const reserved = await handle.reserveAgentOutput!();
    expect(reserved.ok).toBe(true);
    act(() => handle!.dispose());
    handle = undefined;
    expect(pdfMutationGate.reserved).toBe(false);
    expect(container.inert).toBe(false);
    if (reserved.ok) reserved.value.release();
  });
});
