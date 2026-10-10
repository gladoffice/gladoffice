// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { buildClassicPdf, streamBody } from '../engine/text/pdfFixtures';
import { makeFixture } from '../engine/helpers/fixtures';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { PdfDocument } from '@/engine/pdfium/document';
import { searchPage } from '@/engine/pdfium/textsel';
import { encryptDocument } from '@/engine/pdfium/security';
import { extractPageText } from '@/engine/pdfium/text';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { FIELD, createField, readFields } from '@/engine/pdfium/forms';
import { addDisplayedText } from '../engine/helpers/page-tools';
import { generateContent } from '@/engine/pdfium/objects';
import * as redaction from '@/engine/pdfdoc/page-tools-redaction-inverse';

let surface: ReturnType<typeof createPdfAgentSurface> | undefined;
afterEach(() => {
  surface?.dispose();
  surface = undefined;
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
async function setup(
  options: {
    bytes?: Uint8Array;
    text?: string;
    annotations?: boolean;
    selection?: boolean;
    permissions?: { copy: boolean; modify: boolean };
  } = {},
) {
  const doc = await PdfDocument.open(options.bytes ?? (await makeFixture('text')));
  if (options.annotations) {
    createAnnotation(doc, 0, {
      subtype: ANNOT.TEXT,
      rect: { left: 300, bottom: 30, right: 320, top: 50 },
      contents: 'True is sensitive',
      name: 'removed-note',
    });
    createAnnotation(doc, 0, {
      subtype: ANNOT.TEXT,
      rect: { left: 350, bottom: 30, right: 370, top: 50 },
      contents: 'Keep this note',
      name: 'untouched-note',
    });
  }
  const bytes = doc.save();
  doc.dispose();
  await useDocumentStore.getState().openBytes({ name: 'redaction.pdf', bytes });
  surface = createPdfAgentSurface({
    sessionId: 'redaction',
    permissions: () => options.permissions ?? { copy: true, modify: true },
  });
  await surface.setAccess({ generation: 1, available: true });
  const selected = options.selection
    ? surface.captureSelection({ pages: [1], text: options.text ?? 'True' })
    : null;
  const context = await surface.inspect({
    requestId: 'inspect',
    sessionId: 'redaction',
    ...(selected?.ok ? { selectionId: selected.value.selectionId } : {}),
  });
  if (!context.ok) throw new Error(context.message);
  expect(
    await surface.beginRun({
      requestId: 'begin',
      sessionId: 'redaction',
      runId: 'run',
      contextId: context.value.contextId,
      expected: context.value.stamp,
      policyRevision: context.value.manifest.policyRevision,
      accessGeneration: 1,
      attachmentIds: [],
    }),
  ).toMatchObject({ ok: true });
  return context.value;
}
async function redact(context: Awaited<ReturnType<typeof setup>>, selection = false) {
  return surface!.execute({
    requestId: 'redact',
    sessionId: 'redaction',
    runId: 'run',
    operationId: 'redact',
    expected: context.stamp,
    call: {
      id: 'redact',
      name: selection ? 'pdf_redact_selection' : 'pdf_redact_text',
      input: selection ? {} : { page: 1, find: 'True' },
    },
  });
}
async function undo() {
  await surface!.endRun({
    requestId: 'end',
    sessionId: 'redaction',
    runId: 'run',
    outcome: 'finished',
  });
  const context = await surface!.inspect({ requestId: 'after', sessionId: 'redaction' });
  if (!context.ok) throw new Error(context.message);
  return surface!.undo({
    requestId: 'undo',
    sessionId: 'redaction',
    target: { runId: 'run' },
    expected: context.value.stamp,
  });
}
it.each([false, true])(
  'agent redaction selectively restores exact content and removed annotation graph while retaining later manual fields and notes (selection=%s)',
  async (selection) => {
    const context = await setup({ annotations: true, selection });
    expect(await redact(context, selection)).toMatchObject({
      ok: true,
      value: { receipts: [expect.objectContaining({ undo: 'selective' })] },
    });
    const removed = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
    expect(extractPageText(removed, 0)).not.toContain('True');
    expect(extractPageText(removed, 0)).toContain('Hello One');
    expect(extractPageText(removed, 0)).toContain('PDF');
    expect(readAnnotations(removed, 0).map((item) => item.contents)).toEqual(['Keep this note']);
    removed.dispose();
    await runDocumentOp('later manual work', (doc) => {
      addDisplayedText(doc, 0, 'Later text stays', 40, 300);
      createAnnotation(doc, 0, {
        subtype: ANNOT.TEXT,
        rect: { left: 400, bottom: 30, right: 420, top: 50 },
        contents: 'Later note stays',
        name: 'later-note',
      });
      createField(doc, 0, {
        type: FIELD.TEXTFIELD,
        name: 'Later field',
        value: 'Later value',
        rect: { left: 50, bottom: 100, right: 150, top: 130 },
      });
    });
    expect(await undo()).toMatchObject({ ok: true, value: { status: 'undone' } });
    const reopened = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
    expect(extractPageText(reopened, 0)).toContain('Hello GladOffice PDF');
    expect(extractPageText(reopened, 0)).toContain('Later text stays');
    expect(
      readAnnotations(reopened, 0)
        .filter((item) => item.subtype === ANNOT.TEXT)
        .map((item) => item.contents),
    ).toEqual(['True is sensitive', 'Keep this note', 'Later note stays']);
    expect(readFields(reopened, 0)).toEqual([
      expect.objectContaining({ name: 'Later field', value: 'Later value' }),
    ]);
    reopened.dispose();
  },
);
it('agent redaction overlapping later content edits conflict without changing current bytes or history', async () => {
  const context = await setup();
  expect(await redact(context)).toMatchObject({ ok: true });
  await runDocumentOp('manual recolor', (doc) => {
    doc.m.FPDFPageObj_SetFillColor(doc.m.FPDFPage_GetObject(doc.page(0), 0), 220, 10, 30, 255);
    generateContent(doc, 0);
  });
  const file = useDocumentStore.getState().file,
    history = useHistoryStore.getState().past;
  expect(await undo()).toMatchObject({ ok: true, value: { status: 'conflict' } });
  expect(useDocumentStore.getState().file).toBe(file);
  expect(useHistoryStore.getState().past).toBe(history);
});
it('agent redaction cannot adopt isolated output after permission revocation', async () => {
  const permissions = { modify: true, copy: true };
  const context = await setup({ permissions });
  const file = useDocumentStore.getState().file;
  const original = redaction.prepareRedactionInverse;
  vi.spyOn(redaction, 'prepareRedactionInverse').mockImplementationOnce(async (...args) => {
    const output = await original(...args);
    permissions.modify = false;
    return output;
  });
  expect(await redact(context)).toMatchObject({ ok: false, code: 'forbidden' });
  expect(useDocumentStore.getState().file).toBe(file);
  expect(useHistoryStore.getState().past).toHaveLength(0);
  expect(
    await surface!.queryRun({ requestId: 'query', sessionId: 'redaction', runId: 'run' }),
  ).toMatchObject({ ok: true, value: { receipts: [] } });
});
it('agent redaction cannot contaminate a replacement source after native staging', async () => {
  const context = await setup();
  const original = redaction.prepareRedactionInverse;
  vi.spyOn(redaction, 'prepareRedactionInverse').mockImplementationOnce(async (...args) => {
    const output = await original(...args);
    await useDocumentStore
      .getState()
      .openBytes({ name: 'successor.pdf', bytes: await makeFixture('blank') });
    return output;
  });
  expect((await redact(context)).ok).toBe(false);
  expect(useDocumentStore.getState().file?.name).toBe('successor.pdf');
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(useHistoryStore.getState().past).toHaveLength(0);
  expect(
    await surface!.queryRun({ requestId: 'query', sessionId: 'redaction', runId: 'run' }),
  ).toMatchObject({ ok: true, value: { receipts: [] } });
});

it.each(['f', 'fi'])(
  'captured ligature scope %s never changes unselected characters or their geometry',
  async (text) => {
    const cmap =
      '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Test def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfchar <41> <00660069> endbfchar endcmap CMapName currentdict /CMap defineresource pop end end';
    const bytes = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
        {
          num: 3,
          body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        },
        {
          num: 4,
          body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 6 0 R >>',
        },
        { num: 5, body: streamBody('', 'BT /F1 24 Tf 72 700 Td (AB) Tj ET') },
        { num: 6, body: streamBody('', cmap) },
      ],
      1,
    );
    const context = await setup({ bytes, selection: true, text });
    const beforeGeometry = searchPage(useDocumentStore.getState().doc!, 0, 'B')[0]!.rects;
    const before = useDocumentStore.getState().file;
    const result = await redact(context, true);
    if (text === 'f') {
      expect(result).toMatchObject({ ok: false, code: 'unsupported' });
      expect(useDocumentStore.getState().file).toBe(before);
      expect(useHistoryStore.getState().past).toHaveLength(0);
    } else {
      expect(result).toMatchObject({ ok: true });
      const reopened = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
      expect(extractPageText(reopened, 0)).toBe('B');
      expect(searchPage(reopened, 0, 'B')[0]!.rects).toEqual(beforeGeometry);
      reopened.dispose();
    }
  },
);

it('does not advertise exact redaction or created-decoration snapshots on encrypted sources even with a caller modify grant', async () => {
  const doc = await PdfDocument.open(await makeFixture('text'));
  encryptDocument(doc, { userPassword: 'reader', ownerPassword: 'owner' });
  const bytes = doc.save();
  doc.dispose();
  await useDocumentStore.getState().openBytes({ name: 'protected.pdf', bytes }, 'owner');
  surface = createPdfAgentSurface({
    sessionId: 'redaction',
    permissions: () => ({ modify: true, copy: true }),
  });
  await surface.setAccess({ generation: 1, available: true });
  const inspected = await surface.inspect({ requestId: 'inspect', sessionId: 'redaction' });
  if (!inspected.ok) throw new Error(inspected.message);
  expect(inspected.value.manifest.tools.map((item) => item.tool.name)).not.toEqual(
    expect.arrayContaining(['pdf_redact_text']),
  );
  expect(inspected.value.manifest.tools.map((item) => item.tool.name)).not.toEqual(
    expect.arrayContaining(['pdf_watermark_add']),
  );
  const selected = surface.captureSelection({ pages: [1], text: 'True' });
  if (!selected.ok) throw new Error(selected.message);
  const context = await surface.inspect({
    requestId: 'selected',
    sessionId: 'redaction',
    selectionId: selected.value.selectionId,
  });
  if (!context.ok) throw new Error(context.message);
  expect(
    context.value.manifest.tools.some((item) => item.tool.name === 'pdf_redact_selection'),
  ).toBe(false);
});
