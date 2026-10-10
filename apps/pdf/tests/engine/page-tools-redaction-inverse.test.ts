// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { makeFixture } from './helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { searchPage } from '@/engine/pdfium/textsel';
import { encryptDocument, isEncrypted } from '@/engine/pdfium/security';
import { createSelfSignedId, signDocument, verifySignatures } from '@/engine/sign';
import { readUtf16 } from '@/engine/pdfium/memory';
import { extractPageText, withTextPage } from '@/engine/pdfium/text';
import { renderPage } from '@/engine/pdfium/render';
import {
  createRectObject,
  createTextObjects,
  insertObject,
  generateContent,
} from '@/engine/pdfium/objects';
import { markDecorationAnchor, decorationObjectAnchors } from '@/engine/pdfium/decoration-groups';
import { FIELD, createField, readFields } from '@/engine/pdfium/forms';
import { buildClassicPdf } from './text/pdfFixtures';
import { ANNOT, createAnnotation, readAnnotations, addReply } from '@/engine/pdfium/annots';
import {
  prepareRedactionInverse,
  restoreRedactionInverse,
} from '@/engine/pdfdoc/page-tools-redaction-inverse';
async function source() {
  const bytes = await makeFixture('text');
  const doc = await PdfDocument.open(bytes);
  const quads = searchPage(doc, 0, 'True')[0]!.rects;
  doc.dispose();
  return { bytes, target: { pageIndex: 0, quads } };
}
function later(doc: PdfDocument) {
  insertObject(
    doc,
    0,
    createRectObject(doc, 20, 50, 100, 30, { fill: { r: 40, g: 70, b: 110, a: 200 } }),
  );
  generateContent(doc, 0);
  createAnnotation(doc, 0, {
    subtype: ANNOT.TEXT,
    rect: { left: 300, bottom: 30, right: 320, top: 50 },
    contents: 'Later manual note',
    name: 'manual-note',
  });
}
it('selectively restores true removed content with exact saved pixels while preserving later objects and notes', async () => {
  const input = await source();
  const result = await prepareRedactionInverse(input.bytes, input.target);
  const current = await PdfDocument.open(result.bytes);
  expect(extractPageText(current, 0)).not.toContain('True');
  later(current);
  const restored = await PdfDocument.open(
    await restoreRedactionInverse(current.save(), result.snapshot),
  );
  const expected = await PdfDocument.open(input.bytes);
  later(expected);
  expect(extractPageText(restored, 0)).toContain('Hello GladOffice PDF');
  expect(readAnnotations(restored, 0)).toEqual(readAnnotations(expected, 0));
  expect(
    Buffer.compare(
      Buffer.from(renderPage(restored, 0, { scale: 0.5 }).data),
      Buffer.from(renderPage(expected, 0, { scale: 0.5 }).data),
    ),
  ).toBe(0);
  current.dispose();
  restored.dispose();
  expected.dispose();
});
it('rejects an edited post-redaction fragment without changing current bytes', async () => {
  const input = await source();
  const result = await prepareRedactionInverse(input.bytes, input.target);
  const current = await PdfDocument.open(result.bytes);
  const page = current.page(0);
  current.m.FPDFPageObj_SetFillColor(current.m.FPDFPage_GetObject(page, 0), 255, 0, 0, 255);
  generateContent(current, 0);
  const bytes = current.save();
  await expect(restoreRedactionInverse(bytes, result.snapshot)).rejects.toThrow();
  expect(current.save()).toEqual(bytes);
  current.dispose();
});

function recolorSibling(doc: PdfDocument) {
  withTextPage(doc, 0, (tp) => {
    const page = doc.page(0);
    for (let i = 0; i < doc.m.FPDFPage_CountObjects(page); i++) {
      const object = doc.m.FPDFPage_GetObject(page, i);
      if (doc.m.FPDFPageObj_GetType(object) !== 1) continue;
      if (
        readUtf16(doc.m, (ptr, len) => doc.m.FPDFTextObj_GetText(object, tp, ptr, len)) ===
        'Unrelated sibling'
      )
        doc.m.FPDFPageObj_SetFillColor(object, 0, 20, 255, 255);
    }
  });
  generateContent(doc, 0);
}
it('preserves a later manual edit to an original unaffected sibling rather than claiming the whole page', async () => {
  const input = await source();
  const original = await PdfDocument.open(input.bytes);
  for (const object of createTextObjects(
    original,
    'Unrelated sibling',
    { font: 'Helvetica', size: 20, color: { r: 0, g: 0, b: 0, a: 255 } },
    { x: 72, y: 500, anchor: 'left' },
  ))
    insertObject(original, 0, object);
  generateContent(original, 0);
  const result = await prepareRedactionInverse(original.save(), input.target);
  const current = await PdfDocument.open(result.bytes);
  recolorSibling(current);
  const restored = await PdfDocument.open(
    await restoreRedactionInverse(current.save(), result.snapshot),
  );
  recolorSibling(original);
  expect(
    Buffer.compare(
      Buffer.from(renderPage(restored, 0, { scale: 0.5 }).data),
      Buffer.from(renderPage(original, 0, { scale: 0.5 }).data),
    ),
  ).toBe(0);
  expect(extractPageText(restored, 0)).toContain('True');
  current.dispose();
  original.dispose();
  restored.dispose();
});

it('restores repeated independent redactions in reverse order without erasing the earlier receipt identity', async () => {
  const input = await source();
  const original = await PdfDocument.open(input.bytes);
  for (const object of createTextObjects(
    original,
    'Unrelated sibling',
    { font: 'Helvetica', size: 20, color: { r: 0, g: 0, b: 0, a: 255 } },
    { x: 72, y: 500, anchor: 'left' },
  ))
    insertObject(original, 0, object);
  generateContent(original, 0);
  const first = await prepareRedactionInverse(original.save(), input.target);
  const interim = await PdfDocument.open(first.bytes);
  const nextTarget = { pageIndex: 0, quads: searchPage(interim, 0, 'sibling')[0]!.rects };
  interim.dispose();
  const second = await prepareRedactionInverse(first.bytes, nextTarget);
  const current = await PdfDocument.open(second.bytes);
  later(current);
  const afterSecond = await restoreRedactionInverse(current.save(), second.snapshot);
  const restored = await PdfDocument.open(
    await restoreRedactionInverse(afterSecond, first.snapshot),
  );
  later(original);
  expect(
    Buffer.compare(
      Buffer.from(renderPage(restored, 0, { scale: 0.5 }).data),
      Buffer.from(renderPage(original, 0, { scale: 0.5 }).data),
    ),
  ).toBe(0);
  expect(extractPageText(restored, 0)).toContain('Unrelated sibling');
  current.dispose();
  original.dispose();
  restored.dispose();
});
it('rejects reordered changed fragments before restoring any content', async () => {
  const input = await source();
  const original = await PdfDocument.open(input.bytes);
  insertObject(
    original,
    0,
    createRectObject(original, 10, 10, 20, 20, { fill: { r: 20, g: 30, b: 40, a: 255 } }),
  );
  generateContent(original, 0);
  const result = await prepareRedactionInverse(original.save(), input.target);
  original.dispose();
  const current = await PdfDocument.open(result.bytes);
  expect(current.m.FPDFPage_CountObjects(current.page(0))).toBeGreaterThan(1);
  const page = current.page(0),
    object = current.m.FPDFPage_GetObject(page, current.m.FPDFPage_CountObjects(page) - 1);
  expect(current.m.FPDFPage_RemoveObject(page, object)).toBeTruthy();
  expect(current.m.FPDFPage_InsertObjectAtIndex(page, object, 0)).toBeTruthy();
  generateContent(current, 0);
  const bytes = current.save();
  await expect(restoreRedactionInverse(bytes, result.snapshot)).rejects.toThrow();
  expect(current.save()).toEqual(bytes);
  current.dispose();
});

it('restores the actually removed sensitive annotation graph while retaining a later manual note', async () => {
  const input = await source();
  const doc = await PdfDocument.open(input.bytes);
  createAnnotation(doc, 0, {
    subtype: ANNOT.TEXT,
    rect: { left: 300, bottom: 30, right: 320, top: 50 },
    contents: 'True is sensitive',
    name: 'sensitive-note',
  });
  const bytes = doc.save();
  const result = await prepareRedactionInverse(bytes, input.target);
  const removed = await PdfDocument.open(result.bytes);
  expect(readAnnotations(removed, 0)).toEqual([]);
  later(removed);
  const restored = await PdfDocument.open(
    await restoreRedactionInverse(removed.save(), result.snapshot),
  );
  expect(readAnnotations(restored, 0).map((item) => item.contents)).toEqual([
    'True is sensitive',
    'Later manual note',
  ]);
  restored.dispose();
  removed.dispose();
  expect(doc.save()).toEqual(bytes);
  expect(readAnnotations(doc, 0)[0]?.contents).toBe('True is sensitive');
  doc.dispose();
});
it('fails before producing bytes when source authority expires during a native snapshot await', async () => {
  const input = await source();
  let assertions = 0;
  const check = () => {
    if (++assertions === 2) throw new Error('source changed');
  };
  await expect(
    prepareRedactionInverse(input.bytes, input.target, undefined, check),
  ).rejects.toThrow('source changed');
  const result = await prepareRedactionInverse(input.bytes, input.target);
  assertions = 0;
  await expect(
    restoreRedactionInverse(result.bytes, result.snapshot, undefined, check),
  ).rejects.toThrow('source changed');
});

it('refuses encrypted and signed inputs without altering their protection or original bytes', async () => {
  const input = await source();
  const doc = await PdfDocument.open(input.bytes);
  encryptDocument(doc, { userPassword: 'user-secret', ownerPassword: 'owner-secret' });
  const encrypted = doc.save();
  await expect(prepareRedactionInverse(encrypted, input.target, 'user-secret')).rejects.toThrow(
    /encrypted/,
  );
  const reopened = await PdfDocument.open(encrypted, 'user-secret');
  expect(isEncrypted(reopened)).toBe(true);
  reopened.dispose();
  doc.dispose();
  const { id } = await createSelfSignedId({ name: 'Redaction Test', password: 'test', days: 1 });
  const signedBytes = await signDocument(input.bytes, { id, pageIndex: 0 });
  const before = signedBytes.slice();
  await expect(prepareRedactionInverse(signedBytes, input.target)).rejects.toThrow(/Signed/);
  expect(signedBytes).toEqual(before);
  const signed = await PdfDocument.open(signedBytes);
  expect(verifySignatures(signed, signedBytes)[0]?.intact).toBe(true);
  signed.dispose();
});

it('preserves an unambiguous later technical anchor on the restored native family', async () => {
  const input = await source();
  const result = await prepareRedactionInverse(input.bytes, input.target);
  const current = await PdfDocument.open(result.bytes);
  const anchor = markDecorationAnchor(current, current.m.FPDFPage_GetObject(current.page(0), 0));
  generateContent(current, 0);
  const restored = await PdfDocument.open(
    await restoreRedactionInverse(current.save(), result.snapshot),
  );
  const anchors = Array.from(
    { length: restored.m.FPDFPage_CountObjects(restored.page(0)) },
    (_, i) => decorationObjectAnchors(restored, restored.m.FPDFPage_GetObject(restored.page(0), i)),
  ).flat();
  expect(anchors).toContain(anchor);
  expect(extractPageText(restored, 0)).toContain('Hello GladOffice PDF');
  current.dispose();
  restored.dispose();
});

it('restores successive redactions of the same original text object in reverse receipt order', async () => {
  const input = await source();
  const first = await prepareRedactionInverse(input.bytes, input.target);
  const interim = await PdfDocument.open(first.bytes);
  const target = { pageIndex: 0, quads: searchPage(interim, 0, 'Hello')[0]!.rects };
  interim.dispose();
  const second = await prepareRedactionInverse(first.bytes, target);
  const restored = await PdfDocument.open(
    await restoreRedactionInverse(
      await restoreRedactionInverse(second.bytes, second.snapshot),
      first.snapshot,
    ),
  );
  const expected = await PdfDocument.open(input.bytes);
  expect(extractPageText(restored, 0)).toContain('Hello GladOffice PDF');
  expect(
    Buffer.compare(
      Buffer.from(renderPage(restored, 0, { scale: 0.5 }).data),
      Buffer.from(renderPage(expected, 0, { scale: 0.5 }).data),
    ),
  ).toBe(0);
  restored.dispose();
  expected.dispose();
});
it('restores true text removal while preserving overlapping translucent path resources', async () => {
  const original = await PdfDocument.open(await makeFixture('text'));
  insertObject(
    original,
    0,
    createRectObject(original, 50, 680, 300, 60, { fill: { r: 180, g: 70, b: 20, a: 120 } }),
  );
  generateContent(original, 0);
  const result = await prepareRedactionInverse(original.save(), {
    pageIndex: 0,
    quads: searchPage(original, 0, 'True')[0]!.rects,
  });
  const current = await PdfDocument.open(result.bytes);
  expect(
    Buffer.compare(
      Buffer.from(renderPage(current, 0, { scale: 0.5 }).data),
      Buffer.from(renderPage(original, 0, { scale: 0.5 }).data),
    ),
  ).not.toBe(0);
  later(current);
  const restored = await PdfDocument.open(
    await restoreRedactionInverse(current.save(), result.snapshot),
  );
  later(original);
  expect(
    Buffer.compare(
      Buffer.from(renderPage(restored, 0, { scale: 0.5 }).data),
      Buffer.from(renderPage(original, 0, { scale: 0.5 }).data),
    ),
  ).toBe(0);
  current.dispose();
  restored.dispose();
  original.dispose();
});
it.each(['malformed', 'duplicate'])(
  'refuses %s reserved identity marks before returning modified bytes',
  async (kind) => {
    const input = await source();
    const doc = await PdfDocument.open(input.bytes);
    const object = doc.m.FPDFPage_GetObject(doc.page(0), 0);
    if (kind === 'malformed')
      doc.m.FPDFPageObj_AddMark(object, 'GladOfficeRedactionResult-v1-invalid');
    else {
      doc.m.FPDFPageObj_AddMark(object, `GladOfficeRedactionResult-v1-${crypto.randomUUID()}`);
      doc.m.FPDFPageObj_AddMark(object, `GladOfficeRedactionResult-v1-${crypto.randomUUID()}`);
    }
    generateContent(doc, 0);
    const bytes = doc.save();
    await expect(prepareRedactionInverse(bytes, input.target)).rejects.toThrow(/identity/);
    expect(doc.save()).toEqual(bytes);
    doc.dispose();
  },
);

it('rejects a no-effect native redaction rather than returning a false mutation receipt', async () => {
  const original = await PdfDocument.open(await makeFixture('rect'));
  const bytes = original.save();
  await expect(
    prepareRedactionInverse(bytes, {
      pageIndex: 0,
      quads: [{ left: 120, bottom: 110, right: 150, top: 130 }],
    }),
  ).rejects.toThrow(/did not remove/);
  expect(original.save()).toEqual(bytes);
  original.dispose();
});

it('undoes an earlier independent redaction while preserving the later redaction and its future undo identity', async () => {
  const input = await source();
  const original = await PdfDocument.open(input.bytes);
  for (const object of createTextObjects(
    original,
    'Unrelated sibling',
    { font: 'Helvetica', size: 20, color: { r: 0, g: 0, b: 0, a: 255 } },
    { x: 72, y: 500, anchor: 'left' },
  ))
    insertObject(original, 0, object);
  generateContent(original, 0);
  const first = await prepareRedactionInverse(original.save(), input.target);
  const interim = await PdfDocument.open(first.bytes);
  const target = { pageIndex: 0, quads: searchPage(interim, 0, 'sibling')[0]!.rects };
  interim.dispose();
  const second = await prepareRedactionInverse(first.bytes, target);
  const afterFirst = await restoreRedactionInverse(second.bytes, first.snapshot);
  const partial = await PdfDocument.open(afterFirst);
  expect(extractPageText(partial, 0)).toContain('Hello GladOffice PDF');
  expect(extractPageText(partial, 0)).not.toContain('sibling');
  partial.dispose();
  const restored = await PdfDocument.open(
    await restoreRedactionInverse(afterFirst, second.snapshot),
  );
  expect(
    Buffer.compare(
      Buffer.from(renderPage(restored, 0, { scale: 0.5 }).data),
      Buffer.from(renderPage(original, 0, { scale: 0.5 }).data),
    ),
  ).toBe(0);
  original.dispose();
  restored.dispose();
});

it('restores removed nested comment threads while preserving a later unrelated reply', async () => {
  const input = await source();
  const doc = await PdfDocument.open(input.bytes);
  const parent = createAnnotation(doc, 0, {
    subtype: ANNOT.TEXT,
    rect: { left: 300, bottom: 30, right: 320, top: 50 },
    contents: 'True is sensitive',
    name: 'sensitive-parent',
  });
  const reply = addReply(doc, 0, parent, 'Removed reply');
  addReply(doc, 0, reply, 'Removed nested reply');
  createAnnotation(doc, 0, {
    subtype: ANNOT.TEXT,
    rect: { left: 350, bottom: 30, right: 370, top: 50 },
    contents: 'Unrelated discussion',
    name: 'unrelated-parent',
  });
  const before = readAnnotations(doc, 0).map(({ index: _index, ...item }) => item);
  const result = await prepareRedactionInverse(doc.save(), { ...input.target, text: 'True' });
  const current = await PdfDocument.open(result.bytes);
  expect(readAnnotations(current, 0).map((item) => item.contents)).toEqual([
    'Unrelated discussion',
  ]);
  addReply(current, 0, 0, 'Later unrelated reply');
  const restored = await PdfDocument.open(
    await restoreRedactionInverse(current.save(), result.snapshot),
  );
  expect(
    readAnnotations(restored, 0)
      .slice(0, before.length)
      .map(({ index: _index, ...item }) => item),
  ).toEqual(before);
  expect(readAnnotations(restored, 0).at(-1)?.contents).toBe('Later unrelated reply');
  doc.dispose();
  current.dispose();
  restored.dispose();
});
it('restores a shared field and widgets across pages without replacing a later independent field', async () => {
  const bytes = buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [5 0 R] >> >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>' },
      { num: 3, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [6 0 R] >>' },
      { num: 4, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [7 0 R] >>' },
      { num: 5, body: '<< /FT /Tx /T (Secret field) /V (True) /DV 8 0 R /Kids [6 0 R 7 0 R] >>' },
      { num: 6, body: '<< /Type /Annot /Subtype /Widget /Rect [50 400 200 430] /Parent 5 0 R >>' },
      { num: 7, body: '<< /Type /Annot /Subtype /Widget /Rect [50 400 200 430] /Parent 5 0 R >>' },
      { num: 8, body: '(True default)' },
    ],
    1,
  );
  const original = await PdfDocument.open(bytes);
  for (const object of createTextObjects(
    original,
    'Hello GladOffice PDF',
    { font: 'Helvetica', size: 24, color: { r: 0, g: 0, b: 0, a: 255 } },
    { x: 72, y: 700, anchor: 'left' },
  ))
    insertObject(original, 0, object);
  generateContent(original, 0);
  const target = { pageIndex: 0, quads: searchPage(original, 0, 'True')[0]!.rects, text: 'True' };
  const result = await prepareRedactionInverse(original.save(), target);
  const current = await PdfDocument.open(result.bytes);
  expect(readFields(current, 0)).toEqual([]);
  expect(readFields(current, 1)).toEqual([]);
  createField(current, 1, {
    type: FIELD.TEXTFIELD,
    name: 'Later field',
    value: 'Later value',
    rect: { left: 50, bottom: 100, right: 200, top: 130 },
  });
  const restored = await PdfDocument.open(
    await restoreRedactionInverse(current.save(), result.snapshot),
  );
  expect(readFields(restored, 0)).toEqual([
    expect.objectContaining({ name: 'Secret field', value: 'True' }),
  ]);
  expect(readFields(restored, 1)).toEqual([
    expect.objectContaining({ name: 'Secret field', value: 'True' }),
    expect.objectContaining({ name: 'Later field', value: 'Later value' }),
  ]);
  expect(extractPageText(restored, 0)).toContain('Hello GladOffice PDF');
  original.dispose();
  current.dispose();
  restored.dispose();
});
