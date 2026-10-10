// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { createBlankDocument } from '@/engine/pdfium/create';
import { insertBlankPage, rotatePages } from '@/engine/pdfium/pages';
import { createField, FIELD, allFields } from '@/engine/pdfium/forms';
import { addLink } from '@/engine/pdfium/links';
import { writeBookmarks } from '@/engine/pdfium/bookmarks';
import { get, readCanonicalPdf } from '@/engine/pdfdoc/compact';
import {
  preparePageSequenceInverse,
  restorePageSequenceInverse,
} from '@/engine/pdfdoc/page-tools-sequence-inverse';
const numbers = (doc: PdfDocument) =>
  Array.from({ length: doc.pageCount }, (_, i) => doc.m.EPDFPage_GetObjectNumber(doc.page(i)));
it('page insertion inverse retains later manual pages, text, rotations and order', async () => {
  const before = await createBlankDocument(2);
  const prepared = await preparePageSequenceInverse(before, {
    kind: 'insert',
    index: 1,
    size: { width: 200, height: 300 },
  });
  const doc = await PdfDocument.open(prepared.bytes),
    tool = numbers(doc)[1];
  insertBlankPage(doc, 1, { width: 444, height: 555 });
  rotatePages(doc, [0], 1);
  createField(doc, 3, {
    type: FIELD.TEXTFIELD,
    name: 'Later',
    value: 'Manual',
    rect: { left: 10, bottom: 10, right: 100, top: 30 },
  });
  const expected = numbers(doc).filter((n) => n !== tool),
    current = doc.save();
  doc.dispose();
  const restored = await PdfDocument.open(
    await restorePageSequenceInverse(current, prepared.snapshot),
  );
  expect(numbers(restored)).toEqual(expected);
  expect(restored.m.FPDFPage_GetRotation(restored.page(0))).toBe(1);
  expect(allFields(restored).map((f) => f.field.value)).toEqual(['Manual']);
  restored.dispose();
});
it('page deletion inverse restores original page, widget, link and bookmark identities', async () => {
  const doc = await PdfDocument.open(await createBlankDocument(3));
  createField(doc, 1, {
    type: FIELD.TEXTFIELD,
    name: 'Original',
    value: 'Ada',
    rect: { left: 10, bottom: 10, right: 100, top: 30 },
  });
  addLink(doc, 0, { left: 10, bottom: 10, right: 100, top: 30 }, { pageIndex: 1 });
  writeBookmarks(doc, [{ title: 'Middle', pageIndex: 1, children: [] }]);
  const originalNumbers = numbers(doc),
    before = doc.save();
  doc.dispose();
  const prepared = await preparePageSequenceInverse(before, { kind: 'delete', indices: [1] });
  const manual = await PdfDocument.open(prepared.bytes);
  insertBlankPage(manual, 1, { width: 222, height: 333 });
  rotatePages(manual, [2], 1);
  createField(manual, 0, {
    type: FIELD.TEXTFIELD,
    name: 'Later',
    value: 'Grace',
    rect: { left: 10, bottom: 40, right: 100, top: 60 },
  });
  const inserted = numbers(manual)[1],
    current = manual.save();
  manual.dispose();
  const bytes = await restorePageSequenceInverse(current, prepared.snapshot),
    restored = await PdfDocument.open(bytes);
  expect(numbers(restored)).toEqual([
    originalNumbers[0],
    inserted,
    originalNumbers[1],
    originalNumbers[2],
  ]);
  expect(
    allFields(restored)
      .map((f) => f.field.name)
      .sort(),
  ).toEqual(['Later', 'Original']);
  expect(restored.m.FPDFPage_GetRotation(restored.page(3))).toBe(1);
  expect(get(readCanonicalPdf(bytes).object(originalNumbers[1]).value, 'Annots')).toEqual(
    get(readCanonicalPdf(before).object(originalNumbers[1]).value, 'Annots'),
  );
  const originalPdf = readCanonicalPdf(before),
    restoredPdf = readCanonicalPdf(bytes);
  const originalLinks = get(originalPdf.object(originalNumbers[0]).value, 'Annots');
  if (originalLinks?.kind !== 'array' || originalLinks.items[0]?.kind !== 'ref')
    throw Error('link identity');
  expect(get(restoredPdf.object(originalLinks.items[0].num).value, 'A')).toEqual(
    get(originalPdf.object(originalLinks.items[0].num).value, 'A'),
  );
  expect(restoredPdf.object(originalLinks.items[0].num)).toEqual(
    readCanonicalPdf(current).object(originalLinks.items[0].num),
  );
  const catalog = get(originalPdf.trailer, 'Root');
  if (catalog?.kind !== 'ref') throw Error('catalog');
  const outline = get(originalPdf.object(catalog.num).value, 'Outlines');
  if (outline?.kind !== 'ref') throw Error('outline');
  expect(restoredPdf.object(outline.num)).toEqual(originalPdf.object(outline.num));
  restored.dispose();
});
it('page duplication inverse removes only unchanged created page identities', async () => {
  const before = await createBlankDocument(3),
    prepared = await preparePageSequenceInverse(before, { kind: 'duplicate', indices: [0, 2] });
  const manual = await PdfDocument.open(prepared.bytes);
  rotatePages(manual, [1], 1);
  const current = manual.save();
  manual.dispose();
  const restored = await PdfDocument.open(
    await restorePageSequenceInverse(current, prepared.snapshot),
  );
  expect(restored.pageCount).toBe(3);
  expect(restored.m.FPDFPage_GetRotation(restored.page(1))).toBe(1);
  restored.dispose();
});
it('created-page inverse rejects edited pages and new incoming references atomically', async () => {
  const prepared = await preparePageSequenceInverse(await createBlankDocument(2), {
    kind: 'insert',
    index: 1,
    size: { width: 200, height: 300 },
  });
  for (const action of ['rotate', 'link']) {
    const doc = await PdfDocument.open(prepared.bytes);
    if (action === 'rotate') rotatePages(doc, [1], 1);
    else addLink(doc, 0, { left: 1, bottom: 1, right: 20, top: 20 }, { pageIndex: 1 });
    const current = doc.save(),
      copy = current.slice();
    doc.dispose();
    await expect(restorePageSequenceInverse(current, prepared.snapshot)).rejects.toThrow();
    expect(current).toEqual(copy);
  }
});
it('deleted page restoration keeps exact saved pixels, text and native object resources', async () => {
  const { withUtf16 } = await import('@/engine/pdfium/memory');
  const { renderPage } = await import('@/engine/pdfium/render');
  const { extractPageText } = await import('@/engine/pdfium/text');
  const source = await PdfDocument.open(await createBlankDocument(3, { width: 200, height: 100 })),
    m = source.m,
    page = source.page(1);
  const shape = m.FPDFPageObj_CreateNewRect(10, 15, 50, 35);
  m.FPDFPageObj_SetFillColor(shape, 20, 130, 210, 100);
  m.FPDFPath_SetDrawMode(shape, 1, false);
  m.FPDFPage_InsertObject(page, shape);
  const font = m.FPDFText_LoadStandardFont(source.handle, 'Helvetica'),
    text = m.FPDFPageObj_CreateTextObj(source.handle, font, 15);
  withUtf16(m, 'Original saved page', (p) => m.FPDFText_SetText(text, p));
  m.FPDFPageObj_Transform(text, 1, 0, 0, 1, 10, 70);
  m.FPDFPage_InsertObject(page, text);
  m.FPDFPage_GenerateContent(page);
  rotatePages(source, [1], 1);
  const before = source.save();
  source.dispose();
  const baseline = await PdfDocument.open(before),
    pixels = renderPage(baseline, 1, { scale: 2 });
  baseline.dispose();
  const prepared = await preparePageSequenceInverse(before, { kind: 'delete', indices: [1] });
  const manual = await PdfDocument.open(prepared.bytes);
  insertBlankPage(manual, 2, { width: 30, height: 40 });
  const current = manual.save();
  manual.dispose();
  const restored = await PdfDocument.open(
    await restorePageSequenceInverse(current, prepared.snapshot),
  );
  expect(renderPage(restored, 1, { scale: 2 })).toEqual(pixels);
  expect(extractPageText(restored, 1)).toBe('Original saved page');
  expect(restored.m.FPDFPage_CountObjects(restored.page(1))).toBe(2);
  restored.dispose();
});
it('page deletion inverse rejects conflicting graph edits and ambiguous anchors atomically', async () => {
  const { reorderPages } = await import('@/engine/pdfdoc/reorder');
  const prepared = await preparePageSequenceInverse(await createBlankDocument(3), {
    kind: 'delete',
    indices: [1],
  });
  const reordered = await reorderPages(prepared.bytes, [1, 0]);
  await expect(restorePageSequenceInverse(reordered, prepared.snapshot)).rejects.toThrow(/anchors/);
});
it('mixed page sequence inverses compose by persistent identities after save and reopen', async () => {
  const before = await createBlankDocument(3),
    first = await preparePageSequenceInverse(before, { kind: 'duplicate', indices: [1] }),
    second = await preparePageSequenceInverse(first.bytes, { kind: 'delete', indices: [2] }),
    third = await preparePageSequenceInverse(second.bytes, {
      kind: 'insert',
      index: 0,
      size: { width: 100, height: 200 },
    });
  const doc = await PdfDocument.open(third.bytes);
  createField(doc, 1, {
    type: FIELD.TEXTFIELD,
    name: 'Later',
    value: 'Retain me',
    rect: { left: 10, bottom: 10, right: 100, top: 30 },
  });
  let bytes = doc.save();
  doc.dispose();
  for (const snapshot of [third.snapshot, second.snapshot, first.snapshot])
    bytes = await restorePageSequenceInverse(bytes, snapshot);
  const restored = await PdfDocument.open(bytes);
  expect(restored.pageCount).toBe(3);
  expect(allFields(restored)[0].field.value).toBe('Retain me');
  restored.dispose();
});
it('page sequence refuses encrypted documents without removing protection', async () => {
  const { encryptFixture } = await import('./helpers/fixtures');
  const bytes = await encryptFixture(await createBlankDocument(2), 'secret', 'owner');
  await expect(
    preparePageSequenceInverse(bytes, { kind: 'delete', indices: [0] }, 'owner'),
  ).rejects.toThrow(/encrypted/);
  await expect(PdfDocument.open(bytes)).rejects.toThrow();
});
it('duplicate-page inverse composes after geometry undo and preserves later original-page work', async () => {
  const { preparePageGeometryInverse, restorePageGeometryInverse } =
    await import('@/engine/pdfdoc/page-tools-geometry-inverse');
  const source = await PdfDocument.open(await createBlankDocument(1, { width: 200, height: 100 }));
  const m = source.m,
    object = m.FPDFPageObj_CreateNewRect(10, 20, 40, 30);
  m.FPDFPageObj_SetFillColor(object, 210, 50, 10, 130);
  m.FPDFPath_SetDrawMode(object, 1, false);
  m.FPDFPage_InsertObject(source.page(0), object);
  m.FPDFPage_GenerateContent(source.page(0));
  createField(source, 0, {
    type: FIELD.TEXTFIELD,
    name: 'Original form',
    value: 'Original value',
    rect: { left: 60, bottom: 60, right: 160, top: 80 },
  });
  const before = source.save();
  source.dispose();
  const sequence = await preparePageSequenceInverse(before, { kind: 'duplicate', indices: [0] }),
    geometry = await preparePageGeometryInverse(sequence.bytes, { width: 400, height: 200 });
  const current = await PdfDocument.open(geometry.bytes),
    later = current.m.FPDFPageObj_CreateNewRect(80, 30, 20, 10);
  current.m.FPDFPath_SetDrawMode(later, 1, false);
  current.m.FPDFPage_InsertObject(current.page(0), later);
  current.m.FPDFPage_GenerateContent(current.page(0));
  const bytes = current.save();
  current.dispose();
  const unscaled = await restorePageGeometryInverse(bytes, geometry.snapshot),
    restored = await PdfDocument.open(
      await restorePageSequenceInverse(unscaled, sequence.snapshot),
    );
  expect(restored.pageCount).toBe(1);
  expect(restored.m.FPDFPage_CountObjects(restored.page(0))).toBe(2);
  restored.dispose();
});
it('deleted page materializes nested inheritance before later parent geometry changes', async () => {
  const { AgentSnapshotWriter } = await import('@/engine/pdfdoc/agent-object-snapshots');
  const { set } = await import('@/engine/pdfdoc/compact');
  const doc = await PdfDocument.open(await createBlankDocument(2)),
    pages = numbers(doc),
    pdf = readCanonicalPdf(doc.save());
  doc.dispose();
  const root = get(pdf.trailer, 'Root');
  if (root?.kind !== 'ref') throw Error('root');
  const tree = get(pdf.object(root.num).value, 'Pages');
  if (tree?.kind !== 'ref') throw Error('tree');
  const group = Math.max(...pdf.numbers) + 1;
  const inherited = {
    gen: 0,
    value: {
      kind: 'dict' as const,
      pairs: [
        { key: '/Type', value: { kind: 'atom' as const, raw: '/Pages' } },
        { key: '/Parent', value: tree },
        {
          key: '/Kids',
          value: {
            kind: 'array' as const,
            items: [{ kind: 'ref' as const, num: pages[0], gen: 0 }],
          },
        },
        { key: '/Count', value: { kind: 'atom' as const, raw: '1' } },
        {
          key: '/MediaBox',
          value: {
            kind: 'array' as const,
            items: [0, 0, 200, 100].map((n) => ({ kind: 'atom' as const, raw: String(n) })),
          },
        },
        { key: '/Rotate', value: { kind: 'atom' as const, raw: '90' } },
      ],
    },
  };
  set(pdf.object(pages[0]).value, 'Parent', { kind: 'ref', num: group, gen: 0 });
  set(pdf.object(pages[0]).value, 'MediaBox', undefined);
  set(pdf.object(pages[0]).value, 'Rotate', undefined);
  set(pdf.object(tree.num).value, 'Kids', {
    kind: 'array',
    items: [
      { kind: 'ref', num: group, gen: 0 },
      { kind: 'ref', num: pages[1], gen: 0 },
    ],
  });
  const before = new AgentSnapshotWriter({
    ...pdf,
    numbers: [...pdf.numbers, group],
    object: (n) => (n === group ? inherited : pdf.object(n)),
  }).save();
  const prepared = await preparePageSequenceInverse(before, { kind: 'delete', indices: [0] }),
    current = readCanonicalPdf(prepared.bytes);
  set(current.object(tree.num).value, 'Rotate', { kind: 'atom', raw: '180' });
  set(current.object(tree.num).value, 'MediaBox', {
    kind: 'array',
    items: [0, 0, 900, 900].map((n) => ({ kind: 'atom', raw: String(n) })),
  });
  const restored = await PdfDocument.open(
    await restorePageSequenceInverse(new AgentSnapshotWriter(current).save(), prepared.snapshot),
  );
  expect(restored.pageInfo(0)).toMatchObject({ width: 100, height: 200, rotation: 1 });
  restored.dispose();
});
it('counted blank insertion uses one receipt and preserves interleaved manual pages', async () => {
  const prepared = await preparePageSequenceInverse(await createBlankDocument(2), {
    kind: 'insert',
    index: 1,
    size: { width: 200, height: 300 },
    count: 3,
  });
  expect(prepared.snapshot.createdPages).toHaveLength(3);
  const doc = await PdfDocument.open(prepared.bytes);
  expect(doc.pageCount).toBe(5);
  insertBlankPage(doc, 2, { width: 71, height: 93 });
  const inserted = numbers(doc)[2],
    current = doc.save();
  doc.dispose();
  const restored = await PdfDocument.open(
    await restorePageSequenceInverse(current, prepared.snapshot),
  );
  expect(numbers(restored)).toEqual([
    prepared.snapshot.beforePages[0],
    inserted,
    prepared.snapshot.beforePages[1],
  ]);
  expect(restored.pageInfo(1)).toMatchObject({ width: 71, height: 93 });
  restored.dispose();
});
it('counted blank insertion rejects invalid group sizes before adoption', async () => {
  const bytes = await createBlankDocument(2),
    copy = bytes.slice();
  for (const count of [0, -1, 1.5, 101, Number.NaN])
    await expect(
      preparePageSequenceInverse(bytes, {
        kind: 'insert',
        index: 1,
        size: { width: 200, height: 300 },
        count,
      }),
    ).rejects.toThrow(/insertion/);
  expect(bytes).toEqual(copy);
});
it.each([false, true])(
  'deleted page restoration preserves later font additions to inherited shared resources (compact=%s)',
  async (compact) => {
    const { withUtf16 } = await import('@/engine/pdfium/memory');
    const { extractPageText } = await import('@/engine/pdfium/text');
    const { renderPage } = await import('@/engine/pdfium/render');
    const { AgentSnapshotWriter } = await import('@/engine/pdfdoc/agent-object-snapshots');
    const { set } = await import('@/engine/pdfdoc/compact');
    const source = await PdfDocument.open(
      await createBlankDocument(2, { width: 200, height: 100 }),
    );
    const addText = (doc: PdfDocument, index: number, fontName: string, contents: string) => {
      const m = doc.m,
        font = m.FPDFText_LoadStandardFont(doc.handle, fontName),
        object = m.FPDFPageObj_CreateTextObj(doc.handle, font, 15);
      withUtf16(m, contents, (p) => m.FPDFText_SetText(object, p));
      m.FPDFPageObj_Transform(object, 1, 0, 0, 1, 10, 50);
      m.FPDFPage_InsertObject(doc.page(index), object);
      m.FPDFPage_GenerateContent(doc.page(index));
    };
    addText(source, 0, 'Helvetica', 'Original');
    const pages = numbers(source),
      pdf = readCanonicalPdf(source.save());
    source.dispose();
    const root = get(pdf.trailer, 'Root');
    if (root?.kind !== 'ref') throw Error('root');
    const tree = get(pdf.object(root.num).value, 'Pages');
    if (tree?.kind !== 'ref') throw Error('tree');
    let resources = get(pdf.object(pages[0]).value, 'Resources');
    if (resources?.kind === 'ref') resources = pdf.object(resources.num).value;
    if (!resources) throw Error('resources');
    let fonts = get(resources, 'Font');
    if (fonts?.kind === 'ref') fonts = pdf.object(fonts.num).value;
    if (!fonts) throw Error('fonts');
    const fontNumber = Math.max(...pdf.numbers) + 1,
      resourceNumber = fontNumber + 1;
    set(resources, 'Font', { kind: 'ref', num: fontNumber, gen: 0 });
    set(pdf.object(tree.num).value, 'Resources', { kind: 'ref', num: resourceNumber, gen: 0 });
    for (const page of pages) set(pdf.object(page).value, 'Resources', undefined);
    const before = new AgentSnapshotWriter({
      ...pdf,
      numbers: [...pdf.numbers, fontNumber, resourceNumber],
      object: (n) =>
        n === fontNumber
          ? { gen: 0, value: fonts! }
          : n === resourceNumber
            ? { gen: 0, value: resources! }
            : pdf.object(n),
    }).save();
    const baseline = await PdfDocument.open(before),
      originalPixels = renderPage(baseline, 0, { scale: 2 });
    baseline.dispose();
    const prepared = await preparePageSequenceInverse(before, { kind: 'delete', indices: [0] }),
      manual = await PdfDocument.open(prepared.bytes);
    addText(manual, 0, 'Courier', 'Later font');
    const laterPixels = renderPage(manual, 0, { scale: 2 });
    let current = manual.save();
    manual.dispose();
    if (compact) current = new AgentSnapshotWriter(readCanonicalPdf(current)).save();
    const restored = await PdfDocument.open(
      await restorePageSequenceInverse(current, prepared.snapshot),
    );
    expect(extractPageText(restored, 0)).toBe('Original');
    expect(extractPageText(restored, 1)).toBe('Later font');
    expect(renderPage(restored, 0, { scale: 2 })).toEqual(originalPixels);
    expect(renderPage(restored, 1, { scale: 2 })).toEqual(laterPixels);
    restored.dispose();
    const conflicting = readCanonicalPdf(current),
      originalFont = fonts!.kind === 'dict' ? fonts!.pairs[0] : undefined,
      currentFonts = conflicting.object(fontNumber).value;
    if (!originalFont || currentFonts.kind !== 'dict') throw Error('font mapping');
    const laterFont = currentFonts.pairs.find((p) => p.key !== originalFont.key);
    if (!laterFont) throw Error('later font mapping');
    set(currentFonts, originalFont.key.slice(1), laterFont.value);
    await expect(
      restorePageSequenceInverse(new AgentSnapshotWriter(conflicting).save(), prepared.snapshot),
    ).rejects.toThrow(/resource mapping/);
  },
);
