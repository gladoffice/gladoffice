// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { addDisplayedText } from '../engine/helpers/page-tools';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { pageActions } from '@/app/document/pageActions';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';

const surfaces: ReturnType<typeof createPdfAgentSurface>[] = [];
afterEach(() => {
  surfaces.forEach((surface) => surface.dispose());
  surfaces.length = 0;
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});

async function setup() {
  const fixture = await PdfDocument.open(await makeFixture('two-pages'));
  addDisplayedText(fixture, 0, 'Page one', 40, 100);
  addDisplayedText(fixture, 1, 'Page two', 40, 100);
  const bytes = fixture.save();
  fixture.dispose();
  await useDocumentStore.getState().openBytes({ name: 'source.pdf', bytes });
  const surface = createPdfAgentSurface({ sessionId: 'pdf-session' });
  surfaces.push(surface);
  await surface.setAccess({ generation: 1, available: true });
  const inspected = await surface.inspect({ requestId: 'inspect', sessionId: 'pdf-session' });
  expect(inspected.ok).toBe(true);
  if (!inspected.ok) throw new Error(inspected.message);
  const context = inspected.value;
  const begun = await surface.beginRun({
    requestId: 'begin',
    sessionId: 'pdf-session',
    runId: 'run',
    contextId: context.contextId,
    expected: context.stamp,
    policyRevision: context.manifest.policyRevision,
    accessGeneration: 1,
    attachmentIds: [],
  });
  expect(begun.ok).toBe(true);
  return { surface, context };
}

it('PDF agent reads and mutates real documents through guarded manual commands', async () => {
  const { surface, context } = await setup();
  const result = await surface.execute({
    requestId: 'rotate',
    sessionId: 'pdf-session',
    runId: 'run',
    operationId: 'rotate-once',
    expected: context.stamp,
    call: { id: 'tool', name: 'pdf_pages_rotate', input: { pages: [1], quarterTurns: 1 } },
  });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.value.execution.mutated).toBe(true);
  expect(result.value.receipts).toHaveLength(1);
  expect(result.value.receipts[0]?.undo).toBe('selective');
  expect(useHistoryStore.getState().past).toHaveLength(1);
  const reopened = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    expect(reopened.pageInfo(0).rotation).toBe(1);
    expect(extractPageText(reopened, 0)).toContain('Page one');
  } finally {
    reopened.dispose();
  }
});

it('PDF agent rotation run undo preserves later unrelated manual work', async () => {
  const { surface, context } = await setup();
  const result = await surface.execute({
    requestId: 'rotate',
    sessionId: 'pdf-session',
    runId: 'run',
    operationId: 'rotation',
    expected: context.stamp,
    call: { id: 'tool', name: 'pdf_pages_rotate', input: { pages: [1], quarterTurns: 1 } },
  });
  expect(result.ok).toBe(true);
  await surface.endRun({
    requestId: 'end',
    sessionId: 'pdf-session',
    runId: 'run',
    outcome: 'finished',
  });
  expect(await pageActions.rotate([1], 2)).toBe(true);
  const current = await surface.inspect({ requestId: 'current', sessionId: 'pdf-session' });
  if (!current.ok) throw new Error(current.message);
  const resultUndo = await surface.undo({
    requestId: 'undo',
    sessionId: 'pdf-session',
    target: { runId: 'run' },
    expected: current.value.stamp,
  });
  expect(resultUndo.ok && resultUndo.value.status).toBe('undone');
  expect(useDocumentStore.getState().pages.map((page) => page.rotation)).toEqual([0, 2]);
});

function rotateRequest(
  expected: import('@/app/ai/run-contract').DocumentStamp,
  operationId = 'rotation',
  pages = [1],
  quarterTurns = 1,
) {
  return {
    requestId: operationId,
    sessionId: 'pdf-session',
    runId: 'run',
    operationId,
    expected,
    call: { id: operationId, name: 'pdf_pages_rotate', input: { pages, quarterTurns } },
  };
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it('PDF agent retries one operation ID without duplicate edits or receipts', async () => {
  const { surface, context } = await setup();
  const request = rotateRequest(context.stamp);
  const [first, second] = await Promise.all([
    surface.execute(request),
    surface.execute({ ...request, requestId: 'retry' }),
  ]);
  expect(first).toEqual(second);
  expect(useHistoryStore.getState().past).toHaveLength(1);
  expect(useDocumentStore.getState().pages[0]!.rotation).toBe(1);
  expect(
    await surface.execute({
      ...request,
      call: { ...request.call, input: { pages: [2], quarterTurns: 1 } },
    }),
  ).toMatchObject({ ok: false, code: 'invalid' });
  expect(
    await surface.queryRun({ requestId: 'query', sessionId: 'pdf-session', runId: 'run' }),
  ).toMatchObject({
    ok: true,
    value: { receipts: [expect.objectContaining({ operationId: 'rotation' })] },
  });
});

it('PDF agent does not adopt a manual revision to continue an old run', async () => {
  const { surface, context } = await setup();
  await pageActions.rotate([1], 1);
  const fresh = await surface.inspect({ requestId: 'fresh', sessionId: 'pdf-session' });
  if (!fresh.ok) throw new Error(fresh.message);
  expect(await surface.execute(rotateRequest(context.stamp))).toMatchObject({
    ok: false,
    code: 'stale',
  });
  expect(await surface.execute(rotateRequest(fresh.value.stamp, 'forged-fresh'))).toMatchObject({
    ok: false,
    code: 'stale',
  });
  expect(useDocumentStore.getState().pages.map((page) => page.rotation)).toEqual([0, 1]);
});

it('PDF agent rejects foreign sessions and unsupported persistence/output tools', async () => {
  const { surface, context } = await setup();
  const before = useDocumentStore.getState().file!.bytes;
  expect(
    await surface.execute({ ...rotateRequest(context.stamp), sessionId: 'other-tab' }),
  ).toMatchObject({ ok: false, code: 'invalid' });
  for (const name of [
    'save',
    'saveAs',
    'export',
    'download',
    'pdf_pages_nup',
    'pdf_pages_split_grid',
    'pdf_redact',
  ]) {
    expect(context.manifest.tools.some((tool) => tool.tool.name === name)).toBe(false);
    const input =
      name === 'pdf_pages_nup'
        ? { perSheet: 2, direction: 'horizontal', separator: false }
        : name === 'pdf_pages_split_grid'
          ? { count: 2 }
          : {};
    expect(
      await surface.execute({
        ...rotateRequest(context.stamp, name),
        call: { id: name, name, input },
      }),
    ).toMatchObject({ ok: false, code: 'unsupported' });
  }
  expect(useDocumentStore.getState().file!.bytes).toBe(before);
  expect(useHistoryStore.getState().past).toHaveLength(0);
});

it.each([
  'cancel',
  'revoke',
  'replace-provider',
  'dispose',
  'page-revision',
  'source',
  'permission',
] as const)(
  'PDF agent rejects late document reopen without bytes or history changes (%s)',
  async (reason) => {
    const { surface, context } = await setup();
    const ready = deferred();
    const resume = deferred();
    const original = PdfDocument.open;
    let calls = 0;
    vi.spyOn(PdfDocument, 'open').mockImplementation(async (...args) => {
      const doc = await original(...args);
      if (++calls === 2) {
        ready.resolve();
        await resume.promise;
      }
      return doc;
    });
    const operation = surface.execute(rotateRequest(context.stamp));
    await ready.promise;
    let settlement: Promise<unknown> | undefined;
    if (reason === 'cancel')
      settlement = surface.endRun({
        requestId: 'stop',
        sessionId: 'pdf-session',
        runId: 'run',
        outcome: 'canceled',
      });
    if (reason === 'revoke') settlement = surface.setAccess({ generation: 2, available: false });
    if (reason === 'replace-provider')
      settlement = surface.setAccess({ generation: 2, available: true });
    if (reason === 'dispose') surface.dispose();
    if (reason === 'page-revision') useDocumentStore.getState().markPageChanged(1);
    if (reason === 'source')
      await useDocumentStore
        .getState()
        .openBytes({ name: 'replacement.pdf', bytes: await makeFixture('text') });
    if (reason === 'permission') {
      const doc = useDocumentStore.getState().doc!;
      vi.spyOn(doc.m, 'FPDF_GetDocPermissions').mockReturnValue(0);
      vi.spyOn(doc.m, 'FPDF_GetDocUserPermissions').mockReturnValue(0);
    }
    const expected = useDocumentStore.getState();
    resume.resolve();
    expect(await operation).toMatchObject({ ok: false });
    await settlement;
    expect(useDocumentStore.getState().file).toBe(expected.file);
    expect(useDocumentStore.getState().dirty).toBe(expected.dirty);
    expect(useHistoryStore.getState().past).toHaveLength(0);
  },
);

it('PDF agent cancellation after synchronous installation retains the committed receipt', async () => {
  const { surface, context } = await setup();
  let stopped: Promise<unknown> | undefined;
  const unsubscribe = useHistoryStore.subscribe((state) => {
    if (state.past.length === 1 && !stopped)
      stopped = surface.endRun({
        requestId: 'stop',
        sessionId: 'pdf-session',
        runId: 'run',
        outcome: 'canceled',
      });
  });
  const result = await surface.execute(rotateRequest(context.stamp));
  unsubscribe();
  await stopped;
  expect(result).toMatchObject({
    ok: true,
    value: {
      execution: { mutated: true },
      receipts: [expect.objectContaining({ kind: 'source-edit' })],
    },
  });
  expect(
    await surface.queryRun({ requestId: 'query', sessionId: 'pdf-session', runId: 'run' }),
  ).toMatchObject({
    ok: true,
    value: { status: 'canceled', receipts: [expect.objectContaining({ operationId: 'rotation' })] },
  });
});

it('PDF agent whole-run undo preflights overlapping conflicts without changing any page', async () => {
  const { surface, context } = await setup();
  const first = await surface.execute(rotateRequest(context.stamp));
  if (!first.ok) throw new Error(first.message);
  const second = await surface.execute(rotateRequest(first.value.current, 'second', [2], 1));
  expect(second.ok).toBe(true);
  await surface.endRun({
    requestId: 'end',
    sessionId: 'pdf-session',
    runId: 'run',
    outcome: 'finished',
  });
  await pageActions.rotate([0], 1);
  const fresh = await surface.inspect({ requestId: 'current', sessionId: 'pdf-session' });
  if (!fresh.ok) throw new Error(fresh.message);
  const before = useDocumentStore.getState();
  const history = useHistoryStore.getState().past;
  const result = await surface.undo({
    requestId: 'undo',
    sessionId: 'pdf-session',
    target: { runId: 'run' },
    expected: fresh.value.stamp,
  });
  expect(result).toMatchObject({ ok: true, value: { status: 'conflict', undoneReceiptIds: [] } });
  expect(useDocumentStore.getState().file).toBe(before.file);
  expect(useDocumentStore.getState().dirty).toBe(before.dirty);
  expect(useHistoryStore.getState().past).toBe(history);
  expect(useDocumentStore.getState().pages.map((page) => page.rotation)).toEqual([2, 1]);
});

it('PDF agent two-tool whole-run undo retains later text and reordered page identity', async () => {
  const { surface, context } = await setup();
  const first = await surface.execute(rotateRequest(context.stamp));
  if (!first.ok) throw new Error(first.message);
  expect((await surface.execute(rotateRequest(first.value.current, 'second', [2], -1))).ok).toBe(
    true,
  );
  await surface.endRun({
    requestId: 'end',
    sessionId: 'pdf-session',
    runId: 'run',
    outcome: 'finished',
  });
  const { runDocumentOp } = await import('@/app/document/runDocumentOp');
  await runDocumentOp('manual text', (doc) => {
    addDisplayedText(doc, 1, 'Later manual text', 30, 200);
  });
  await pageActions.reverse();
  const fresh = await surface.inspect({ requestId: 'current', sessionId: 'pdf-session' });
  if (!fresh.ok) throw new Error(fresh.message);
  expect(
    await surface.undo({
      requestId: 'undo',
      sessionId: 'pdf-session',
      target: { runId: 'run' },
      expected: fresh.value.stamp,
    }),
  ).toMatchObject({
    ok: true,
    value: { status: 'undone', undoneReceiptIds: [expect.any(String), expect.any(String)] },
  });
  const reopened = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    expect(reopened.allPageInfos().map((page) => page.rotation)).toEqual([0, 0]);
    expect(extractPageText(reopened, 0)).toContain('Page two');
    expect(extractPageText(reopened, 0)).toContain('Later manual text');
    expect(extractPageText(reopened, 1)).toContain('Page one');
  } finally {
    reopened.dispose();
  }
});

it('PDF agent selection reads preserve exact scope after focus and refuse page-wide edits', async () => {
  const { surface } = await setup();
  await surface.endRun({
    requestId: 'end',
    sessionId: 'pdf-session',
    runId: 'run',
    outcome: 'finished',
  });
  const capture = surface.captureSelection({ text: 'Page one', pages: [1] });
  if (!capture.ok) throw new Error(capture.message);
  const selected = await surface.inspect({
    requestId: 'selected',
    sessionId: 'pdf-session',
    selectionId: capture.value.selectionId,
  });
  if (!selected.ok) throw new Error(selected.message);
  expect(selected.value.document).toBe('Page one');
  expect(selected.value.manifest.tools.map((tool) => tool.tool.name)).toEqual([
    'pdf_read_selection',
    'pdf_replace_selection',
    'pdf_redact_selection',
  ]);
  const textarea = document.createElement('textarea');
  document.body.append(textarea);
  textarea.focus();
  expect(
    await surface.beginRun({
      requestId: 'begin-selection',
      sessionId: 'pdf-session',
      runId: 'selection-run',
      contextId: selected.value.contextId,
      expected: selected.value.stamp,
      policyRevision: selected.value.manifest.policyRevision,
      accessGeneration: 1,
      attachmentIds: [],
    }),
  ).toMatchObject({ ok: true });
  const request = { ...rotateRequest(selected.value.stamp), runId: 'selection-run' };
  expect(
    await surface.execute({
      ...request,
      operationId: 'read',
      call: { id: 'read', name: 'pdf_read_selection', input: {} },
    }),
  ).toMatchObject({ ok: true, value: { execution: { output: 'Page one' } } });
  expect(await surface.execute(request)).toMatchObject({ ok: false, code: 'forbidden' });
  expect(
    await surface.execute({
      ...request,
      operationId: 'read-page',
      call: { id: 'read-page', name: 'pdf_read_pages', input: { pages: [1] } },
    }),
  ).toMatchObject({ ok: false, code: 'forbidden' });
  textarea.remove();
});

it('PDF agent provider removal leaves prior local undo available', async () => {
  const { surface, context } = await setup();
  const result = await surface.execute(rotateRequest(context.stamp));
  if (!result.ok) throw new Error(result.message);
  await surface.setAccess({ generation: 2, available: false });
  expect(await surface.setAccess({ generation: 1, available: true })).toMatchObject({
    ok: false,
    code: 'invalid',
  });
  expect(await surface.setAccess({ generation: 2, available: true })).toMatchObject({
    ok: false,
    code: 'invalid',
  });
  expect(
    await surface.undo({
      requestId: 'undo',
      sessionId: 'pdf-session',
      target: { receiptId: result.value.receipts[0]!.id },
      expected: result.value.current,
    }),
  ).toMatchObject({ ok: true, value: { status: 'undone' } });
  expect(useDocumentStore.getState().pages[0]!.rotation).toBe(0);
});

it('PDF agent keeps a superseded synchronous commit indeterminate rather than reporting no effects', async () => {
  const { surface, context } = await setup();
  const original = useDocumentStore.getState().doc;
  let closed = false;
  const unsubscribe = useDocumentStore.subscribe((state) => {
    if (!closed && state.doc && state.doc !== original) {
      closed = true;
      state.close();
    }
  });
  try {
    expect(await surface.execute(rotateRequest(context.stamp))).toMatchObject({
      ok: false,
      code: 'indeterminate',
    });
    expect(
      await surface.queryRun({ requestId: 'query', sessionId: 'pdf-session', runId: 'run' }),
    ).toMatchObject({ ok: false, code: 'indeterminate' });
    expect(
      await surface.endRun({
        requestId: 'end',
        sessionId: 'pdf-session',
        runId: 'run',
        outcome: 'canceled',
      }),
    ).toMatchObject({ ok: false, code: 'indeterminate' });
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(useDocumentStore.getState().dirty).toBe(false);
  } finally {
    unsubscribe();
  }
});

it('PDF agent releases a captured selection the shell no longer holds', async () => {
  const { surface } = await setup();
  await surface.endRun({
    requestId: 'end',
    sessionId: 'pdf-session',
    runId: 'run',
    outcome: 'finished',
  });
  const capture = surface.captureSelection({ text: 'Page one', pages: [1] });
  if (!capture.ok) throw new Error(capture.message);
  const request = { sessionId: 'pdf-session', selectionId: capture.value.selectionId };
  expect(await surface.inspect({ ...request, requestId: 'held' })).toMatchObject({ ok: true });
  surface.releaseSelection(capture.value.selectionId);
  expect(await surface.inspect({ ...request, requestId: 'released' })).toMatchObject({ ok: false });
  surface.releaseSelection('unknown');
});
