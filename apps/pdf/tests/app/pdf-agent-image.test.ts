// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { openForEditing, readPage, serialize } from '@/engine/text/session';
import { InsertImageCommand } from '@/engine/text/commands/InsertImageCommand';
import { readImageObjectPixels } from '@/engine/text/util/imagePixels';
import { PdfDocument } from '@/engine/pdfium/document';
import { createPdfAgentSurface, type PdfAgentSurface } from '@/app/ai/agent-surface';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { readPdfSections } from '@/headless/read-sections';

let surface: PdfAgentSurface | undefined;
afterEach(() => {
  surface?.dispose();
  surface = undefined;
  documentStore.getState().close();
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
  await documentStore.getState().openBytes({ name: 'image.pdf', bytes });
  surface = createPdfAgentSurface();
  await surface.inspect({});
  await surface.beginRun({ runId: 'run', attachmentIds: [] });
}
const execute = (name: string, input: Record<string, unknown>) =>
  surface!.execute({ runId: 'run', call: { id: name, name, input } });
async function savedImage() {
  const session = await openForEditing(documentStore.getState().file!.bytes);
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
    await setup(nested);
    const input =
      kind === 'crop'
        ? { page: 1, imageIndex: 0, rect: { x: 1, y: 1, width: 2, height: 2 } }
        : { page: 1, imageIndex: 0, value: kind === 'opacity' ? 50 : 0 };
    expect(await execute(`pdf_image_${kind}`, input)).toMatchObject({
      ok: true,
      value: { mutated: true },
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
    await surface!.endRun({ runId: 'run' });
    expect(await surface!.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
    expect((await savedImage()).pixels.rgba).toEqual(pixels);
  },
);

it('PDF agent nested form image tools validate native support before advertising an editable target', async () => {
  await setup(true);
  const before = documentStore.getState().file;
  const listing = await execute('pdf_images_list', { pages: [1] });
  expect(listing).toMatchObject({ ok: true });
  if (listing.ok)
    expect(JSON.parse(listing.value.output).images).toEqual([
      expect.objectContaining({ editable: true }),
    ]);
  expect(await execute('pdf_image_opacity', { page: 1, imageIndex: 0, value: 50 })).toMatchObject({
    ok: true,
  });
  expect(documentStore.getState().file).not.toBe(before);
  expect(historyStore.getState().past).toHaveLength(1);
});

it.each([false, true])(
  'pdf read lists the images the image tools take, nested=%s',
  async (nested) => {
    await setup(nested);
    const listing = await execute('pdf_images_list', { pages: [1] });
    const inApp = listing.ok ? JSON.parse(listing.value.output).images : [];
    const { images } = await readPdfSections(documentStore.getState().file!.bytes, {
      pages: [1],
      sections: ['images'],
    });
    expect(images).toEqual(
      inApp.map((image: { page: number; imageIndex: number; pixels: unknown }) => ({
        page: image.page,
        imageIndex: image.imageIndex,
        pixels: image.pixels,
        rect: { left: 100, bottom: 100, right: 180, top: 180 },
        nested,
      })),
    );
    expect(images).toHaveLength(1);
  },
);

it('PDF image staging cannot commit after the captured source changes', async () => {
  await setup();
  const replacement = await makeFixture('text');
  const open = PdfDocument.open;
  let called = false;
  vi.spyOn(PdfDocument, 'open').mockImplementation(async (...args) => {
    const doc = await open(...args);
    if (!called) {
      called = true;
      await documentStore.getState().openBytes({ name: 'replacement.pdf', bytes: replacement });
    }
    return doc;
  });
  expect(await execute('pdf_image_opacity', { page: 1, imageIndex: 0, value: 50 })).toMatchObject({
    ok: false,
    code: 'stale',
  });
  expect(documentStore.getState().file!.bytes).toEqual(replacement);
  expect(historyStore.getState().past).toHaveLength(0);
});

it('PDF nested image singular transforms fail without a source or history change', async () => {
  await setup(true, true);
  const before = documentStore.getState().file;
  const result = await execute('pdf_image_opacity', { page: 1, imageIndex: 0, value: 50 });
  expect(result).toMatchObject({ ok: false, code: 'unsupported' });
  expect(documentStore.getState().file).toBe(before);
  expect(historyStore.getState().past).toHaveLength(0);
});
