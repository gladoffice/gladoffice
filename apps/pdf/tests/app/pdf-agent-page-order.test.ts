// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { numberedPages } from '../engine/helpers/page-tools';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { pageActions } from '@/app/document/pageActions';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
let surface: ReturnType<typeof createPdfAgentSurface>;
afterEach(() => {
  surface?.dispose();
  useDocumentStore.getState().close();
});
async function setup(name: string) {
  await useDocumentStore.getState().openBytes({ name: 'order.pdf', bytes: await numberedPages(3) });
  surface = createPdfAgentSurface({ sessionId: 'order' });
  await surface.setAccess({ generation: 1, available: true });
  const context = await surface.inspect({ requestId: 'inspect', sessionId: 'order' });
  if (!context.ok) throw new Error(context.message);
  await surface.beginRun({
    requestId: 'begin',
    sessionId: 'order',
    runId: 'run',
    contextId: context.value.contextId,
    expected: context.value.stamp,
    policyRevision: context.value.manifest.policyRevision,
    accessGeneration: 1,
    attachmentIds: [],
  });
  const result = await surface.execute({
    requestId: 'order',
    sessionId: 'order',
    runId: 'run',
    operationId: 'order',
    expected: context.value.stamp,
    call: { id: 'order', name, input: name === 'pdf_pages_reverse' ? {} : { order: [3, 1, 2] } },
  });
  expect(result).toMatchObject({
    ok: true,
    value: { receipts: [expect.objectContaining({ undo: 'selective' })] },
  });
  await surface.endRun({ requestId: 'end', sessionId: 'order', runId: 'run', outcome: 'finished' });
}
async function undo() {
  const context = await surface.inspect({ requestId: 'new', sessionId: 'order' });
  if (!context.ok) throw new Error(context.message);
  return surface.undo({
    requestId: 'undo',
    sessionId: 'order',
    target: { runId: 'run' },
    expected: context.value.stamp,
  });
}
it.each(['pdf_pages_reorder', 'pdf_pages_reverse'])(
  'PDF %s selective inverse preserves later rotation and inserted page slots',
  async (name) => {
    await setup(name);
    await pageActions.rotate([0], 1);
    await pageActions.insertBlank(1, 1, { width: 123, height: 456 });
    expect(await undo()).toMatchObject({ ok: true, value: { status: 'undone' } });
    const doc = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
    try {
      expect(doc.pageCount).toBe(4);
      expect([0, 1, 2, 3].map((index) => extractPageText(doc, index).trim())).toEqual([
        'P01',
        '',
        'P02',
        'P03',
      ]);
      expect(doc.pageInfo(1).width).toBe(123);
      expect(doc.pageInfo(3).rotation).toBe(1);
    } finally {
      doc.dispose();
    }
  },
);
it('PDF page-order inverse refuses overlapping manual reordering atomically', async () => {
  await setup('pdf_pages_reverse');
  await pageActions.reorder([1, 0, 2]);
  const before = useDocumentStore.getState().file;
  expect(await undo()).toMatchObject({ ok: true, value: { status: 'conflict' } });
  expect(useDocumentStore.getState().file).toBe(before);
});
