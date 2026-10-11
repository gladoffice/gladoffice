// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { pageActions } from '@/app/document/pageActions';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { insertBlankPage, rotatePages } from '@/engine/pdfium/pages';
import { allFields, createField, FIELD } from '@/engine/pdfium/forms';
import { addLink } from '@/engine/pdfium/links';
import { encryptFixture } from '../engine/helpers/fixtures';
import { numberedPages } from '../engine/helpers/page-tools';
import * as sequence from '@/engine/pdfdoc/page-tools-sequence-inverse';
import * as redaction from '@/engine/pdfdoc/page-tools-redaction-inverse';
import type { DocumentStamp } from '@/app/ai/run-contract';

let surface: ReturnType<typeof createPdfAgentSurface>;
const sessionId = 'sequence';
const pageNumbers = (doc: PdfDocument) =>
  Array.from({ length: doc.pageCount }, (_, i) => doc.m.EPDFPage_GetObjectNumber(doc.page(i)));
afterEach(() => {
  surface?.dispose();
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
async function setup(permissions = { modify: true, copy: true }) {
  const doc = await PdfDocument.open(await numberedPages(3));
  createField(doc, 1, {
    type: FIELD.TEXTFIELD,
    name: 'Original',
    value: 'Ada',
    rect: { left: 10, bottom: 20, right: 100, top: 40 },
  });
  const bytes = doc.save();
  doc.dispose();
  await useDocumentStore.getState().openBytes({ name: 'sequence.pdf', bytes });
  surface = createPdfAgentSurface({ sessionId, permissions: () => permissions });
  await surface.setAccess({ generation: 1, available: true });
  const context = await inspect();
  expect(
    await surface.beginRun({
      requestId: 'begin',
      sessionId,
      runId: 'run',
      contextId: context.contextId,
      expected: context.stamp,
      policyRevision: context.manifest.policyRevision,
      accessGeneration: 1,
      attachmentIds: [],
    }),
  ).toMatchObject({ ok: true });
  return context;
}
async function inspect() {
  const result = await surface.inspect({ requestId: crypto.randomUUID(), sessionId });
  if (!result.ok) throw new Error(result.message);
  return result.value;
}
function execute(
  expected: DocumentStamp,
  name: string,
  input: Record<string, unknown>,
  operationId = 'operation',
) {
  return surface.execute({
    requestId: operationId,
    sessionId,
    runId: 'run',
    operationId,
    expected,
    call: { id: operationId, name, input },
  });
}
async function undo() {
  await surface.endRun({ requestId: 'end', sessionId, runId: 'run', outcome: 'finished' });
  return surface.undo({
    requestId: 'undo',
    sessionId,
    target: { runId: 'run' },
    expected: (await inspect()).stamp,
  });
}
const input = { beforePage: 2, count: 3, paper: { width: 222, height: 333 } };
it('page deletion selectively restores saved original identity and widget while preserving later manual page and field edits', async () => {
  const context = await setup();
  const original = pageNumbers(useDocumentStore.getState().doc!);
  expect(await execute(context.stamp, 'pdf_pages_delete', { pages: [2] })).toMatchObject({
    ok: true,
    value: { receipts: [expect.objectContaining({ undo: 'selective' })] },
  });
  await runDocumentOp('later manual changes', (doc) => {
    insertBlankPage(doc, 1, { width: 444, height: 555 });
    rotatePages(doc, [2], 1);
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      name: 'Later',
      value: 'Grace',
      rect: { left: 10, bottom: 50, right: 100, top: 70 },
    });
  });
  const manual = pageNumbers(useDocumentStore.getState().doc!)[1];
  expect(await undo()).toMatchObject({ ok: true, value: { status: 'undone' } });
  const saved = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    expect(pageNumbers(saved)).toEqual([original[0], manual, original[1], original[2]]);
    expect(extractPageText(saved, 2)).toContain('P02');
    expect(saved.pageInfo(3).rotation).toBe(1);
    expect(
      allFields(saved)
        .map(({ field }) => [field.name, field.value])
        .sort(),
    ).toEqual([
      ['Later', 'Grace'],
      ['Original', 'Ada'],
    ]);
  } finally {
    saved.dispose();
  }
});
it.each(['insert', 'duplicate'])(
  'page %s undo preserves later manual page identities and original rotations',
  async (kind) => {
    const context = await setup();
    const original = pageNumbers(useDocumentStore.getState().doc!);
    const result = await execute(
      context.stamp,
      kind === 'insert' ? 'pdf_pages_insert_blank' : 'pdf_pages_duplicate',
      kind === 'insert' ? input : { pages: [1, 3] },
    );
    expect(result).toMatchObject({
      ok: true,
      value: { receipts: [expect.objectContaining({ undo: 'selective' })] },
    });
    expect(useDocumentStore.getState().pages).toHaveLength(kind === 'insert' ? 6 : 5);
    await runDocumentOp('later manual page', (doc) => {
      insertBlankPage(doc, 0, { width: 444, height: 555 });
      rotatePages(doc, [1], 1);
    });
    const manual = pageNumbers(useDocumentStore.getState().doc!)[0];
    expect(await undo()).toMatchObject({ ok: true, value: { status: 'undone' } });
    const saved = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
    try {
      expect(pageNumbers(saved)).toEqual([manual, ...original]);
      expect(saved.pageInfo(0)).toMatchObject({ width: 444, height: 555 });
      expect(saved.pageInfo(1).rotation).toBe(1);
      expect(extractPageText(saved, 3)).toContain('P03');
    } finally {
      saved.dispose();
    }
  },
);
it.each(['rotation', 'incoming link'])(
  'created-page %s conflict changes neither live file nor history',
  async (kind) => {
    const context = await setup();
    expect(await execute(context.stamp, 'pdf_pages_insert_blank', input)).toMatchObject({
      ok: true,
    });
    if (kind === 'rotation') await pageActions.rotate([1], 1);
    else
      await runDocumentOp('manual link', (doc) => {
        addLink(doc, 0, { left: 10, bottom: 10, right: 80, top: 30 }, { pageIndex: 1 });
      });
    const file = useDocumentStore.getState().file,
      history = useHistoryStore.getState().past;
    expect(await undo()).toMatchObject({ ok: true, value: { status: 'conflict' } });
    expect(useDocumentStore.getState().file).toBe(file);
    expect(useHistoryStore.getState().past).toBe(history);
  },
);
it('whole-run page-sequence inverse preserves unrelated later manual rotation', async () => {
  const context = await setup();
  const original = pageNumbers(useDocumentStore.getState().doc!);
  expect(await execute(context.stamp, 'pdf_pages_insert_blank', input, 'insert')).toMatchObject({
    ok: true,
  });
  expect(
    await execute((await inspect()).stamp, 'pdf_pages_duplicate', { pages: [1] }, 'duplicate'),
  ).toMatchObject({ ok: true });
  await pageActions.rotate([0], 2);
  expect(await undo()).toMatchObject({ ok: true, value: { status: 'undone' } });
  const saved = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    expect(pageNumbers(saved)).toEqual(original);
    expect(saved.pageInfo(0).rotation).toBe(2);
  } finally {
    saved.dispose();
  }
});
it.each(['permission', 'source', 'failure', 'access'] as const)(
  'sequence staging %s invalidation cannot adopt bytes or publish a receipt',
  async (kind) => {
    const permissions = { modify: true, copy: true };
    const context = await setup(permissions),
      file = useDocumentStore.getState().file;
    const prepare = sequence.preparePageSequenceInverse;
    let revoked: Promise<unknown> | undefined;
    vi.spyOn(sequence, 'preparePageSequenceInverse').mockImplementationOnce(async (...args) => {
      const result = await prepare(...args);
      if (kind === 'permission') permissions.modify = false;
      if (kind === 'source')
        await useDocumentStore
          .getState()
          .openBytes({ name: 'successor.pdf', bytes: await numberedPages(1) });
      if (kind === 'failure') throw new Error('Snapshot failure');
      if (kind === 'access') revoked = surface.setAccess({ generation: 2, available: false });
      return result;
    });
    expect((await execute(context.stamp, 'pdf_pages_insert_blank', input)).ok).toBe(false);
    await revoked;
    if (kind === 'source') expect(useDocumentStore.getState().file?.name).toBe('successor.pdf');
    else expect(useDocumentStore.getState().file).toBe(file);
    expect(useDocumentStore.getState().dirty).toBe(false);
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(await surface.queryRun({ requestId: 'query', sessionId, runId: 'run' })).toMatchObject({
      ok: true,
      value: { receipts: [] },
    });
  },
);

it('whole-run sequence, decoration, geometry and redaction inverses preserve later manual work in saved bytes', async () => {
  await setup();
  const original = pageNumbers(useDocumentStore.getState().doc!);
  const actions: [string, Record<string, unknown>][] = [
    ['pdf_pages_duplicate', { pages: [1] }],
    [
      'pdf_header_footer_add',
      { pages: [1], header: 'AGENT MARK', footer: '', margin: 20, size: 12 },
    ],
    ['pdf_pages_resize', { paper: { width: 300, height: 600 } }],
    ['pdf_redact_text', { page: 1, find: 'P01' }],
    ['pdf_pages_delete', { pages: [3] }],
  ];
  for (const [index, [name, args]] of actions.entries()) {
    const result = await execute((await inspect()).stamp, name, args, `cross-${index}`);
    expect(result, `${name}: ${JSON.stringify(result)}`).toMatchObject({
      ok: true,
      value: { receipts: [expect.objectContaining({ undo: 'selective' })] },
    });
  }
  await runDocumentOp('later manual work', (doc) => {
    const last = doc.pageCount - 1;
    rotatePages(doc, [last], 1);
    createField(doc, last, {
      type: FIELD.TEXTFIELD,
      name: 'Later',
      value: 'Manual',
      rect: { left: 10, bottom: 40, right: 110, top: 60 },
    });
    insertBlankPage(doc, doc.pageCount, { width: 444, height: 555 });
  });
  const manual = pageNumbers(useDocumentStore.getState().doc!).at(-1);
  const undone = await undo();
  expect(undone).toMatchObject({ ok: true, value: { status: 'undone' } });
  if (undone.ok) expect(undone.value.undoneReceiptIds).toHaveLength(actions.length);
  const saved = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    expect(pageNumbers(saved)).toEqual([...original, manual]);
    expect(extractPageText(saved, 0)).toContain('P01');
    expect(extractPageText(saved, 0)).not.toContain('AGENT MARK');
    expect(saved.pageInfo(0)).toMatchObject({ width: 200, height: 400 });
    expect(saved.pageInfo(2).rotation).toBe(1);
    expect(saved.pageInfo(3)).toMatchObject({ width: 444, height: 555 });
    expect(
      allFields(saved)
        .map(({ field }) => [field.name, field.value])
        .sort(),
    ).toEqual([
      ['Later', 'Manual'],
      ['Original', 'Ada'],
    ]);
  } finally {
    saved.dispose();
  }
});

it('redaction refuses centered decoration overlap after resize without widening selected scope', async () => {
  await setup();
  expect(
    await execute(
      (await inspect()).stamp,
      'pdf_watermark_add',
      { pages: [1], text: 'AGENT MARK', opacity: 0.4, rotation: 30 },
      'mark',
    ),
  ).toMatchObject({ ok: true });
  expect(
    await execute(
      (await inspect()).stamp,
      'pdf_pages_resize',
      { paper: { width: 300, height: 600 } },
      'resize',
    ),
  ).toMatchObject({ ok: true });
  const file = useDocumentStore.getState().file!,
    history = useHistoryStore.getState().past;
  const prepare = redaction.prepareRedactionInverse;
  let target: redaction.RedactionTarget | undefined;
  vi.spyOn(redaction, 'prepareRedactionInverse').mockImplementation(async (...args) => {
    target = args[1];
    return prepare(...args);
  });
  expect(
    await execute((await inspect()).stamp, 'pdf_redact_text', { page: 1, find: 'P01' }, 'redact'),
  ).toMatchObject({ ok: false, code: 'unsupported' });
  expect(useDocumentStore.getState().file).toBe(file);
  expect(useHistoryStore.getState().past).toBe(history);
  expect(extractPageText(useDocumentStore.getState().doc!, 0)).toContain('AGENT MARK');
  // Diagnose the native geometric overlap in disposable staging only. Removing
  // the exact-text validation here must demonstrate why live adoption was denied.
  expect(target).toBeDefined();
  const unscoped = await prepare(file.bytes, { ...target!, text: undefined });
  const staged = await PdfDocument.open(unscoped.bytes);
  try {
    expect(extractPageText(staged, 0)).not.toContain('AGENT MARK');
  } finally {
    staged.dispose();
  }
});

it('protected page sequences are unavailable even with an explicit caller modify grant', async () => {
  const bytes = await encryptFixture(await numberedPages(3), 'reader', 'owner');
  await useDocumentStore.getState().openBytes({ name: 'protected.pdf', bytes }, 'owner');
  surface = createPdfAgentSurface({ sessionId, permissions: () => ({ modify: true, copy: true }) });
  await surface.setAccess({ generation: 1, available: true });
  const tools = (await inspect()).manifest.tools.map(({ tool }) => tool.name);
  for (const name of ['pdf_pages_delete', 'pdf_pages_insert_blank', 'pdf_pages_duplicate'])
    expect(tools).not.toContain(name);
});

it('single page-sequence receipt undo preserves another applied receipt and later manual rotation', async () => {
  const context = await setup();
  const first = await execute(context.stamp, 'pdf_pages_insert_blank', input, 'insert');
  expect(first.ok).toBe(true);
  if (!first.ok) return;
  expect(
    await execute((await inspect()).stamp, 'pdf_pages_duplicate', { pages: [6] }, 'duplicate'),
  ).toMatchObject({ ok: true });
  const duplicate = pageNumbers(useDocumentStore.getState().doc!).at(-1);
  await surface.endRun({ requestId: 'end', sessionId, runId: 'run', outcome: 'finished' });
  await pageActions.rotate([0], 1);
  expect(
    await surface.undo({
      requestId: 'single',
      sessionId,
      target: { receiptId: first.value.receipts[0]!.id },
      expected: (await inspect()).stamp,
    }),
  ).toMatchObject({ ok: true, value: { status: 'undone' } });
  const saved = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    expect(saved.pageCount).toBe(4);
    expect(pageNumbers(saved).at(-1)).toBe(duplicate);
    expect(extractPageText(saved, 3)).toContain('P03');
    expect(saved.pageInfo(0).rotation).toBe(1);
  } finally {
    saved.dispose();
  }
});

it('signed page-sequence capabilities remain unavailable with signature integrity preserved', async () => {
  const { createSelfSignedId, signDocument, verifySignatures } = await import('@/engine/sign');
  const { id } = await createSelfSignedId({
    name: 'Agent inverse test',
    password: 'test',
    days: 1,
  });
  const bytes = await signDocument(await numberedPages(3), { id, pageIndex: 0 });
  await useDocumentStore.getState().openBytes({ name: 'signed.pdf', bytes });
  surface = createPdfAgentSurface({ sessionId, permissions: () => ({ modify: true, copy: true }) });
  await surface.setAccess({ generation: 1, available: true });
  const tools = (await inspect()).manifest.tools.map(({ tool }) => tool.name);
  for (const name of ['pdf_pages_delete', 'pdf_pages_insert_blank', 'pdf_pages_duplicate'])
    expect(tools).not.toContain(name);
  expect(useDocumentStore.getState().file!.bytes).toEqual(bytes);
  expect(verifySignatures(useDocumentStore.getState().doc!, bytes)[0]?.intact).toBe(true);
});
