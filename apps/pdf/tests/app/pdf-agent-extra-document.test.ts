// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { AgentContext, CallResult } from '@/app/ai/run-contract';
import { makeFixture } from '../engine/helpers/fixtures';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useViewStore } from '@/app/stores/viewStore';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { decorationActions } from '@/app/document/decoration-actions';
import { readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import * as decorationSnapshot from '@/engine/pdfdoc/decoration-snapshot';
import { encryptDocument } from '@/engine/pdfium/security';
import { setCropBox } from '@/engine/pdfium/pages';
import { readDecorationGroups } from '@/engine/pdfium/decoration-groups';
import { extractPageText } from '@/engine/pdfium/text';
import { PdfDocument } from '@/engine/pdfium/document';
let surface: ReturnType<typeof createPdfAgentSurface>;
afterEach(() => {
  surface?.dispose();
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
async function setup(permissions = { modify: true, copy: true }, decorated = false) {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'text.pdf', bytes: await makeFixture('text') });
  if (decorated)
    await decorationActions.watermark({
      kind: 'text',
      text: 'ORIGINAL MARK',
      pages: [0],
      opacity: 0.5,
      rotation: 25,
      position: 'center',
    });
  surface = createPdfAgentSurface({ sessionId: 'extra', permissions: () => permissions });
  await surface.setAccess({ generation: 1, available: true });
  const inspected = await surface.inspect({ requestId: 'inspect', sessionId: 'extra' });
  if (!inspected.ok) throw new Error(inspected.message);
  const context = inspected.value;
  await surface.beginRun({
    requestId: 'begin',
    sessionId: 'extra',
    runId: 'run',
    contextId: context.contextId,
    expected: context.stamp,
    policyRevision: context.manifest.policyRevision,
    accessGeneration: 1,
    attachmentIds: [],
  });
  return context;
}
function execute(context: AgentContext, name: string, input: Record<string, unknown>) {
  return surface.execute({
    requestId: name,
    sessionId: 'extra',
    runId: 'run',
    operationId: name,
    expected: context.stamp,
    call: { id: name, name, input },
  });
}
async function undo() {
  await surface.endRun({ requestId: 'end', sessionId: 'extra', runId: 'run', outcome: 'finished' });
  const inspected = await surface.inspect({ requestId: 'after', sessionId: 'extra' });
  if (!inspected.ok) throw new Error(inspected.message);
  return surface.undo({
    requestId: 'undo',
    sessionId: 'extra',
    target: { runId: 'run' },
    expected: inspected.value.stamp,
  });
}
it('PDF search and navigation use current helpers without file mutations', async () => {
  const context = await setup();
  const result = await execute(context, 'pdf_text_search', {
    pages: [1],
    query: 'One True',
    matchCase: true,
    wholeWord: false,
  });
  expect(result.ok).toBe(true);
  const output = JSON.parse((result as { ok: true; value: CallResult }).value.execution.output);
  expect(output.items).toEqual([expect.objectContaining({ page: 1, count: 8 })]);
  expect(await execute(context, 'pdf_navigate', { page: 1 })).toMatchObject({
    ok: true,
    value: { receipts: [] },
  });
  expect(useViewStore.getState().scrollTarget?.page).toBe(0);
  expect(useHistoryStore.getState().past).toHaveLength(0);
  expect(useDocumentStore.getState().dirty).toBe(false);
});
it('PDF metadata selective inverse preserves unrelated later metadata in saved bytes', async () => {
  const context = await setup();
  expect(
    await execute(context, 'pdf_metadata_set', { values: { title: 'Agent title' } }),
  ).toMatchObject({
    ok: true,
    value: { receipts: [expect.objectContaining({ undo: 'selective' })] },
  });
  await runDocumentOp('manual metadata', (doc) => writeMetadata(doc, { author: 'Manual author' }));
  expect(await undo()).toMatchObject({ ok: true, value: { status: 'undone' } });
  const reopened = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    expect(readMetadata(reopened)).toMatchObject({ title: '', author: 'Manual author' });
  } finally {
    reopened.dispose();
  }
});
it.each(['pdf_watermark_add', 'pdf_header_footer_add'])(
  'PDF %s uses manual authority and removes only its saved group on undo',
  async (name) => {
    const context = await setup();
    const action = vi.spyOn(
      decorationActions,
      name === 'pdf_watermark_add' ? 'watermark' : 'headerFooter',
    );
    expect(
      await execute(
        context,
        name,
        name === 'pdf_watermark_add'
          ? { pages: [1], text: 'AGENT MARK', opacity: 0.4, rotation: 30 }
          : { pages: [1], header: 'AGENT HEADER', footer: 'Page {page}', margin: 20, size: 12 },
      ),
    ).toMatchObject({ ok: true });
    expect(action).toHaveBeenCalledTimes(1);
    const after = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
    try {
      expect(readDecorationGroups(after)).toHaveLength(1);
      expect(extractPageText(after, 0)).toContain(
        name === 'pdf_watermark_add' ? 'AGENT MARK' : 'AGENT HEADER',
      );
    } finally {
      after.dispose();
    }
    await decorationActions.watermark({
      kind: 'text',
      text: 'MANUAL MARK',
      opacity: 1,
      rotation: 0,
      position: 'center',
      pages: [0],
    });
    expect(await undo()).toMatchObject({ ok: true, value: { status: 'undone' } });
    const reopened = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
    try {
      expect(readDecorationGroups(reopened)).toHaveLength(1);
      expect(extractPageText(reopened, 0)).toContain('MANUAL MARK');
      expect(extractPageText(reopened, 0)).not.toContain('AGENT');
    } finally {
      reopened.dispose();
    }
  },
);
it('PDF metadata overlap conflicts without undoing any source bytes', async () => {
  const context = await setup();
  await execute(context, 'pdf_metadata_set', { values: { title: 'Agent title' } });
  await runDocumentOp('manual metadata', (doc) => writeMetadata(doc, { title: 'Manual title' }));
  const before = useDocumentStore.getState().file;
  expect(await undo()).toMatchObject({ ok: true, value: { status: 'conflict' } });
  expect(useDocumentStore.getState().file).toBe(before);
});
it('PDF additional tool gates cannot be widened by provider arguments', async () => {
  const context = await setup({ modify: false, copy: false });
  expect(context.manifest.tools).toHaveLength(0);
  expect(
    await execute(context, 'pdf_metadata_set', { values: { title: 'Forbidden' } }),
  ).toMatchObject({ ok: false, code: 'forbidden' });
  expect(
    await execute(context, 'pdf_text_search', {
      pages: [1],
      query: 'Hello',
      matchCase: false,
      wholeWord: false,
    }),
  ).toMatchObject({ ok: false, code: 'forbidden' });
  expect(useDocumentStore.getState().dirty).toBe(false);
});

it('PDF decoration forwarding rejects a stale caller and preserves committed receipt failures', async () => {
  await setup();
  const before = useDocumentStore.getState().file;
  const onCommitted = vi.fn();
  expect(
    await decorationActions.watermark(
      { kind: 'text', text: 'NO', pages: [0], opacity: 1, rotation: 0, position: 'center' },
      { canApply: () => false, onCommitted },
    ),
  ).toBe(false);
  expect(useDocumentStore.getState().file).toBe(before);
  expect(onCommitted).not.toHaveBeenCalled();
  const { DocumentOpCommittedError } = await import('@/app/document/runDocumentOp');
  await expect(
    decorationActions.headerFooter(
      {
        header: { center: 'COMMITTED' },
        footer: {},
        pages: [0],
        margin: 20,
        style: { font: 'Helvetica', size: 12, color: { r: 0, g: 0, b: 0, a: 255 } },
      },
      {
        onCommitted: () => {
          throw new Error('Ledger capture failed');
        },
      },
    ),
  ).rejects.toBeInstanceOf(DocumentOpCommittedError);
  expect(extractPageText(useDocumentStore.getState().doc!, 0)).toContain('COMMITTED');
  expect(useHistoryStore.getState().past).toHaveLength(1);
});
it('PDF decoration acknowledgement cannot dirty a source closed by an adoption subscriber', async () => {
  await setup();
  const original = useDocumentStore.getState().doc;
  const onCommitted = vi.fn();
  const unsubscribe = useDocumentStore.subscribe((state) => {
    if (state.doc && state.doc !== original) state.close();
  });
  try {
    const { DocumentOpCommittedError } = await import('@/app/document/runDocumentOp');
    await expect(
      decorationActions.watermark(
        {
          kind: 'text',
          text: 'OLD SOURCE',
          pages: [0],
          opacity: 1,
          rotation: 0,
          position: 'center',
        },
        { onCommitted },
      ),
    ).rejects.toBeInstanceOf(DocumentOpCommittedError);
    expect(useDocumentStore.getState().doc).toBeNull();
    expect(useDocumentStore.getState().dirty).toBe(false);
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(onCommitted).not.toHaveBeenCalled();
  } finally {
    unsubscribe();
  }
});
it('PDF decoration inverse refuses changed marked text without touching later work', async () => {
  const context = await setup();
  await execute(context, 'pdf_watermark_add', {
    pages: [1],
    text: 'AGENT MARK',
    opacity: 1,
    rotation: 0,
  });
  await runDocumentOp('manual decoration edit', (doc) => {
    const page = doc.page(0);
    for (let index = 0; index < doc.m.FPDFPage_CountObjects(page); index++) {
      const object = doc.m.FPDFPage_GetObject(page, index);
      if (doc.m.FPDFPageObj_CountMarks(object))
        doc.m.FPDFPageObj_SetFillColor(object, 255, 0, 0, 255);
    }
    doc.m.FPDFPage_GenerateContent(page);
  });
  const before = useDocumentStore.getState().file;
  expect(await undo()).toMatchObject({ ok: true, value: { status: 'conflict' } });
  expect(useDocumentStore.getState().file).toBe(before);
});

it('PDF removal selectively restores the original marked objects while preserving later manual decoration and metadata', async () => {
  const context = await setup(undefined, true);
  const group = readDecorationGroups(useDocumentStore.getState().doc!)[0]!;
  expect(await execute(context, 'pdf_decoration_remove', { groupId: group.id })).toMatchObject({
    ok: true,
    value: { receipts: [expect.objectContaining({ undo: 'selective' })] },
  });
  await decorationActions.watermark({
    kind: 'text',
    text: 'LATER MARK',
    pages: [0],
    opacity: 0.3,
    rotation: 0,
    position: 'top',
  });
  await runDocumentOp('later metadata', (doc) => writeMetadata(doc, { author: 'Manual author' }));
  expect(await undo()).toMatchObject({ ok: true, value: { status: 'undone' } });
  const reopened = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    expect(extractPageText(reopened, 0)).toContain('ORIGINAL MARK');
    expect(extractPageText(reopened, 0)).toContain('LATER MARK');
    expect(readMetadata(reopened).author).toBe('Manual author');
    expect(readDecorationGroups(reopened)).toHaveLength(2);
  } finally {
    reopened.dispose();
  }
});
it('PDF removal snapshot failure never adopts bytes or adds an agent receipt', async () => {
  const context = await setup(undefined, true);
  const before = useDocumentStore.getState().file;
  const history = useHistoryStore.getState().past;
  const group = readDecorationGroups(useDocumentStore.getState().doc!)[0]!;
  vi.spyOn(decorationSnapshot, 'removeDecorationWithSnapshot').mockRejectedValueOnce(
    new Error('snapshot failed'),
  );
  const result = await execute(context, 'pdf_decoration_remove', { groupId: group.id });
  expect(result.ok).toBe(false);
  expect(
    await surface.queryRun({ requestId: 'query-failed', sessionId: 'extra', runId: 'run' }),
  ).toMatchObject({ ok: true, value: { receipts: [] } });
  expect(useDocumentStore.getState().file).toBe(before);
  expect(useHistoryStore.getState().past).toBe(history);
});
it('PDF removal undo geometry conflict leaves current bytes, history and later work unchanged', async () => {
  const context = await setup(undefined, true);
  const group = readDecorationGroups(useDocumentStore.getState().doc!)[0]!;
  await execute(context, 'pdf_decoration_remove', { groupId: group.id });
  await runDocumentOp('later crop', (doc) =>
    setCropBox(doc, [0], { left: 10, bottom: 10, right: 500, top: 700 }),
  );
  const before = useDocumentStore.getState().file;
  const history = useHistoryStore.getState().past;
  expect(await undo()).toMatchObject({ ok: true, value: { status: 'conflict' } });
  expect(useDocumentStore.getState().file).toBe(before);
  expect(useHistoryStore.getState().past).toBe(history);
});

it('PDF decoration removal cannot adopt its staged output after the captured source changes', async () => {
  const context = await setup(undefined, true);
  const group = readDecorationGroups(useDocumentStore.getState().doc!)[0]!;
  const original = decorationSnapshot.removeDecorationWithSnapshot;
  vi.spyOn(decorationSnapshot, 'removeDecorationWithSnapshot').mockImplementationOnce(
    async (...args) => {
      const snapshot = await original(...args);
      await useDocumentStore
        .getState()
        .openBytes({ name: 'successor.pdf', bytes: await makeFixture('blank') });
      return snapshot;
    },
  );
  expect((await execute(context, 'pdf_decoration_remove', { groupId: group.id })).ok).toBe(false);
  expect(useDocumentStore.getState().file?.name).toBe('successor.pdf');
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(useHistoryStore.getState().past).toHaveLength(0);
  expect(
    await surface.queryRun({ requestId: 'query-stale', sessionId: 'extra', runId: 'run' }),
  ).toMatchObject({ ok: true, value: { receipts: [] } });
});
it('PDF encrypted sources do not advertise unsupported decoration restoration', async () => {
  await setup(undefined, true);
  const stage = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  encryptDocument(stage, { userPassword: 'secret', ownerPassword: 'owner' });
  const bytes = stage.save();
  stage.dispose();
  await useDocumentStore.getState().openBytes({ name: 'encrypted.pdf', bytes }, 'secret');
  const inspected = await surface.inspect({ requestId: 'encrypted-context', sessionId: 'extra' });
  expect(inspected.ok).toBe(true);
  if (inspected.ok)
    expect(
      inspected.value.manifest.tools.some((entry) => entry.tool.name === 'pdf_decoration_remove'),
    ).toBe(false);
  expect(useDocumentStore.getState().file!.bytes).toEqual(bytes);
});

it('PDF whole-run undo reconciles creation and removal of the same decoration without removing later work', async () => {
  const context = await setup();
  expect(
    (
      await execute(context, 'pdf_watermark_add', {
        pages: [1],
        text: 'TEMPORARY AGENT MARK',
        opacity: 0.4,
        rotation: 15,
      })
    ).ok,
  ).toBe(true);
  const group = readDecorationGroups(useDocumentStore.getState().doc!)[0]!;
  const next = await surface.inspect({ requestId: 'after-add', sessionId: 'extra' });
  if (!next.ok) throw new Error(next.message);
  expect((await execute(next.value, 'pdf_decoration_remove', { groupId: group.id })).ok).toBe(true);
  await decorationActions.watermark({
    kind: 'text',
    text: 'MANUAL MARK',
    opacity: 0.3,
    rotation: 0,
    position: 'top',
    pages: [0],
  });
  expect(await undo()).toMatchObject({
    ok: true,
    value: { status: 'undone', undoneReceiptIds: [expect.any(String), expect.any(String)] },
  });
  const reopened = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  expect(extractPageText(reopened, 0)).not.toContain('TEMPORARY AGENT MARK');
  expect(extractPageText(reopened, 0)).toContain('MANUAL MARK');
  expect(readDecorationGroups(reopened)).toHaveLength(1);
  reopened.dispose();
});
