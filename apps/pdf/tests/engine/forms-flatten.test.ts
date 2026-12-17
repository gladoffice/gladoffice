// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  createField,
  FIELD,
  flattenForms,
  readFields,
  setFieldValue,
  updateField,
} from '@/engine/pdfium/forms';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { get, readCanonicalPdf } from '@/engine/pdfdoc/compact';
import { renderPage } from '@/engine/pdfium/render';
import { extractPageText } from '@/engine/pdfium/text';
import { makeFixture } from './helpers/fixtures';

async function reopen(doc: PdfDocument): Promise<PdfDocument> {
  const bytes = doc.save();
  doc.dispose();
  return PdfDocument.open(bytes);
}

it('flattened auto-size text fields keep their filled value after save and reopen', async () => {
  let doc = await PdfDocument.open(await makeFixture('blank'));
  const reopen = async () => {
    const bytes = doc.save();
    doc.dispose();
    doc = await PdfDocument.open(bytes);
  };
  try {
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      name: 'email',
      rect: { left: 72, bottom: 476, right: 300, top: 500 },
    });
    await reopen();
    setFieldValue(doc, 0, 0, 'ada@example.org');
    await reopen();
    expect(readFields(doc, 0)[0].value).toBe('ada@example.org');
    await flattenForms(doc);
    await reopen();
    expect(readFields(doc, 0)).toHaveLength(0);
    expect(extractPageText(doc, 0)).toContain('ada@example.org');
  } finally {
    doc.dispose();
  }
});

it('flatten keeps the drawn values of checked boxes, a chosen radio button and chosen combo and list items', async () => {
  let doc = await PdfDocument.open(await makeFixture('blank'));
  const box = (bottom: number, left = 72) => ({ left, bottom, right: left + 20, top: bottom + 20 });
  const boxes = { agree: box(700), decline: box(700, 120), yes: box(650), no: box(650, 120) };
  try {
    createField(doc, 0, { type: FIELD.CHECKBOX, rect: boxes.agree, name: 'agree' });
    createField(doc, 0, { type: FIELD.CHECKBOX, rect: boxes.decline, name: 'decline' });
    createField(doc, 0, { type: FIELD.RADIOBUTTON, rect: boxes.yes, name: 'yes' });
    createField(doc, 0, { type: FIELD.RADIOBUTTON, rect: boxes.no, name: 'no' });
    createField(doc, 0, {
      type: FIELD.COMBOBOX,
      rect: { left: 72, bottom: 580, right: 220, top: 602 },
      name: 'country',
      options: ['France', 'Germany'],
    });
    createField(doc, 0, {
      type: FIELD.LISTBOX,
      rect: { left: 72, bottom: 450, right: 220, top: 530 },
      name: 'colour',
      options: ['Red', 'Green', 'Blue'],
    });
    setFieldValue(doc, 0, 0, true);
    setFieldValue(doc, 0, 2, true);
    setFieldValue(doc, 0, 4, 'Germany');
    setFieldValue(doc, 0, 5, ['Green']);
    doc = await PdfDocument.open(doc.save());
    const values = readFields(doc, 0).map((f) => f.checked ?? f.value);
    expect(values).toEqual([true, false, true, false, 'Germany', 'Green']);
    const before = renderPage(doc, 0, { scale: 1 });
    // A ticked box draws more ink than an empty one; the same box must look alike after.
    const ink = (
      bitmap: typeof before,
      r: { left: number; bottom: number; right: number; top: number },
    ) => {
      let dark = 0;
      for (let y = 842 - r.top + 3; y < 842 - r.bottom - 3; y++)
        for (let x = r.left + 3; x < r.right - 3; x++)
          if (bitmap.data[(y * bitmap.width + x) * 4]! < 128) dark++;
      return dark;
    };
    expect(ink(before, boxes.agree)).toBeGreaterThan(ink(before, boxes.decline));
    expect(ink(before, boxes.yes)).toBeGreaterThan(ink(before, boxes.no));
    await flattenForms(doc);
    const bytes = doc.save();
    doc.dispose();
    doc = await PdfDocument.open(bytes);
    expect(readFields(doc, 0)).toHaveLength(0);
    const after = renderPage(doc, 0, { scale: 1 });
    for (const r of Object.values(boxes)) expect(ink(after, r)).toBe(ink(before, r));
    const text = extractPageText(doc, 0);
    expect(text).toContain('Germany');
    expect(text).not.toContain('France');
    expect(text).toContain('Green');
    // The chosen list item keeps its highlight band.
    const green = { left: 74, bottom: 450, right: 218, top: 530 };
    expect(ink(after, green)).toBe(ink(before, green));
    expect(ink(after, green)).toBeGreaterThan(0);
  } finally {
    doc.dispose();
  }
});

it('switching a filled field to auto-size keeps its flattened text', async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  try {
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      name: 'email',
      fontSize: 12,
      rect: { left: 72, bottom: 476, right: 300, top: 500 },
    });
    setFieldValue(doc, 0, 0, 'ada@example.org');
    updateField(doc, 0, 0, { fontSize: 0 });
    await flattenForms(doc);
    const saved = await PdfDocument.open(doc.save());
    try {
      expect(readFields(saved, 0)).toHaveLength(0);
      expect(extractPageText(saved, 0)).toContain('ada@example.org');
    } finally {
      saved.dispose();
    }
  } finally {
    doc.dispose();
  }
});

it('PDF Flatten bakes the fields into the page and keeps the comments', async () => {
  let doc = await PdfDocument.open(await makeFixture('blank'));
  try {
    createAnnotation(doc, 0, {
      subtype: ANNOT.TEXT,
      rect: { left: 400, bottom: 700, right: 420, top: 720 },
      contents: 'Check the date',
    });
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      name: 'customer',
      rect: { left: 72, bottom: 476, right: 300, top: 500 },
      value: 'Alice',
    });
    doc = await reopen(doc);
    await flattenForms(doc);
    const saved = readCanonicalPdf(doc.save());
    expect(saved.numbers.filter((num) => get(saved.object(num).value, 'FT'))).toEqual([]);
    doc = await reopen(doc);
    expect(readFields(doc, 0)).toHaveLength(0);
    expect(extractPageText(doc, 0)).toContain('Alice');
    expect(readAnnotations(doc, 0).map((a) => a.contents)).toEqual(['Check the date']);
  } finally {
    doc.dispose();
  }
});
