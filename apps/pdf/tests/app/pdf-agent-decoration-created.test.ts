// SPDX-License-Identifier: Apache-2.0
// Includes the independent native blend-mode counterexample from inverse review.
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { runBytesOp, runDocumentOp } from '@/app/document/runDocumentOp';
import { decorationObjectIdentity, readDecorationGroups } from '@/engine/pdfium/decoration-groups';
import { PdfDocument } from '@/engine/pdfium/document';
import { withAlloc, writeF32 } from '@/engine/pdfium/memory';
import { addDisplayedText } from '../engine/helpers/page-tools';
import { extractPageText } from '@/engine/pdfium/text';
import { readCanonicalPdf, set } from '@/engine/pdfdoc/compact';
import * as snapshots from '@/engine/pdfdoc/agent-object-snapshots';

let surface: ReturnType<typeof createPdfAgentSurface> | undefined;
afterEach(() => {
  surface?.dispose();
  surface = undefined;
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
async function setup() {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'text.pdf', bytes: await makeFixture('text') });
  surface = createPdfAgentSurface({ sessionId: 'inverse-review' });
  await surface.setAccess({ generation: 1, available: true });
  const inspected = await surface.inspect({ requestId: 'inspect', sessionId: 'inverse-review' });
  if (!inspected.ok) throw new Error(inspected.message);
  const context = inspected.value;
  await surface.beginRun({
    requestId: 'begin',
    sessionId: 'inverse-review',
    runId: 'run',
    contextId: context.contextId,
    expected: context.stamp,
    policyRevision: context.manifest.policyRevision,
    accessGeneration: 1,
    attachmentIds: [],
  });
  return context;
}
function create(context: Awaited<ReturnType<typeof setup>>) {
  return surface!.execute({
    requestId: 'watermark',
    sessionId: 'inverse-review',
    runId: 'run',
    operationId: 'watermark',
    expected: context.stamp,
    call: {
      id: 'watermark',
      name: 'pdf_watermark_add',
      input: { pages: [1], text: 'AGENT MARK', opacity: 0.5, rotation: 0 },
    },
  });
}
async function undo() {
  await surface!.endRun({
    requestId: 'end',
    sessionId: 'inverse-review',
    runId: 'run',
    outcome: 'finished',
  });
  const latest = await surface!.inspect({ requestId: 'after', sessionId: 'inverse-review' });
  if (!latest.ok) throw new Error(latest.message);
  return surface!.undo({
    requestId: 'undo',
    sessionId: 'inverse-review',
    target: { runId: 'run' },
    expected: latest.value.stamp,
  });
}
async function nativeEvidence() {
  const doc = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    const index = Array.from(
      { length: doc.m.FPDFPage_CountObjects(doc.page(0)) },
      (_, i) => i,
    ).find((i) => decorationObjectIdentity(doc, doc.m.FPDFPage_GetObject(doc.page(0), i)));
    if (index === undefined) throw new Error('Missing marked decoration');
    const native = await snapshots.snapshotNativePageObject(doc, 0, index);
    return { index, native, fingerprint: snapshots.nativeObjectFingerprint(native) };
  } finally {
    doc.dispose();
  }
}
it.each(['blend', 'clip', 'font resource'] as const)(
  'created decoration undo conflicts with a later saved native %s edit',
  async (kind) => {
    const context = await setup();
    expect(await create(context)).toMatchObject({ ok: true });
    const before = await nativeEvidence();
    if (kind !== 'clip') {
      const font = before.native.resources
        .filter((resource) => resource.category === (kind === 'blend' ? 'ExtGState' : 'Font'))
        .at(-1)?.value.value;
      if (font?.kind !== 'ref') throw new Error('Missing native font dependency');
      expect(
        await runBytesOp('manual font encoding', async (bytes) => {
          const pdf = readCanonicalPdf(bytes);
          const object = structuredClone(pdf.object(font.num));
          set(object.value, kind === 'blend' ? 'BM' : 'Encoding', {
            kind: 'atom',
            raw: kind === 'blend' ? '/Multiply' : '/MacRomanEncoding',
          });
          return new snapshots.AgentSnapshotWriter({
            trailer: pdf.trailer,
            numbers: pdf.numbers,
            object: (number) => (number === font.num ? object : pdf.object(number)),
          }).save();
        }),
      ).toBe(true);
    } else {
      expect(
        await runDocumentOp('manual decoration edit', (doc) => {
          withAlloc(doc.m, 40, (ptr) => {
            [1, 0, 0, 1, 0, 0, 0, 0, 298, 842].forEach((value, i) =>
              writeF32(doc.m, ptr + i * 4, value),
            );
            expect(doc.m.FPDFPage_TransFormWithClip(doc.page(0), ptr, ptr + 24)).toBe(true);
          });
          expect(doc.m.FPDFPage_GenerateContent(doc.page(0))).toBe(true);
        }),
      ).toBe(true);
    }
    expect((await nativeEvidence()).fingerprint).not.toBe(before.fingerprint);
    const file = useDocumentStore.getState().file,
      history = useHistoryStore.getState().past;
    expect(await undo()).toMatchObject({ ok: true, value: { status: 'conflict' } });
    expect(useDocumentStore.getState().file).toBe(file);
    expect(useHistoryStore.getState().past).toBe(history);
  },
);
it.each(['snapshot failure', 'revocation', 'replacement'] as const)(
  'created decoration %s during prepared capture cannot adopt or issue a receipt',
  async (kind) => {
    const context = await setup();
    const file = useDocumentStore.getState().file;
    const capture = snapshots.snapshotNativePageObject;
    let revoked: Promise<unknown> | undefined;
    vi.spyOn(snapshots, 'snapshotNativePageObject').mockImplementationOnce(async (...args) => {
      const result = await capture(...args);
      if (kind === 'snapshot failure') throw new Error('Snapshot fault');
      if (kind === 'revocation') revoked = surface!.setAccess({ generation: 2, available: false });
      else
        await useDocumentStore
          .getState()
          .openBytes({ name: 'replacement.pdf', bytes: await makeFixture('blank') });
      return result;
    });
    expect((await create(context)).ok).toBe(false);
    await revoked;
    if (kind === 'replacement')
      expect(useDocumentStore.getState().file?.name).toBe('replacement.pdf');
    else expect(useDocumentStore.getState().file).toBe(file);
    expect(useDocumentStore.getState().dirty).toBe(false);
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(
      await surface!.queryRun({ requestId: 'query', sessionId: 'inverse-review', runId: 'run' }),
    ).toMatchObject({ ok: true, value: { receipts: [] } });
  },
);
it('created decoration selective undo preserves later unrelated content after exact native evidence capture', async () => {
  const context = await setup();
  expect(await create(context)).toMatchObject({ ok: true });
  await runDocumentOp('manual text', (doc) =>
    addDisplayedText(doc, 0, 'Later manual text', 40, 300),
  );
  expect(await undo()).toMatchObject({ ok: true, value: { status: 'undone' } });
  const reopened = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  expect(extractPageText(reopened, 0)).toContain('Later manual text');
  expect(readDecorationGroups(reopened)).toEqual([]);
  reopened.dispose();
});
