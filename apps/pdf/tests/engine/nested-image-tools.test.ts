// SPDX-License-Identifier: Apache-2.0
import { zlibSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import './helpers/pdfium';
import { openForEditing, readPage, serialize, type EditSession } from '@/engine/text/session';
import { captureImageToolsSession } from '@/app/editor/image-tools-session';
import { encryptFixture } from './helpers/fixtures';
import { ReplaceImageCommand } from '@/engine/text/commands/ReplaceImageCommand';
import { renderPage } from '@/engine/pdfium/render';
import { applyAffine, composeAffine } from '@/engine/text/model/affine';
import { concatBytes, fromLatin1, toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { streamObject } from '@/engine/text/pdfdoc/revision';
import { readImageObjectPixels } from '@/engine/text/util/imagePixels';
import { withUtf16 } from '@/engine/pdfium/memory';
import type { Affine } from '@/engine/text/types';

const sessions: EditSession[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const session of sessions.splice(0)) {
    session.store.clearDocument();
    session.pdf.dispose();
  }
});
const inner: Affine = { a: 0.8, b: 0.1, c: -0.1, d: 0.8, e: 50, f: 70 };
const placement: Affine = { a: 100, b: 0, c: 0, d: 100, e: 20, f: 20 };
const expectedMatrix = composeAffine(inner, placement);
const identity: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

interface FixtureOptions {
  imageState?: string;
  topState?: string;
  formMatrix?: string;
  pageEntries?: string;
  clip?: string;
  inline?: boolean;
  inlineBinary?: boolean;
  enclosed?: boolean;
  encoding?: 'hex' | 'ascii85-flate' | 'runlength' | 'lzw';
}
function fixture(outer: Affine = identity, options: FixtureOptions = {}) {
  const rgb = new Uint8Array(48),
    alpha = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    rgb.set(i % 4 < 2 ? [255, 0, 0] : [0, 0, 255], i * 3);
    alpha[i] = i % 4 < 2 ? 255 : 128;
  }
  if (options.inlineBinary) rgb.set(fromLatin1(' EI Q /Bogus Do ('), 0);
  if (options.enclosed)
    for (let i = 0; i < 16; i++) {
      const border = i < 4 || i >= 12 || i % 4 === 0 || i % 4 === 3;
      rgb.set(border ? [255, 255, 255] : [255, 0, 0], i * 3);
      alpha[i] = border ? 255 : 128;
    }
  const formStream = (dict: string, data: Uint8Array) => {
    let filter = '';
    if (options.encoding === 'hex') {
      data = fromLatin1(Buffer.from(data).toString('hex') + '>');
      filter = '/ASCIIHexDecode';
    }
    if (options.encoding === 'ascii85-flate') {
      data = ascii85(zlibSync(data));
      filter = '[/ASCII85Decode /FlateDecode]';
    }
    if (options.encoding === 'runlength') {
      const pieces: Uint8Array[] = [];
      for (let i = 0; i < data.length; i += 128) {
        const part = data.slice(i, i + 128);
        pieces.push(new Uint8Array([part.length - 1]), part);
      }
      data = concatBytes([...pieces, new Uint8Array([128])]);
      filter = '/RunLengthDecode';
    }
    if (options.encoding === 'lzw') {
      // Literal codes still grow the decoder dictionary; this crosses every
      // 9/10/11/12-bit boundary and lets native PDFium verify the encoding.
      data = concatBytes([fromLatin1('%' + 'long form stream '.repeat(500) + '\n'), data]);
      let width = 9,
        next = 258,
        bits = (256).toString(2).padStart(9, '0'),
        previous = false;
      for (const value of data) {
        bits += value.toString(2).padStart(width, '0');
        if (previous && next < 4096) {
          next++;
          if (width < 12 && next + 1 === 1 << width) width++;
        }
        previous = true;
      }
      bits += (257).toString(2).padStart(width, '0');
      data = new Uint8Array(Math.ceil(bits.length / 8));
      for (let i = 0; i < data.length; i++)
        data[i] = parseInt(bits.slice(i * 8, i * 8 + 8).padEnd(8, '0'), 2);
      filter = '/LZWDecode';
    }
    return streamObject(dict.slice(0, -2) + (filter ? ` /Filter ${filter}` : '') + ' >>', data);
  };
  const bodies = [
    fromLatin1('<< /Type /Catalog /Pages 2 0 R >>'),
    fromLatin1('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    fromLatin1(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 500] ${options.pageEntries ?? ''} /Resources << /ExtGState << /Fade << /ca .5 >> >> /XObject << /Outer 5 0 R >> >> /Contents 4 0 R >>`,
    ),
    streamObject(
      '<< >>',
      fromLatin1(
        `q ${options.topState ?? ''} ${Object.values(outer).join(' ')} cm /Outer Do Q q 1 0 0 1 300 0 cm /Outer Do Q 0 1 1 rg 115 150 8 8 re f`,
      ),
    ),
    formStream(
      `<< /Type /XObject /Subtype /Form /BBox [0 0 250 250] ${options.formMatrix ? `/Matrix [${options.formMatrix}]` : ''} /Resources << /XObject << /Inner 6 0 R >> >> >>`,
      fromLatin1('q .8 .1 -.1 .8 50 70 cm /Inner Do Q'),
    ),
    formStream(
      '<< /Type /XObject /Subtype /Form /BBox [0 0 200 200] /Resources << /ExtGState << /Fade << /ca .5 >> >> /XObject << /Im 7 0 R >> /Font << /F1 9 0 R >> >> >>',
      fromLatin1(
        `1 1 0 rg 15 15 110 110 re f q ${options.imageState ?? ''} ${options.clip ?? ''} 100 0 0 100 20 20 cm ${options.inline ? `BI /W 4 /H 4 /CS /RGB /BPC 8 ID ${toLatin1(rgb)} EI` : '/Im Do'} Q 0 1 0 rg 85 55 10 10 re f BT /F1 12 Tf 20 150 Td (Sibling text) Tj ET q 20 0 0 20 145 20 cm /Im Do Q`,
      ),
    ),
    streamObject(
      '<< /Type /XObject /Subtype /Image /Width 4 /Height 4 /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask 8 0 R >>',
      rgb,
    ),
    streamObject(
      '<< /Type /XObject /Subtype /Image /Width 4 /Height 4 /ColorSpace /DeviceGray /BitsPerComponent 8 >>',
      alpha,
    ),
    fromLatin1('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
  ];
  const parts = [fromLatin1('%PDF-1.7\n')],
    offsets = [0];
  let at = parts[0].length;
  for (let i = 0; i < bodies.length; i++) {
    offsets.push(at);
    const object = concatBytes([
      fromLatin1(`${i + 1} 0 obj\n`),
      bodies[i],
      fromLatin1('\nendobj\n'),
    ]);
    parts.push(object);
    at += object.length;
  }
  parts.push(
    fromLatin1(
      `xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets
        .slice(1)
        .map((n) => `${String(n).padStart(10, '0')} 00000 n \n`)
        .join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`,
    ),
  );
  return concatBytes(parts);
}
function ascii85(bytes: Uint8Array): Uint8Array {
  let text = '';
  for (let i = 0; i < bytes.length; i += 4) {
    let value = 0;
    for (let j = 0; j < 4; j++) value = value * 256 + (bytes[i + j] ?? 0);
    let tuple = '';
    for (let j = 0; j < 5; j++) {
      tuple = String.fromCharCode((value % 85) + 33) + tuple;
      value = Math.floor(value / 85);
    }
    text += tuple.slice(0, Math.min(4, bytes.length - i) + 1);
  }
  return fromLatin1(text + '~>');
}
async function open(bytes = fixture()) {
  const session = await openForEditing(bytes);
  sessions.push(session);
  readPage(session.store, 0);
  return session;
}
function sample(view: EditSession, matrix: Affine, x: number, y: number) {
  view.doc.page(0).flushGenerate(view.doc.module);
  const point = applyAffine(matrix, x, y),
    bitmap = renderPage(view.pdf, 0, { scale: 1 });
  const display = view.doc.page(0).display.apply(point.x, point.y);
  const index = (Math.floor(bitmap.height - display.y) * bitmap.width + Math.floor(display.x)) * 4;
  return [...bitmap.data.slice(index, index + 3)];
}
async function edit(view: EditSession) {
  const image = view.doc.page(0).images[0];
  expect(image.containerPtr).not.toBe(0);
  view.store.selection.selectImage(image.id);
  const session = captureImageToolsSession(view.store, { canEdit: () => true });
  expect(session).not.toBeNull();
  expect(await session!.load()).not.toBeNull();
  return session!;
}

describe('nested PDF image tools', () => {
  it.each([
    identity,
    { a: 0, b: 1, c: -1, d: 0, e: 260, f: 0 },
    { a: -1, b: 0.1, c: 0.2, d: 1, e: 230, f: 30 },
  ])(
    'nested image crop preserves transformed siblings and reused forms after save and reopen: %j',
    async (outer) => {
      const view = await open(fixture(outer)),
        matrix = composeAffine(outer, expectedMatrix);
      const page = view.doc.page(0),
        target = page.images[0],
        identities = page.images.slice(),
        runs = page.runs.slice();
      expect(page.images).toHaveLength(4);
      const siblingMatrix = composeAffine(outer, inner),
        otherMatrix = { ...expectedMatrix, e: expectedMatrix.e + 300 };
      const beforeSibling = sample(view, siblingMatrix, 90, 60),
        other = sample(view, otherMatrix, 0.25, 0.5);
      expect(beforeSibling).toEqual([0, 255, 0]);
      expect(other[0]).toBeGreaterThan(250);
      const originalPixel = sample(view, matrix, 0.25, 0.5);
      const session = await edit(view),
        history = view.store.history.size();
      expect(session.apply({ kind: 'crop', rect: { x: 2, y: 0, width: 2, height: 4 } })).toBe(true);
      expect(view.store.history.size().undo).toBe(history.undo + 1);
      page.images.forEach((image, i) => expect(image).toBe(identities[i]));
      page.runs.forEach((run, i) => expect(run).toBe(runs[i]));
      for (const checked of [view, await open(await serialize(view.doc))]) {
        expect(sample(checked, matrix, 0.25, 0.5)).toEqual([255, 255, 0]);
        expect(sample(checked, siblingMatrix, 90, 60)).toEqual(beforeSibling);
        expect(sample(checked, otherMatrix, 0.25, 0.5)).toEqual(other);
        expect(checked.doc.page(0).images).toHaveLength(4);
        expect(checked.doc.page(0).images[0].containerPtr).not.toBe(0);
        expect(checked.doc.page(0).runs.some((run) => run.text.includes('Sibling text'))).toBe(
          true,
        );
      }
      view.store.undo();
      expect(target).toBe(page.images[0]);
      expect(sample(await open(await serialize(view.doc)), matrix, 0.25, 0.5)).toEqual(
        originalPixel,
      );
      view.store.redo();
      expect(sample(await open(await serialize(view.doc)), matrix, 0.25, 0.5)).toEqual([
        255, 255, 0,
      ]);
    },
  );
  it.each(['opacity', 'cutout'] as const)(
    'nested image opacity and cutout retain alpha after save reopen undo and redo: %s',
    async (kind) => {
      const view = await open(),
        originalPixel = sample(view, expectedMatrix, 0.25, 0.5);
      const session = await edit(view),
        change = { kind, value: kind === 'opacity' ? 50 : 0 };
      const preview = session.preview(change)!;
      expect(preview.rgba[3]).toBe(kind === 'opacity' ? 128 : 0);
      expect(preview.rgba[11]).toBe(kind === 'opacity' ? 64 : 0);
      expect(session.apply(change)).toBe(true);
      const live = sample(view, expectedMatrix, 0.25, 0.5);
      if (kind === 'cutout') expect(live).toEqual([255, 255, 0]);
      const expectSaved = (checked: EditSession) => {
        expect(sample(checked, expectedMatrix, 0.25, 0.5)).toEqual(live);
        const image = checked.doc.page(0).images[0];
        const saved = readImageObjectPixels(checked.doc, 0, image.pdfiumObjPtr, {
          pixelSpace: 'source',
        })!;
        expect(saved.width).toBe(preview.width);
        expect(saved.height).toBe(preview.height);
        // Fully transparent RGB is immaterial; compare exact alpha and visible color.
        for (let i = 0; i < preview.rgba.length; i += 4) {
          expect(saved.rgba[i + 3]).toBe(preview.rgba[i + 3]);
          if (preview.rgba[i + 3])
            expect([...saved.rgba.slice(i, i + 3)]).toEqual([...preview.rgba.slice(i, i + 3)]);
        }
      };
      expectSaved(await open(await serialize(view.doc)));
      view.store.undo();
      expect(sample(view, expectedMatrix, 0.25, 0.5)).toEqual(originalPixel);
      view.store.redo();
      expectSaved(await open(await serialize(view.doc)));
    },
  );
  it.each([{ imageState: '/Fade gs' }, { topState: '/Fade gs' }])(
    'nested opacity preserves existing graphics alpha without multiplying it twice: %j',
    async (options) => {
      const view = await open(fixture(identity, options)),
        session = await edit(view);
      const preview = session.preview({ kind: 'opacity', value: 50 })!;
      expect(session.apply({ kind: 'opacity', value: 50 })).toBe(true);
      const reopened = await open(await serialize(view.doc));
      const target = reopened.doc.page(0).images[0];
      const pixels = readImageObjectPixels(reopened.doc, 0, target.pdfiumObjPtr, {
        pixelSpace: 'source',
      })!;
      expect([...pixels.rgba]).toEqual([...preview.rgba]);
      expect(sample(reopened, expectedMatrix, 0.25, 0.5)).toEqual(
        sample(view, expectedMatrix, 0.25, 0.5),
      );
    },
  );
  it('repeated nested image edits preserve unrelated text and image identities', async () => {
    const view = await open(),
      page = view.doc.page(0),
      images = page.images.slice(),
      runs = page.runs.slice();
    const original = sample(view, expectedMatrix, 0.25, 0.5),
      before = view.store.history.size();
    expect((await edit(view)).apply({ kind: 'opacity', value: 50 })).toBe(true);
    const first = sample(view, expectedMatrix, 0.25, 0.5);
    expect(
      (await edit(view)).apply({ kind: 'crop', rect: { x: 2, y: 0, width: 2, height: 4 } }),
    ).toBe(true);
    expect(view.store.history.size().undo).toBe(before.undo + 2);
    page.images.forEach((image, index) => expect(image).toBe(images[index]));
    page.runs.forEach((run, index) => expect(run).toBe(runs[index]));
    expect(sample(await open(await serialize(view.doc)), expectedMatrix, 0.25, 0.5)).toEqual([
      255, 255, 0,
    ]);
    view.store.undo();
    expect(sample(await open(await serialize(view.doc)), expectedMatrix, 0.25, 0.5)).toEqual(first);
    view.store.undo();
    expect(sample(await open(await serialize(view.doc)), expectedMatrix, 0.25, 0.5)).toEqual(
      original,
    );
    view.store.redo();
    view.store.redo();
    expect(sample(await open(await serialize(view.doc)), expectedMatrix, 0.25, 0.5)).toEqual([
      255, 255, 0,
    ]);
  });
  it.each(['save', 'import', 'insert'] as const)(
    'failed nested image preparation leaves saved bytes history and pixels unchanged: %s',
    async (failure) => {
      const view = await open(),
        session = await edit(view),
        page = view.doc.page(0);
      const before = await serialize(view.doc),
        history = view.store.history.size(),
        dirty = view.store.getState().dirty;
      const pixels = sample(view, expectedMatrix, 0.25, 0.5),
        pointer = page.images[0].pdfiumObjPtr;
      const method =
        failure === 'save'
          ? 'FPDF_SaveAsCopy'
          : failure === 'import'
            ? 'FPDF_NewXObjectFromPage'
            : 'FPDFPage_InsertObjectAtIndex';
      const spy = vi.spyOn(view.doc.module, method).mockReturnValueOnce(0 as never);
      expect(session.apply({ kind: 'opacity', value: 50 })).toBe(false);
      spy.mockRestore();
      expect(page.images[0].pdfiumObjPtr).toBe(pointer);
      expect(view.store.history.size()).toEqual(history);
      expect(view.store.getState().dirty).toBe(dirty);
      expect(await serialize(view.doc)).toEqual(before);
      expect(sample(view, expectedMatrix, 0.25, 0.5)).toEqual(pixels);
    },
  );

  it('a nested replacement that fails after detaching its image frees that image', async () => {
    const view = await open(),
      session = await edit(view),
      m = view.doc.module;
    const detached: number[] = [];
    const removeObject = m.FPDFFormObj_RemoveObject.bind(m);
    const remove = vi
      .spyOn(m, 'FPDFFormObj_RemoveObject')
      .mockImplementation((form: number, object: number) => {
        detached.push(object);
        return removeObject(form, object);
      });
    const text = vi.spyOn(m, 'FPDFText_LoadPage').mockImplementationOnce(() => {
      throw new Error('Text page unavailable');
    });
    const destroy = vi.spyOn(m, 'FPDFPageObj_Destroy');
    expect(session.apply({ kind: 'opacity', value: 50 })).toBe(false);
    expect(detached).toHaveLength(1);
    expect(destroy.mock.calls.map(([object]) => object)).toContain(detached[0]);
    remove.mockRestore();
    text.mockRestore();
    destroy.mockRestore();
  });

  it.each([
    { formMatrix: '1 .2 .1 1 10 5' },
    { pageEntries: '/Rotate 90 /CropBox [30 20 550 450]' },
    { clip: '20 20 60 100 re W n' },
    { topState: '50 80 100 100 re W n' },
  ])(
    'nested crop retains Form matrices and original page and object clipping: %j',
    async (options) => {
      const view = await open(fixture(identity, options)),
        image = view.doc.page(0).images[0],
        matrix = { ...image.matrix };
      const kept = sample(view, matrix, 0.55, 0.8);
      const session = await edit(view);
      expect(session.apply({ kind: 'crop', rect: { x: 2, y: 0, width: 2, height: 4 } })).toBe(true);
      if (options.clip) expect(sample(view, matrix, 0.55, 0.8)).toEqual(kept);
      const live = renderPage(view.pdf, 0, { scale: 1 });
      const reopened = await open(await serialize(view.doc));
      expect(sample(reopened, matrix, 0.25, 0.5)).toEqual([255, 255, 0]);
      expect(renderPage(reopened.pdf, 0, { scale: 1 }).data).toEqual(live.data);
    },
  );
  it('nested replacement serializes the selected current transform instead of restoring stale source placement', async () => {
    const view = await open(),
      image = view.doc.page(0).images[0];
    view.doc.module.FPDFImageObj_SetMatrix(image.pdfiumObjPtr, 100, 0, 0, 100, 30, 20);
    image.matrix = composeAffine(inner, { ...placement, e: 30 });
    const session = await edit(view),
      pointer = image.pdfiumObjPtr,
      history = view.store.history.size();
    expect(session.apply({ kind: 'opacity', value: 50 })).toBe(true);
    const reopened = await open(await serialize(view.doc));
    for (const key of ['a', 'b', 'c', 'd', 'e', 'f'] as const)
      expect(reopened.doc.page(0).images[0].matrix[key]).toBeCloseTo(image.matrix[key], 5);
    expect(image.pdfiumObjPtr).not.toBe(pointer);
    expect(view.store.history.size().undo).toBe(history.undo + 1);
  });

  it.each(['transform', 'text', 'inactive', 'color'] as const)(
    'nested preparation preserves ungenerated sibling mutations instead of silently discarding them: %s',
    async (change) => {
      const view = await open(),
        page = view.doc.page(0),
        sibling = page.runs[0];
      if (change === 'transform')
        view.doc.module.FPDFPageObj_Transform(sibling.pdfiumObjPtr, 1, 0, 0, 1, 10, 0);
      if (change === 'text')
        withUtf16(view.doc.module, 'Changed sibling', (pointer) =>
          view.doc.module.FPDFText_SetText(sibling.pdfiumObjPtr, pointer),
        );
      if (change === 'inactive')
        view.doc.module.FPDFPageObj_SetIsActive(sibling.pdfiumObjPtr, false);
      if (change === 'color')
        view.doc.module.FPDFPageObj_SetFillColor(sibling.pdfiumObjPtr, 255, 0, 0, 255);
      const session = await edit(view),
        pointer = page.images[0].pdfiumObjPtr,
        history = view.store.history.size();
      expect(session.apply({ kind: 'opacity', value: 50 })).toBe(false);
      expect(page.images[0].pdfiumObjPtr).toBe(pointer);
      expect(view.store.history.size()).toEqual(history);
    },
  );

  it.each([
    { inline: true },
    { inline: true, inlineBinary: true },
    { encoding: 'hex' as const },
    { encoding: 'ascii85-flate' as const },
    { encoding: 'runlength' as const },
    { encoding: 'lzw' as const },
  ])(
    'nested image tools preserve inline images and decode standard Form stream filters: %j',
    async (options) => {
      const view = await open(fixture(identity, options)),
        session = await edit(view);
      expect(session.apply({ kind: 'crop', rect: { x: 2, y: 0, width: 2, height: 4 } })).toBe(true);
      const reopened = await open(await serialize(view.doc));
      expect(sample(reopened, expectedMatrix, 0.25, 0.5)).toEqual([255, 255, 0]);
      expect(sample(reopened, inner, 90, 60)).toEqual([0, 255, 0]);
      expect(reopened.doc.page(0).images).toHaveLength(4);
    },
  );

  it('nested cutout retains enclosed foreground and its partial alpha', async () => {
    const view = await open(fixture(identity, { enclosed: true })),
      session = await edit(view);
    expect(session.preview({ kind: 'cutout', value: 0 })!.rgba[5 * 4 + 3]).toBe(128);
    expect(session.apply({ kind: 'cutout', value: 0 })).toBe(true);
    const reopened = await open(await serialize(view.doc)),
      image = reopened.doc.page(0).images[0];
    const pixels = readImageObjectPixels(reopened.doc, 0, image.pdfiumObjPtr, {
      pixelSpace: 'source',
    })!;
    for (let i = 0; i < 16; i++) {
      const border = i < 4 || i >= 12 || i % 4 === 0 || i % 4 === 3;
      expect(pixels.rgba[i * 4 + 3]).toBe(border ? 0 : 128);
    }
  });

  it('ordinary nested image replacement keeps its default affine placement through save reopen undo and redo', async () => {
    const view = await open(),
      image = view.doc.page(0).images[0],
      matrix = { ...image.matrix };
    const before = sample(view, matrix, 0.25, 0.5),
      pointer = image.pdfiumObjPtr;
    const pixels = {
      width: 3,
      height: 1,
      rgba: new Uint8Array([0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255]),
    };
    view.store.dispatch(
      new ReplaceImageCommand({ pageIndex: 0, imageId: image.id, image: pixels }),
    );
    expect(image.matrix).toEqual(matrix);
    expect(image.containerPtr).not.toBe(0);
    const livePixel = sample(view, matrix, 0.25, 0.5);
    const saved = await open(await serialize(view.doc));
    const savedImage = saved.doc.page(0).images[0];
    expect(
      readImageObjectPixels(saved.doc, 0, savedImage.pdfiumObjPtr, { pixelSpace: 'source' }),
    ).toEqual(pixels);
    expect(sample(saved, matrix, 0.25, 0.5)).toEqual(livePixel);
    view.store.undo();
    expect(image.pdfiumObjPtr).toBe(pointer);
    expect(sample(await open(await serialize(view.doc)), matrix, 0.25, 0.5)).toEqual(before);
    view.store.redo();
    expect(sample(await open(await serialize(view.doc)), matrix, 0.25, 0.5)).toEqual(livePixel);
  });
  it('nested replacement keeps document encryption and owner-authorized save behavior', async () => {
    const bytes = await encryptFixture(fixture(), 'reader', 'owner');
    const view = await openForEditing(bytes, 'owner');
    sessions.push(view);
    readPage(view.store, 0);
    const session = await edit(view);
    expect(session.apply({ kind: 'crop', rect: { x: 2, y: 0, width: 2, height: 4 } })).toBe(true);
    const saved = await serialize(view.doc);
    await expect(openForEditing(saved)).rejects.toThrow();
    const reopened = await openForEditing(saved, 'reader');
    sessions.push(reopened);
    readPage(reopened.store, 0);
    expect(sample(reopened, expectedMatrix, 0.25, 0.5)).toEqual([255, 255, 0]);
  });
});
