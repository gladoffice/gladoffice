// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { openForEditing, readPage, serialize } from '@/engine/text/session';
import { InsertImageCommand } from '@/engine/text/commands/InsertImageCommand';
import { readImageObjectPixels } from '@/engine/text/util/imagePixels';
import { PdfDocument } from '@/engine/pdfium/document';
import { ANNOT, readAnnotations } from '@/engine/pdfium/annots';
import { annotationActions } from '@/app/annotations/annotationActions';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';

let surface: ReturnType<typeof createPdfAgentSurface> | undefined;
afterEach(() => {
  surface?.dispose();
  surface = undefined;
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
const pixels = new Uint8Array(64).fill(255);
for (const index of [5, 6, 9, 10]) pixels.set([0, 0, 0, 255], index * 4);
async function setup(nested = false, singular = false) {
  const image = await openForEditing(await makeFixture('blank'));
  readPage(image.store, 0);
  image.store.dispatch(
    new InsertImageCommand({
      pageIndex: 0,
      rgba: new Uint8ClampedArray(pixels),
      pixelWidth: 4,
      pixelHeight: 4,
      x: 100,
      y: 100,
      width: 80,
      height: 80,
    }),
  );
  let bytes = await serialize(image.doc);
  if (nested) {
    const wrapper = await PdfDocument.open(await makeFixture('blank'));
    const xobject = wrapper.m.FPDF_NewXObjectFromPage(wrapper.handle, image.pdf.handle, 0);
    const form = wrapper.m.FPDF_NewFormObjectFromXObject(xobject);
    wrapper.m.FPDF_CloseXObject(xobject);
    if (singular) wrapper.m.FPDFPageObj_Transform(form, 0, 0, 0, 0, 100, 100);
    wrapper.m.FPDFPage_InsertObject(wrapper.page(0), form);
    wrapper.m.FPDFPage_GenerateContent(wrapper.page(0));
    bytes = wrapper.save();
    wrapper.dispose();
  }
  image.store.clearDocument();
  image.pdf.dispose();
  await useDocumentStore.getState().openBytes({ name: 'image.pdf', bytes });
  surface = createPdfAgentSurface({ sessionId: 'images' });
  await surface.setAccess({ generation: 1, available: true });
  const context = await surface.inspect({ requestId: 'inspect', sessionId: 'images' });
  if (!context.ok) throw new Error(context.message);
  await surface.beginRun({
    requestId: 'begin',
    sessionId: 'images',
    runId: 'run',
    contextId: context.value.contextId,
    expected: context.value.stamp,
    policyRevision: context.value.manifest.policyRevision,
    accessGeneration: 1,
    attachmentIds: [],
  });
  return context.value;
}
async function savedImage() {
  const session = await openForEditing(useDocumentStore.getState().file!.bytes);
  try {
    readPage(session.store, 0);
    const image = session.doc.page(0).images[0]!;
    return {
      matrix: { ...image.matrix },
      pixels: readImageObjectPixels(session.doc, 0, image.pdfiumObjPtr, { pixelSpace: 'source' })!,
    };
  } finally {
    session.store.clearDocument();
    session.pdf.dispose();
  }
}

it.each(
  [false, true].flatMap((nested) =>
    (['opacity', 'crop', 'cutout'] as const).map((kind) => ({ kind, nested })),
  ),
)(
  'PDF agent image $kind nested=$nested uses real commands and saves exact pixels',
  async ({ kind, nested }) => {
    const context = await setup(nested);
    const input =
      kind === 'crop'
        ? { page: 1, imageIndex: 0, rect: { x: 1, y: 1, width: 2, height: 2 } }
        : { page: 1, imageIndex: 0, value: kind === 'opacity' ? 50 : 0 };
    expect(
      await surface!.execute({
        requestId: 'edit',
        sessionId: 'images',
        runId: 'run',
        operationId: 'edit',
        expected: context.stamp,
        call: { id: 'edit', name: `pdf_image_${kind}`, input },
      }),
    ).toMatchObject({
      ok: true,
      value: { receipts: [expect.objectContaining({ undo: 'selective' })] },
    });
    const after = await savedImage();
    if (kind === 'opacity')
      expect(after.pixels.rgba.filter((_, index) => index % 4 === 3)).toEqual(
        new Uint8Array(16).fill(128),
      );
    if (kind === 'crop') {
      expect(after.pixels.width).toBe(2);
      expect(after.pixels.height).toBe(2);
      expect(after.matrix).toEqual({ a: 40, b: 0, c: 0, d: 40, e: 120, f: 120 });
    }
    if (kind === 'cutout') {
      expect(after.pixels.rgba[3]).toBe(0);
      expect(after.pixels.rgba[23]).toBe(255);
    }
    await surface!.endRun({
      requestId: 'end',
      sessionId: 'images',
      runId: 'run',
      outcome: 'finished',
    });
    await annotationActions.create(
      0,
      {
        subtype: ANNOT.TEXT,
        contents: 'Manual note',
        rect: { left: 300, bottom: 100, right: 320, top: 120 },
      },
      false,
    );
    const current = await surface!.inspect({ requestId: 'current', sessionId: 'images' });
    if (!current.ok) throw new Error(current.message);
    expect(
      await surface!.undo({
        requestId: 'undo',
        sessionId: 'images',
        target: { runId: 'run' },
        expected: current.value.stamp,
      }),
    ).toMatchObject({ ok: true, value: { status: 'undone' } });
    expect((await savedImage()).pixels.rgba).toEqual(pixels);
    expect(
      readAnnotations(useDocumentStore.getState().doc!, 0).some(
        (note) => note.contents === 'Manual note',
      ),
    ).toBe(true);
  },
);

it('PDF agent nested form image tools validate native support before advertising an editable target', async () => {
  const context = await setup(true);
  const before = useDocumentStore.getState().file;
  const listing = await surface!.execute({
    requestId: 'list',
    sessionId: 'images',
    runId: 'run',
    operationId: 'list',
    expected: context.stamp,
    call: { id: 'list', name: 'pdf_images_list', input: { pages: [1] } },
  });
  expect(listing).toMatchObject({ ok: true });
  if (listing.ok)
    expect(JSON.parse(listing.value.execution.output).images).toEqual([
      expect.objectContaining({ editable: true }),
    ]);
  expect(
    await surface!.execute({
      requestId: 'edit',
      sessionId: 'images',
      runId: 'run',
      operationId: 'edit',
      expected: context.stamp,
      call: { id: 'edit', name: 'pdf_image_opacity', input: { page: 1, imageIndex: 0, value: 50 } },
    }),
  ).toMatchObject({ ok: true });
  expect(useDocumentStore.getState().file).not.toBe(before);
  expect(useHistoryStore.getState().past).toHaveLength(1);
});

it('PDF image staging cannot commit after the captured source changes', async () => {
  const context = await setup();
  const replacement = await makeFixture('text');
  const open = PdfDocument.open;
  let called = false;
  vi.spyOn(PdfDocument, 'open').mockImplementation(async (...args) => {
    const doc = await open(...args);
    if (!called) {
      called = true;
      await useDocumentStore.getState().openBytes({ name: 'replacement.pdf', bytes: replacement });
    }
    return doc;
  });
  expect(
    await surface!.execute({
      requestId: 'edit',
      sessionId: 'images',
      runId: 'run',
      operationId: 'edit',
      expected: context.stamp,
      call: { id: 'edit', name: 'pdf_image_opacity', input: { page: 1, imageIndex: 0, value: 50 } },
    }),
  ).toMatchObject({ ok: false, code: 'stale' });
  expect(useDocumentStore.getState().file!.bytes).toEqual(replacement);
  expect(useHistoryStore.getState().past).toHaveLength(0);
});

it('PDF nested image singular transforms fail without a source or history change', async () => {
  const context = await setup(true, true);
  const before = useDocumentStore.getState().file;
  const result = await surface!.execute({
    requestId: 'singular',
    sessionId: 'images',
    runId: 'run',
    operationId: 'singular',
    expected: context.stamp,
    call: {
      id: 'singular',
      name: 'pdf_image_opacity',
      input: { page: 1, imageIndex: 0, value: 50 },
    },
  });
  expect(result).toMatchObject({ ok: false, code: 'unsupported' });
  expect(useDocumentStore.getState().file).toBe(before);
  expect(useHistoryStore.getState().past).toHaveLength(0);
});
