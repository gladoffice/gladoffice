// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import './helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { createBlankDocument } from '@/engine/pdfium/create';
import { getPageBoxes, insertBlankPage, rotatePages } from '@/engine/pdfium/pages';
import { objectBounds } from '@/engine/pdfium/objects';
import { ANNOT, createAnnotation, readAnnotation } from '@/engine/pdfium/annots';
import { readUtf16, withUtf16 } from '@/engine/pdfium/memory';
import {
  preparePageGeometryInverse,
  restorePageGeometryInverse,
} from '@/engine/pdfdoc/page-tools-geometry-inverse';

function rectangle(doc: PdfDocument, x: number, y: number, color: number, at?: number): number {
  const { m } = doc,
    page = doc.page(0),
    object = m.FPDFPageObj_CreateNewRect(x, y, 40, 20);
  m.FPDFPageObj_SetFillColor(object, color, 0, 255 - color, 160);
  m.FPDFPath_SetDrawMode(object, 1, false);
  if (at === undefined) m.FPDFPage_InsertObject(page, object);
  else expect(m.FPDFPage_InsertObjectAtIndex(page, object, at)).toBe(true);
  expect(m.FPDFPage_GenerateContent(page)).toBe(true);
  return object;
}
async function source(): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await createBlankDocument(1, { width: 200, height: 100 }));
  try {
    rectangle(doc, 30, 40, 255);
    return doc.save();
  } finally {
    doc.dispose();
  }
}

describe('PDF selective geometry inverse', () => {
  it('geometry inverse preserves later object slots, resources, annotations and rotation', async () => {
    const prepared = await preparePageGeometryInverse(await source(), { width: 400, height: 200 });
    const current = await PdfDocument.open(prepared.bytes);
    let latest: Uint8Array;
    try {
      rectangle(current, 120, 20, 0, 0);
      createAnnotation(current, 0, {
        subtype: ANNOT.TEXT,
        rect: { left: 10, bottom: 10, right: 20, top: 20 },
        contents: 'Later note',
      });
      rotatePages(current, [0], 1);
      insertBlankPage(current, 1, { width: 71, height: 93 });
      latest = current.save();
    } finally {
      current.dispose();
    }
    const restored = await PdfDocument.open(
      await restorePageGeometryInverse(latest, prepared.snapshot),
    );
    try {
      expect(restored.allPageInfos()).toEqual([
        { index: 0, width: 100, height: 200, rotation: 1 },
        { index: 1, width: 71, height: 93, rotation: 0 },
      ]);
      expect(restored.m.FPDFPage_CountObjects(restored.page(0))).toBe(2);
      expect(objectBounds(restored, restored.m.FPDFPage_GetObject(restored.page(0), 0))).toEqual({
        left: 120,
        bottom: 20,
        right: 160,
        top: 40,
      });
      expect(objectBounds(restored, restored.m.FPDFPage_GetObject(restored.page(0), 1))).toEqual({
        left: 30,
        bottom: 40,
        right: 70,
        top: 60,
      });
      expect(readAnnotation(restored, 0, 0).contents).toBe('Later note');
    } finally {
      restored.dispose();
    }
  });
  it('geometry inverse restores changed annotation geometry and default appearance only', async () => {
    const doc = await PdfDocument.open(await source());
    const rect = { left: 10, bottom: 20, right: 90, top: 40 };
    let original: Uint8Array;
    try {
      createAnnotation(doc, 0, {
        subtype: ANNOT.FREETEXT,
        rect,
        contents: 'Original',
        fontSize: 12,
      });
      original = doc.save();
    } finally {
      doc.dispose();
    }
    const prepared = await preparePageGeometryInverse(original, { width: 400, height: 200 });
    const current = await PdfDocument.open(prepared.bytes);
    let latest: Uint8Array;
    try {
      const annot = current.m.FPDFPage_GetAnnot(current.page(0), 0);
      withUtf16(current.m, 'Later subject', (p) =>
        current.m.FPDFAnnot_SetStringValue(annot, 'Subj', p),
      );
      current.m.FPDFPage_CloseAnnot(annot);
      latest = current.save();
    } finally {
      current.dispose();
    }
    const restored = await PdfDocument.open(
      await restorePageGeometryInverse(latest, prepared.snapshot),
    );
    try {
      expect(readAnnotation(restored, 0, 0)).toMatchObject({
        rect,
        fontSize: 12,
        contents: 'Original',
      });
      const annot = restored.m.FPDFPage_GetAnnot(restored.page(0), 0);
      expect(
        readUtf16(restored.m, (p, n) => restored.m.FPDFAnnot_GetStringValue(annot, 'Subj', p, n)),
      ).toBe('Later subject');
      restored.m.FPDFPage_CloseAnnot(annot);
    } finally {
      restored.dispose();
    }
  });
  it('geometry inverse rejects edited or ambiguous original objects before returning bytes', async () => {
    const prepared = await preparePageGeometryInverse(await source(), { width: 400, height: 200 });
    const current = await PdfDocument.open(prepared.bytes);
    try {
      current.m.FPDFPageObj_SetFillColor(
        current.m.FPDFPage_GetObject(current.page(0), 0),
        0,
        255,
        0,
        255,
      );
      current.m.FPDFPage_GenerateContent(current.page(0));
      const latest = current.save();
      await expect(restorePageGeometryInverse(latest, prepared.snapshot)).rejects.toThrow();
      expect(current.save()).toEqual(latest);
    } finally {
      current.dispose();
    }
  });
  it('geometry inverse composes repeated scales without losing later manual work', async () => {
    const first = await preparePageGeometryInverse(await source(), { width: 400, height: 200 });
    const second = await preparePageGeometryInverse(first.bytes, { width: 600, height: 300 });
    const current = await PdfDocument.open(second.bytes);
    let latest: Uint8Array;
    try {
      rectangle(current, 140, 15, 0);
      latest = current.save();
    } finally {
      current.dispose();
    }
    const restored = await PdfDocument.open(
      await restorePageGeometryInverse(
        await restorePageGeometryInverse(latest, second.snapshot),
        first.snapshot,
      ),
    );
    try {
      expect(getPageBoxes(restored, 0).media).toEqual({ left: 0, bottom: 0, right: 200, top: 100 });
      expect(objectBounds(restored, restored.m.FPDFPage_GetObject(restored.page(0), 1))).toEqual({
        left: 140,
        bottom: 15,
        right: 180,
        top: 35,
      });
    } finally {
      restored.dispose();
    }
  });
});

function complexFixture(): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [20 30 220 130] /CropBox [20 30 220 130] /Rotate 3 /Resources << /ExtGState << /Fade << /ca .4 /CA .7 /BM /Multiply >> >> /Font << /F1 5 0 R >> /XObject << /Image 6 0 R /Nested 8 0 R >> >> /Contents 4 0 R >>',
    'q 25 35 50 35 re W n /Fade gs 1 0 0 rg 20 30 100 60 re f Q BT /F1 12 Tf 90 100 Td (Original text) Tj ET q 30 0 0 30 150 40 cm /Image Do Q q 1 0 0 1 90 35 cm /Nested Do Q',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask 7 0 R >>\nstream\n\xff\x00\x00\nendstream',
    '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 >>\nstream\n\x80\nendstream',
    '<< /Type /XObject /Subtype /Form /BBox [0 0 45 40] /Resources << /ExtGState << /Fade << /ca .6 >> >> /XObject << /Image 6 0 R >> >> >>\nstream\nq 0 0 30 25 re W n /Fade gs 0 0 1 rg 0 0 40 40 re f Q q 10 0 0 10 32 0 cm /Image Do Q\nendstream',
  ];
  objects[3] = `<< /Length ${objects[3].length} >>\nstream\n${objects[3]}\nendstream`;
  for (const index of [5, 6, 7]) {
    const content = objects[index].split('\nstream\n')[1].split('\nendstream')[0];
    objects[index] = objects[index].replace('>>\nstream', `/Length ${content.length} >>\nstream`);
  }
  let text = '%PDF-1.7\n';
  const offsets = [0];
  for (const [index, body] of objects.entries()) {
    offsets.push(text.length);
    text += `${index + 1} 0 obj\n${body}\nendobj\n`;
  }
  const at = text.length;
  text += `xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((n) => `${String(n).padStart(10, '0')} 00000 n \n`)
    .join('')}trailer\n<< /Root 1 0 R /Size ${offsets.length} >>\nstartxref\n${at}\n%%EOF\n`;
  return Uint8Array.from(text, (ch) => ch.charCodeAt(0));
}

it('geometry inverse restores native clips, transparency and object geometry after save and reopen', async () => {
  const original = await PdfDocument.open(complexFixture());
  let bytes: Uint8Array;
  try {
    bytes = original.save();
  } finally {
    original.dispose();
  }
  const baseline = await PdfDocument.open(bytes);
  const prepared = await preparePageGeometryInverse(bytes, { width: 600, height: 300 });
  const restored = await PdfDocument.open(
    await restorePageGeometryInverse(prepared.bytes, prepared.snapshot),
  );
  try {
    const { renderPage } = await import('@/engine/pdfium/render');
    const { extractPageText } = await import('@/engine/pdfium/text');
    expect(renderPage(restored, 0, { scale: 2 })).toEqual(renderPage(baseline, 0, { scale: 2 }));
    expect(extractPageText(restored, 0)).toBe('Original text');
    expect(
      Array.from({ length: 4 }, (_, i) =>
        restored.m.FPDFPageObj_GetType(restored.m.FPDFPage_GetObject(restored.page(0), i)),
      ),
    ).toEqual([2, 1, 3, 5]);
    expect(restored.m.FPDFPage_CountObjects(restored.page(0))).toBe(4);
  } finally {
    baseline.dispose();
    restored.dispose();
  }
});

it.each(['box', 'annotation', 'duplicate mark', 'missing object'])(
  'geometry inverse rejects changed boxes and annotation geometry before returning bytes (%s)',
  async (kind) => {
    const original = await PdfDocument.open(await source());
    let bytes: Uint8Array;
    try {
      createAnnotation(original, 0, {
        subtype: ANNOT.FREETEXT,
        rect: { left: 10, bottom: 20, right: 90, top: 40 },
        fontSize: 12,
        contents: 'Original',
      });
      bytes = original.save();
    } finally {
      original.dispose();
    }
    const prepared = await preparePageGeometryInverse(bytes, { width: 400, height: 200 });
    const current = await PdfDocument.open(prepared.bytes);
    try {
      if (kind === 'box') current.m.FPDFPage_SetCropBox(current.page(0), 10, 10, 100, 100);
      if (kind === 'annotation') {
        const annot = current.m.FPDFPage_GetAnnot(current.page(0), 0);
        withUtf16(current.m, '/Helvetica 99 Tf 0 g', (p) =>
          current.m.FPDFAnnot_SetStringValue(annot, 'DA', p),
        );
        current.m.FPDFPage_CloseAnnot(annot);
      }
      if (kind === 'duplicate mark') {
        const object = rectangle(current, 100, 10, 0);
        current.m.FPDFPageObj_AddMark(object, prepared.snapshot.pages[0].objects[0].id);
        current.m.FPDFPage_GenerateContent(current.page(0));
      }
      if (kind === 'missing object') {
        const object = current.m.FPDFPage_GetObject(current.page(0), 0);
        current.m.FPDFPage_RemoveObject(current.page(0), object);
        current.m.FPDFPageObj_Destroy(object);
        current.m.FPDFPage_GenerateContent(current.page(0));
      }
      const latest = current.save();
      await expect(restorePageGeometryInverse(latest, prepared.snapshot)).rejects.toThrow();
      expect(current.save()).toEqual(latest);
    } finally {
      current.dispose();
    }
  },
);

it('geometry inverse restores widgets, ink, line, quads and link geometry without cloning relationships', async () => {
  const { createField, FIELD, readFields } = await import('@/engine/pdfium/forms');
  const { addLink, readLinks } = await import('@/engine/pdfium/links');
  const doc = await PdfDocument.open(await source());
  const rect = { left: 10, bottom: 20, right: 90, top: 40 };
  let bytes: Uint8Array;
  try {
    createField(doc, 0, { type: FIELD.TEXTFIELD, name: 'Name', value: 'Ada', rect, fontSize: 12 });
    createAnnotation(doc, 0, { subtype: ANNOT.HIGHLIGHT, quads: [rect] });
    createAnnotation(doc, 0, {
      subtype: ANNOT.INK,
      paths: [
        [
          { x: 30, y: 40 },
          { x: 60, y: 70 },
        ],
      ],
    });
    createAnnotation(doc, 0, {
      subtype: ANNOT.LINE,
      start: { x: 20, y: 25 },
      end: { x: 50, y: 55 },
      strokeWidth: 3,
    });
    createAnnotation(doc, 0, {
      subtype: ANNOT.POLYGON,
      vertices: [
        { x: 30, y: 40 },
        { x: 50, y: 40 },
        { x: 40, y: 60 },
      ],
    });
    addLink(doc, 0, rect, { pageIndex: 0 });
    bytes = doc.save();
  } finally {
    doc.dispose();
  }
  const baseline = await PdfDocument.open(bytes);
  const prepared = await preparePageGeometryInverse(bytes, { width: 500, height: 250 });
  const restored = await PdfDocument.open(
    await restorePageGeometryInverse(prepared.bytes, prepared.snapshot),
  );
  try {
    expect(readFields(restored, 0)).toEqual(readFields(baseline, 0));
    expect(readLinks(restored, 0)).toEqual(readLinks(baseline, 0));
    for (let i = 0; i < restored.m.FPDFPage_GetAnnotCount(restored.page(0)); i++)
      expect(readAnnotation(restored, 0, i)).toEqual(readAnnotation(baseline, 0, i));
  } finally {
    baseline.dispose();
    restored.dispose();
  }
});

it('geometry inverse rejects signed input before staging marks or invalidating its signature', async () => {
  const { createSelfSignedId, signDocument, verifySignatures } = await import('@/engine/sign');
  const { id } = await createSelfSignedId({
    name: 'Geometry test',
    email: 'geometry@example.test',
    password: 'test',
    days: 1,
  });
  const signed = await signDocument(await source(), { id, pageIndex: 0 });
  const exact = signed.slice();
  await expect(preparePageGeometryInverse(signed, { width: 400, height: 200 })).rejects.toThrow(
    'Signed',
  );
  expect(signed).toEqual(exact);
  const document = await PdfDocument.open(signed);
  try {
    expect(verifySignatures(document, signed)[0].intact).toBe(true);
  } finally {
    document.dispose();
  }
});

it('geometry inverse locates original pages after later reordering and preserves later text resources', async () => {
  const { reorderPages } = await import('@/engine/pdfdoc/reorder');
  const { extractPageText } = await import('@/engine/pdfium/text');
  const prepared = await preparePageGeometryInverse(await source(), { width: 400, height: 200 });
  const current = await PdfDocument.open(prepared.bytes);
  let bytes: Uint8Array;
  try {
    const { m } = current;
    const font = m.FPDFText_LoadStandardFont(current.handle, 'Courier-Bold');
    const text = m.FPDFPageObj_CreateTextObj(current.handle, font, 11);
    withUtf16(m, 'Later manual text', (p) => m.FPDFText_SetText(text, p));
    m.FPDFPageObj_Transform(text, 1, 0, 0, 1, 15, 12);
    m.FPDFPage_InsertObject(current.page(0), text);
    m.FPDFPage_GenerateContent(current.page(0));
    insertBlankPage(current, 1, { width: 71, height: 93 });
    bytes = await reorderPages(current.save(), [1, 0]);
  } finally {
    current.dispose();
  }
  const restored = await PdfDocument.open(
    await restorePageGeometryInverse(bytes, prepared.snapshot),
  );
  try {
    expect(restored.pageInfo(0)).toMatchObject({ width: 71, height: 93 });
    expect(restored.pageInfo(1)).toMatchObject({ width: 200, height: 100 });
    expect(extractPageText(restored, 1)).toBe('Later manual text');
    expect(objectBounds(restored, restored.m.FPDFPage_GetObject(restored.page(1), 0))).toEqual({
      left: 30,
      bottom: 40,
      right: 70,
      top: 60,
    });
  } finally {
    restored.dispose();
  }
});

it('geometry undo preserves later technical anchors for another tool inverse', async () => {
  const prepared = await preparePageGeometryInverse(await source(), { width: 400, height: 200 });
  const current = await PdfDocument.open(prepared.bytes);
  const mark = 'GladOfficeDecorationAnchor-v1-01234567-89ab-cdef-0123-456789abcdef';
  let bytes: Uint8Array;
  try {
    current.m.FPDFPageObj_AddMark(current.m.FPDFPage_GetObject(current.page(0), 0), mark);
    current.m.FPDFPage_GenerateContent(current.page(0));
    bytes = current.save();
  } finally {
    current.dispose();
  }
  const restored = await PdfDocument.open(
    await restorePageGeometryInverse(bytes, prepared.snapshot),
  );
  try {
    const { snapshotNativePageObject } = await import('@/engine/pdfdoc/agent-object-snapshots');
    expect((await snapshotNativePageObject(restored, 0, 0)).content).toContain(mark);
    expect(objectBounds(restored, restored.m.FPDFPage_GetObject(restored.page(0), 0))).toEqual({
      left: 30,
      bottom: 40,
      right: 70,
      top: 60,
    });
  } finally {
    restored.dispose();
  }
});
