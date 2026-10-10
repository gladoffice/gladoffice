// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';
import './helpers/pdfium';
import { makeFixture } from './helpers/fixtures';
import { openForEditing, readPage, serialize, type EditSession } from '@/engine/text/session';
import { InsertImageCommand } from '@/engine/text/commands/InsertImageCommand';
import { renderPage } from '@/engine/pdfium/render';
import { captureImageToolsSession } from '@/app/editor/image-tools-session';
import type { ImagePixels } from '@/engine/text/util/imagePixels';
import { readImageObjectPixels } from '@/engine/text/util/imagePixels';
import { applyAffine, imageMatrixBounds } from '@/engine/text/model/affine';
import { cropImageMatrix } from '@/app/editor/image-tools-pixels';

const sessions: EditSession[] = [];
afterEach(() => {
  for (const session of sessions.splice(0)) {
    session.store.clearDocument();
    session.pdf.dispose();
  }
});
const source: ImagePixels = { width: 4, height: 4, rgba: new Uint8Array(64) };
for (let y = 0; y < 4; y++)
  for (let x = 0; x < 4; x++)
    source.rgba.set(x < 2 ? [255, 0, 0, 255] : [0, 0, 255, 128], (y * 4 + x) * 4);

async function documentWithImage() {
  const session = await openForEditing(await makeFixture('blank'));
  sessions.push(session);
  readPage(session.store, 0);
  const command = new InsertImageCommand({
    pageIndex: 0,
    rgba: new Uint8ClampedArray(source.rgba),
    pixelWidth: 4,
    pixelHeight: 4,
    x: 100,
    y: 100,
    width: 80,
    height: 80,
  });
  session.store.dispatch(command);
  session.store.selection.selectImage(command.insertedImageId!);
  return { ...session, image: session.doc.page(0).images[0] };
}

function pixel(session: EditSession, x: number, y: number) {
  session.doc.page(0).flushGenerate(session.doc.module);
  const bitmap = renderPage(session.pdf, 0, { scale: 1 });
  const index = (Math.floor(842 - y) * bitmap.width + Math.floor(x)) * 4;
  return [...bitmap.data.slice(index, index + 3)];
}

describe('PDF image edit sessions', () => {
  it.each([
    { a: 0, b: 80, c: -80, d: 0, e: 300, f: 100 },
    { a: -80, b: 0, c: 30, d: 80, e: 300, f: 100 },
  ])(
    'reads source pixels without baking rotation reflection or shear twice: %j',
    async (matrix) => {
      const view = await documentWithImage();
      const m = view.doc.module;
      m.FPDFImageObj_SetMatrix(
        view.image.pdfiumObjPtr,
        matrix.a,
        matrix.b,
        matrix.c,
        matrix.d,
        matrix.e,
        matrix.f,
      );
      view.image.matrix = { ...matrix };
      view.image.bounds = imageMatrixBounds(matrix);
      view.doc.page(0).markNeedsGenerate();
      const removed = applyAffine(matrix, 0.25, 0.5),
        kept = applyAffine(matrix, 0.75, 0.5);
      const originalPixel = pixel(view, removed.x, removed.y);
      const before = await serialize(view.doc);
      const edit = captureImageToolsSession(view.store, { canEdit: () => true })!;
      const loaded = await edit.load();
      expect(loaded).toEqual(source);
      expect(view.image.matrix).toEqual(matrix);
      expect(await serialize(view.doc)).toEqual(before);
      const rect = { x: 2, y: 0, width: 2, height: 4 };
      expect(edit.apply({ kind: 'crop', rect })).toBe(true);
      expect(view.image.matrix).toEqual(cropImageMatrix(matrix, source, rect));
      expect(pixel(view, removed.x, removed.y)).toEqual([255, 255, 255]);
      expect(pixel(view, kept.x, kept.y)[0]).toBeGreaterThan(110);
      expect(pixel(view, kept.x, kept.y)[0]).toBeLessThan(140);
      view.store.undo();
      expect(view.image.matrix).toEqual(matrix);
      expect(pixel(view, removed.x, removed.y)).toEqual(originalPixel);
    },
  );

  it('restores the original native matrix when masked source rendering fails', async () => {
    const view = await documentWithImage();
    const before = await serialize(view.doc);
    const render = vi
      .spyOn(view.doc.module, 'FPDFImageObj_GetRenderedBitmap')
      .mockImplementationOnce(() => {
        throw new Error('Decode failed');
      });
    expect(
      readImageObjectPixels(view.doc, 0, view.image.pdfiumObjPtr, { pixelSpace: 'source' }),
    ).toBeNull();
    render.mockRestore();
    expect(await serialize(view.doc)).toEqual(before);
    expect(pixel(view, 120, 140)).toEqual([255, 0, 0]);
  });

  it('PDF image pixels and placement survive save and reopen', async () => {
    const view = await documentWithImage();
    const before = { ...view.image.matrix };
    const pointer = view.image.pdfiumObjPtr;
    const edit = captureImageToolsSession(view.store, { canEdit: () => true })!;
    const loaded = await edit.load();
    expect(loaded).not.toBeNull();
    expect(loaded!.width).toBe(4);
    expect(loaded!.height).toBe(4);
    const count = view.store.history.size().undo;
    expect(edit.apply({ kind: 'crop', rect: { x: 2, y: 0, width: 2, height: 4 } })).toBe(true);
    expect(view.store.history.size().undo).toBe(count + 1);
    expect(view.image.matrix).toEqual({ a: 40, b: 0, c: 0, d: 80, e: 140, f: 100 });
    expect(pixel(view, 120, 140)).toEqual([255, 255, 255]);
    const kept = pixel(view, 160, 140);
    expect(kept[2]).toBe(255);
    expect(kept[0]).toBeGreaterThan(110);
    expect(kept[0]).toBeLessThan(140);
    const reopened = await openForEditing(await serialize(view.doc));
    sessions.push(reopened);
    expect(readPage(reopened.store, 0).images[0].matrix).toEqual(view.image.matrix);
    expect(pixel(reopened, 120, 140)).toEqual([255, 255, 255]);
    expect(pixel(reopened, 160, 140)).toEqual(kept);
    view.store.undo();
    expect(view.image.pdfiumObjPtr).toBe(pointer);
    expect(view.image.matrix).toEqual(before);
    expect(pixel(view, 120, 140)).toEqual([255, 0, 0]);
    view.store.redo();
    expect(pixel(view, 120, 140)).toEqual([255, 255, 255]);
    edit.dispose();
  });

  it('failed image tools leave history dirty state and original pixels unchanged', async () => {
    const view = await documentWithImage();
    const edit = captureImageToolsSession(view.store, { canEdit: () => true })!;
    await edit.load();
    const history = view.store.history.size();
    const dirty = view.store.getState().dirty;
    const matrix = { ...view.image.matrix };
    const pointer = view.image.pdfiumObjPtr;
    const setter = view.doc.module.FPDFPageObj_SetMatrix;
    let writes = 0;
    const direct = vi.spyOn(view.doc.module, 'FPDFImageObj_SetMatrix').mockReturnValue(false);
    const fallback = vi
      .spyOn(view.doc.module, 'FPDFPageObj_SetMatrix')
      .mockImplementation((...args) => {
        return ++writes === 1 ? setter(...args) : false;
      });
    expect(edit.apply({ kind: 'crop', rect: { x: 2, y: 0, width: 2, height: 4 } })).toBe(false);
    direct.mockRestore();
    fallback.mockRestore();
    expect(view.store.history.size()).toEqual(history);
    expect(view.store.getState().dirty).toBe(dirty);
    expect(view.image.pdfiumObjPtr).toBe(pointer);
    expect(view.image.matrix).toEqual(matrix);
    expect(pixel(view, 120, 140)).toEqual([255, 0, 0]);
  });

  it('nested image tools preserve transformed page overlays and removed pixels after save and reopen', async () => {
    const original = await documentWithImage();
    original.doc.page(0).flushGenerate(original.doc.module);
    const holder = await openForEditing(await makeFixture('blank'));
    sessions.push(holder);
    const m = holder.doc.module;
    const xobject = m.FPDF_NewXObjectFromPage(holder.pdf.handle, original.pdf.handle, 0);
    const form = m.FPDF_NewFormObjectFromXObject(xobject);
    m.FPDF_CloseXObject(xobject);
    const outer = { a: 0.5, b: 0.1, c: 0.15, d: 0.5, e: 150, f: 150 };
    m.FPDFPageObj_Transform(form, outer.a, outer.b, outer.c, outer.d, outer.e, outer.f);
    const page = holder.pdf.page(0);
    m.FPDFPage_InsertObject(page, form);
    const removed = applyAffine(outer, 120, 140);
    const kept = applyAffine(outer, 160, 140);
    const overlay = m.FPDFPageObj_CreateNewRect(kept.x - 5, kept.y - 5, 10, 10);
    m.FPDFPageObj_SetFillColor(overlay, 0, 255, 0, 255);
    m.FPDFPath_SetDrawMode(overlay, 1, false);
    m.FPDFPage_InsertObject(page, overlay);
    m.FPDFPage_GenerateContent(page);
    const view = await openForEditing(holder.pdf.save());
    sessions.push(view);
    readPage(view.store, 0);
    const image = view.doc.page(0).images[0];
    expect(image.containerPtr).not.toBe(0);
    view.store.selection.selectImage(image.id);
    const before = await serialize(view.doc);
    const history = view.store.history.size();
    const dirty = view.store.getState().dirty;
    const removedPixel = pixel(view, removed.x, removed.y);
    const keptPixel = pixel(view, kept.x, kept.y);
    expect(keptPixel).toEqual([0, 255, 0]);
    expect(removedPixel[0]).toBeGreaterThan(250);
    expect(removedPixel[1]).toBeLessThan(5);
    const edit = captureImageToolsSession(view.store, { canEdit: () => true });
    expect(edit).not.toBeNull();
    expect(await edit!.load()).not.toBeNull();
    expect(view.store.history.size()).toEqual(history);
    expect(view.store.getState().dirty).toBe(dirty);
    expect(await serialize(view.doc)).toEqual(before);
    expect(edit!.apply({ kind: 'crop', rect: { x: 2, y: 0, width: 2, height: 4 } })).toBe(true);
    expect(view.store.history.size().undo).toBe(history.undo + 1);
    const saved = await serialize(view.doc);
    const reopened = await openForEditing(saved);
    sessions.push(reopened);
    expect(pixel(reopened, removed.x, removed.y)).toEqual([255, 255, 255]);
    expect(pixel(reopened, kept.x, kept.y)).toEqual(keptPixel);
    view.store.undo();
    expect(pixel(view, removed.x, removed.y)).toEqual(removedPixel);
    view.store.redo();
    expect(pixel(view, removed.x, removed.y)).toEqual([255, 255, 255]);
  });

  it('PDF opacity previews leave history unchanged and saved alpha survives reopen', async () => {
    const view = await documentWithImage();
    const edit = captureImageToolsSession(view.store, { canEdit: () => true })!;
    await edit.load();
    const history = view.store.history.size();
    expect(edit.preview({ kind: 'opacity', value: 50 })!.rgba[3]).toBe(128);
    expect(edit.preview({ kind: 'opacity', value: 75 })!.rgba[3]).toBe(191);
    expect(view.store.history.size()).toEqual(history);
    expect(pixel(view, 120, 140)).toEqual([255, 0, 0]);
    expect(edit.apply({ kind: 'opacity', value: 50 })).toBe(true);
    expect(view.store.history.size().undo).toBe(history.undo + 1);
    const reopened = await openForEditing(await serialize(view.doc));
    sessions.push(reopened);
    const faded = pixel(reopened, 120, 140);
    expect(faded[0]).toBe(255);
    expect(faded[1]).toBeGreaterThan(110);
    expect(faded[1]).toBeLessThan(140);
    view.store.undo();
    expect(pixel(view, 120, 140)).toEqual([255, 0, 0]);
    edit.dispose();
  });

  it.each([
    'selection',
    'document',
    'pixels',
    'matrix',
    'locked',
    'permission',
    'disposed',
  ] as const)(
    'PDF image tools reject stale selection document source permission and disposal: %s',
    async (change) => {
      const view = await documentWithImage();
      let resolve!: (image: ImagePixels) => void;
      const readPixels = vi.fn(
        () =>
          new Promise<ImagePixels>((done) => {
            resolve = done;
          }),
      );
      let canEdit = true;
      const edit = captureImageToolsSession(view.store, { canEdit: () => canEdit, readPixels })!;
      const pending = edit.load();
      const before = view.store.history.size();
      if (change === 'selection') {
        view.store.selection.clear();
        view.store.selection.selectImage(view.image.id);
      }
      if (change === 'document') view.store.clearDocument();
      if (change === 'pixels') view.image.pdfiumObjPtr += 1;
      if (change === 'matrix') view.image.matrix.e += 10;
      if (change === 'locked') view.image.locked = true;
      if (change === 'permission') canEdit = false;
      if (change === 'disposed') edit.dispose();
      resolve(source);
      expect(await pending).toBeNull();
      expect(edit.apply({ kind: 'opacity', value: 50 })).toBe(false);
      if (change !== 'document') expect(view.store.history.size()).toEqual(before);
      expect(readPixels).toHaveBeenCalledOnce();
      edit.dispose();
    },
  );
});
