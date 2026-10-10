// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { makeFixture } from './helpers/fixtures';
import { withAlloc, writeF32 } from '@/engine/pdfium/memory';
import { setFallbackFontSource } from '@/engine/text/config';
import { createSelfSignedId, signDocument, verifySignatures } from '@/engine/sign';
import { encryptDocument, isEncrypted } from '@/engine/pdfium/security';
import { PdfDocument } from '@/engine/pdfium/document';
import { addWatermark, addHeaderFooter } from '@/engine/pdfium/decorations';
import {
  readDecorationGroups,
  decorationObjectAnchors,
  markDecorationObject,
} from '@/engine/pdfium/decoration-groups';
import { extractPageText } from '@/engine/pdfium/text';
import { renderPage } from '@/engine/pdfium/render';
import { createRectObject, insertObject, generateContent } from '@/engine/pdfium/objects';
import {
  setCropBox,
  rotatePages,
  insertBlankPage,
  deletePages,
  importPages,
} from '@/engine/pdfium/pages';
import {
  removeDecorationWithSnapshot,
  restoreDecorationSnapshot,
  DecorationSnapshotConflict,
} from '@/engine/pdfdoc/decoration-snapshot';

async function source(behind = false) {
  const doc = await PdfDocument.open(await makeFixture('text'));
  await addWatermark(doc, {
    kind: 'text',
    text: 'RESTORE ME',
    opacity: 0.47,
    rotation: 31,
    position: 'center',
    pages: [0],
    behind,
  });
  return doc;
}
function laterObject(doc: PdfDocument) {
  insertObject(
    doc,
    0,
    createRectObject(doc, 60, 50, 80, 50, {
      fill: { r: 12, g: 42, b: 98, a: 127 },
    }),
  );
  generateContent(doc, 0);
}
it.each([false, true])(
  'restores exact saved native text/resources/opacity/order (behind=%s) with later content preserved',
  async (behind) => {
    const doc = await source(behind);
    const group = readDecorationGroups(doc)[0]!;
    const original = doc.save();
    const snapshot = await removeDecorationWithSnapshot(doc, group.id);
    expect(extractPageText(doc, 0)).not.toContain('RESTORE ME');
    laterObject(doc);
    const bytes = await restoreDecorationSnapshot(doc.save(), snapshot);
    const restored = await PdfDocument.open(bytes);
    const expected = await PdfDocument.open(original);
    laterObject(expected);
    const rendered = renderPage(restored, 0, { scale: 0.5 });
    expect(
      Buffer.compare(
        Buffer.from(rendered.data),
        Buffer.from(renderPage(expected, 0, { scale: 0.5 }).data),
      ),
    ).toBe(0);
    expect(readDecorationGroups(restored)).toEqual([group]);
    expect(extractPageText(restored, 0)).toContain('RESTORE ME');
    expect(restored.pageCount).toBe(1);
    restored.dispose();
    expected.dispose();
    doc.dispose();
  },
);
it('preserves later page rotation but rejects changed crop geometry without changing its input', async () => {
  const doc = await source();
  const snapshot = await removeDecorationWithSnapshot(doc, readDecorationGroups(doc)[0]!.id);
  rotatePages(doc, [0], 1);
  const restored = await PdfDocument.open(await restoreDecorationSnapshot(doc.save(), snapshot));
  expect(restored.pageInfo(0).rotation).toBe(1);
  restored.dispose();
  setCropBox(doc, [0], { left: 10, bottom: 10, right: 500, top: 700 });
  const bytes = doc.save();
  await expect(restoreDecorationSnapshot(bytes, snapshot)).rejects.toThrow(
    DecorationSnapshotConflict,
  );
  expect(doc.save()).toEqual(bytes);
  doc.dispose();
});

it.each(['removed anchor', 'duplicate anchor', 'changed order', 'restored group'])(
  'rejects %s before adoption',
  async (change) => {
    const doc = await source();
    laterObject(doc);
    const group = readDecorationGroups(doc)[0]!;
    const snapshot = await removeDecorationWithSnapshot(doc, group.id);
    const page = doc.page(0);
    const first = doc.m.FPDFPage_GetObject(page, 0);
    const second = doc.m.FPDFPage_GetObject(page, 1);
    if (change === 'removed anchor') {
      doc.m.FPDFPage_RemoveObject(page, first);
      doc.m.FPDFPageObj_Destroy(first);
    } else if (change === 'duplicate anchor') {
      const anchor = decorationObjectAnchors(doc, first)[0]!;
      doc.m.FPDFPageObj_AddMark(second, `GladOfficeDecorationAnchor-v1-${anchor}`);
    } else if (change === 'changed order') {
      doc.m.FPDFPage_RemoveObject(page, second);
      doc.m.FPDFPage_InsertObjectAtIndex(page, second, 0);
    } else markDecorationObject(doc, first, group);
    generateContent(doc, 0);
    const bytes = doc.save();
    await expect(restoreDecorationSnapshot(bytes, snapshot)).rejects.toThrow(
      DecorationSnapshotConflict,
    );
    expect(doc.save()).toEqual(bytes);
    doc.dispose();
  },
);

it.each(['embedded-font', 'image', 'clipped-text'])(
  'preserves exact %s resources after save/reopen restoration',
  async (kind) => {
    setFallbackFontSource({
      bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
    });
    let doc = await PdfDocument.open(await makeFixture('text'));
    await addWatermark(doc, {
      kind: kind === 'image' ? 'image' : 'text',
      text: kind === 'embedded-font' ? 'Привет мир' : 'RESTORE ME',
      image: {
        width: 2,
        height: 2,
        rgba: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 64, 0, 0, 0, 255]),
      },
      opacity: 0.47,
      rotation: 31,
      position: 'center',
      pages: [0],
    });
    if (kind === 'clipped-text') {
      withAlloc(doc.m, 40, (ptr) => {
        [1, 0, 0, 1, 0, 0, 0, 0, 298, 842].forEach((n, i) => writeF32(doc.m, ptr + i * 4, n));
        expect(doc.m.FPDFPage_TransFormWithClip(doc.page(0), ptr, ptr + 24)).toBe(true);
      });
      const saved = doc.save();
      doc.dispose();
      doc = await PdfDocument.open(saved);
    }
    const original = doc.save();
    const group = readDecorationGroups(doc)[0]!;
    const snapshot = await removeDecorationWithSnapshot(doc, group.id);
    laterObject(doc);
    const bytes = await restoreDecorationSnapshot(doc.save(), snapshot);
    const restored = await PdfDocument.open(bytes);
    const expected = await PdfDocument.open(original);
    laterObject(expected);
    expect(
      Buffer.compare(
        Buffer.from(renderPage(restored, 0, { scale: 0.4 }).data),
        Buffer.from(renderPage(expected, 0, { scale: 0.4 }).data),
      ),
    ).toBe(0);
    expect(isEncrypted(restored)).toBe(false);
    expect(readDecorationGroups(restored)).toEqual([group]);
    restored.dispose();
    expected.dispose();
    doc.dispose();
  },
);

it('refuses encrypted snapshot capture before mutation rather than dropping protection', async () => {
  const doc = await source();
  encryptDocument(doc, { userPassword: 'user-secret', ownerPassword: 'owner-secret' });
  const before = readDecorationGroups(doc);
  const marks = doc.m.FPDFPageObj_CountMarks(doc.m.FPDFPage_GetObject(doc.page(0), 0));
  await expect(removeDecorationWithSnapshot(doc, readDecorationGroups(doc)[0]!.id)).rejects.toThrow(
    DecorationSnapshotConflict,
  );
  expect(readDecorationGroups(doc)).toEqual(before);
  expect(doc.m.FPDFPageObj_CountMarks(doc.m.FPDFPage_GetObject(doc.page(0), 0))).toBe(marks);
  const encrypted = await PdfDocument.open(doc.save(), 'user-secret');
  expect(isEncrypted(encrypted)).toBe(true);
  encrypted.dispose();
  doc.dispose();
});

it('refuses signed snapshot capture while preserving its actual signature and bytes', async () => {
  const original = await source();
  const { id } = await createSelfSignedId({ name: 'Snapshot Test', password: 'test', days: 1 });
  const bytes = await signDocument(original.save(), { id, pageIndex: 0 });
  original.dispose();
  const signed = await PdfDocument.open(bytes);
  const group = readDecorationGroups(signed)[0]!;
  const before = bytes.slice();
  await expect(removeDecorationWithSnapshot(signed, group.id)).rejects.toThrow(
    DecorationSnapshotConflict,
  );
  expect(bytes).toEqual(before);
  expect(verifySignatures(signed, bytes)[0]?.intact).toBe(true);
  expect(readDecorationGroups(signed)).toEqual([group]);
  signed.dispose();
});

it('restores a multi-page header group around a later inserted page and keeps its content untouched', async () => {
  const doc = await PdfDocument.open(await makeFixture('two-pages'));
  await addHeaderFooter(doc, {
    header: { left: 'Header {page}' },
    footer: { right: 'Footer {page}' },
    margin: 30,
    style: { font: 'Helvetica', size: 11, color: { r: 40, g: 60, b: 90, a: 190 } },
    pages: [0, 1],
  });
  const group = readDecorationGroups(doc)[0]!;
  const snapshot = await removeDecorationWithSnapshot(doc, group.id);
  insertBlankPage(doc, 1, { width: 400, height: 500 });
  const marker = createRectObject(doc, 10, 20, 40, 30, { fill: { r: 200, g: 50, b: 10, a: 255 } });
  insertObject(doc, 1, marker);
  generateContent(doc, 1);
  const expectedNewPage = renderPage(doc, 1, { scale: 0.4 }).data;
  const restored = await PdfDocument.open(await restoreDecorationSnapshot(doc.save(), snapshot));
  expect(readDecorationGroups(restored)).toEqual([{ ...group, pages: [0, 2] }]);
  expect(extractPageText(restored, 0)).toContain('Header 1');
  expect(extractPageText(restored, 2)).toContain('Footer 2');
  expect(
    Buffer.compare(
      Buffer.from(renderPage(restored, 1, { scale: 0.4 }).data),
      Buffer.from(expectedNewPage),
    ),
  ).toBe(0);
  restored.dispose();
  doc.dispose();
});
it('restores interleaved native members in exact order while preserving later leading content', async () => {
  const doc = await PdfDocument.open(await makeFixture('text'));
  await addWatermark(doc, {
    kind: 'text',
    text: 'TILE',
    opacity: 0.4,
    rotation: 20,
    position: 'tile',
    pages: [0],
  });
  const between = createRectObject(doc, 170, 200, 210, 410, {
    fill: { r: 120, g: 15, b: 90, a: 160 },
  });
  insertObject(doc, 0, between, 4);
  generateContent(doc, 0);
  const original = doc.save();
  const snapshot = await removeDecorationWithSnapshot(doc, readDecorationGroups(doc)[0]!.id);
  const addFirst = (target: PdfDocument) => {
    insertObject(
      target,
      0,
      createRectObject(target, 20, 20, 500, 780, { fill: { r: 210, g: 240, b: 210, a: 255 } }),
      0,
    );
    generateContent(target, 0);
  };
  addFirst(doc);
  const restored = await PdfDocument.open(await restoreDecorationSnapshot(doc.save(), snapshot));
  const expected = await PdfDocument.open(original);
  addFirst(expected);
  expect(
    Buffer.compare(
      Buffer.from(renderPage(restored, 0, { scale: 0.3 }).data),
      Buffer.from(renderPage(expected, 0, { scale: 0.3 }).data),
    ),
  ).toBe(0);
  restored.dispose();
  expected.dispose();
  doc.dispose();
});
it('rejects a replaced original page rather than restoring its decoration into a clone', async () => {
  const doc = await source();
  const snapshot = await removeDecorationWithSnapshot(doc, readDecorationGroups(doc)[0]!.id);
  await importPages(doc, doc.save(), 1, [0]);
  deletePages(doc, [0]);
  const bytes = doc.save();
  await expect(restoreDecorationSnapshot(bytes, snapshot)).rejects.toThrow(
    DecorationSnapshotConflict,
  );
  expect(doc.save()).toEqual(bytes);
  doc.dispose();
});

it('rejects excessive snapshot work before touching any original native object', async () => {
  const doc = await source();
  const group = readDecorationGroups(doc)[0]!;
  for (let i = 0; i < 1024; i++) {
    const object = createRectObject(doc, i % 500, 20, 1, 1, { fill: { r: 0, g: 0, b: 0, a: 255 } });
    markDecorationObject(doc, object, group);
    insertObject(doc, 0, object);
  }
  generateContent(doc, 0);
  const bytes = doc.save();
  const original = doc.m.FPDFPage_GetObject(doc.page(0), 0);
  const marks = doc.m.FPDFPageObj_CountMarks(original);
  await expect(removeDecorationWithSnapshot(doc, group.id)).rejects.toThrow(/budget/);
  expect(doc.m.FPDFPageObj_CountMarks(original)).toBe(marks);
  expect(doc.save()).toEqual(bytes);
  doc.dispose();
});
