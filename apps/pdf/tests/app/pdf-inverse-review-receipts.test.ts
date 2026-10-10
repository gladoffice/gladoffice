// SPDX-License-Identifier: Apache-2.0
// Independent review regression. See the review report for baseline/fixture evidence.
import { afterEach, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { runBytesOp } from '@/app/document/runDocumentOp';
import { decorationObjectIdentity } from '@/engine/pdfium/decoration-groups';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  AgentSnapshotWriter,
  nativeObjectFingerprint,
  snapshotNativePageObject,
} from '@/engine/pdfdoc/agent-object-snapshots';
import { get, readCanonicalPdf, set, type Value } from '@/engine/pdfdoc/compact';

let surface: ReturnType<typeof createPdfAgentSurface> | undefined;
afterEach(() => {
  surface?.dispose();
  surface = undefined;
  useDocumentStore.getState().close();
});

it('created decoration undo conflicts with a later saved native blend-mode edit', async () => {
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
  expect(
    await surface.execute({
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
    }),
  ).toMatchObject({ ok: true });
  await surface.endRun({
    requestId: 'end',
    sessionId: 'inverse-review',
    runId: 'run',
    outcome: 'finished',
  });

  const original = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  const objectIndex = Array.from(
    { length: original.m.FPDFPage_CountObjects(original.page(0)) },
    (_, i) => i,
  ).find((i) =>
    decorationObjectIdentity(original, original.m.FPDFPage_GetObject(original.page(0), i)),
  );
  if (objectIndex === undefined) throw new Error('Missing marked decoration');
  const originalSnapshot = await snapshotNativePageObject(original, 0, objectIndex);
  const beforeFingerprint = nativeObjectFingerprint(originalSnapshot);
  const pageNumber = original.m.EPDFPage_GetObjectNumber(original.page(0));
  original.dispose();

  expect(
    await runBytesOp('manual saved blend edit', async (bytes) => {
      const pdf = readCanonicalPdf(bytes);
      const resolve = (value: Value | undefined): Value => {
        if (!value) throw new Error('Missing fixture resource');
        return value.kind === 'ref' ? resolve(pdf.object(value.num).value) : value;
      };
      const resources = resolve(get(pdf.object(pageNumber).value, 'Resources'));
      const states = resolve(get(resources, 'ExtGState'));
      if (states.kind !== 'dict') throw new Error('Missing fixture graphics states');
      expect(states.pairs.length).toBeGreaterThan(0);
      for (const resource of states.pairs) {
        const state = resolve(resource.value);
        set(state, 'BM', { kind: 'atom', raw: '/Multiply' });
      }
      return new AgentSnapshotWriter(pdf).save();
    }),
  ).toBe(true);
  const current = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  expect(nativeObjectFingerprint(await snapshotNativePageObject(current, 0, objectIndex))).not.toBe(
    beforeFingerprint,
  );
  current.dispose();
  const file = useDocumentStore.getState().file;
  const history = useHistoryStore.getState().past;
  const latest = await surface.inspect({ requestId: 'after', sessionId: 'inverse-review' });
  if (!latest.ok) throw new Error(latest.message);
  expect(
    await surface.undo({
      requestId: 'undo',
      sessionId: 'inverse-review',
      target: { runId: 'run' },
      expected: latest.value.stamp,
    }),
  ).toMatchObject({ ok: true, value: { status: 'conflict' } });
  expect(useDocumentStore.getState().file).toBe(file);
  expect(useHistoryStore.getState().past).toBe(history);
});
