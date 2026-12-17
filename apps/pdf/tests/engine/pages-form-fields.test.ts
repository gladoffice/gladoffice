// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { createField, FIELD, readFields, setFieldValue } from '@/engine/pdfium/forms';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { extractPageRanges, extractPages, insertBlankPage } from '@/engine/pdfium/pages';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { makeFixture } from './helpers/fixtures';

const rect = (bottom: number) => ({ left: 72, bottom, right: 300, top: bottom + 24 });

/** The text as a literal or as a UTF-16 hex string. */
const holds = (bytes: Uint8Array, text: string) => {
  const hex = [...text].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  const raw = toLatin1(bytes);
  return raw.includes(text) || raw.toLowerCase().includes(hex);
};

async function reopen(doc: PdfDocument): Promise<PdfDocument> {
  const bytes = doc.save();
  doc.dispose();
  return PdfDocument.open(bytes);
}

/** Page 1: Customer (Alice), a ticked check box and a note; page 2: Secret (Bob-Hidden). */
async function twoPageForm(): Promise<PdfDocument> {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  insertBlankPage(doc, 1, { width: 595, height: 842 });
  createField(doc, 0, { type: FIELD.TEXTFIELD, name: 'Customer', rect: rect(700), value: 'Alice' });
  createField(doc, 0, { type: FIELD.CHECKBOX, name: 'Agree', rect: rect(600) });
  setFieldValue(doc, 0, 1, true);
  createAnnotation(doc, 0, { subtype: ANNOT.TEXT, rect: rect(500), contents: 'A note' });
  createField(doc, 1, {
    type: FIELD.TEXTFIELD,
    name: 'Secret',
    rect: rect(700),
    value: 'Bob-Hidden',
  });
  return reopen(doc);
}

const summary = (doc: PdfDocument, page: number) =>
  readFields(doc, page).map((f) => [f.name, f.type, f.checked ?? f.value]);

it('PDF Extract keeps the form fields of the extracted pages fillable', async () => {
  const source = await twoPageForm();
  try {
    expect(holds(source.save(), 'Bob-Hidden')).toBe(true);
    const bytes = await extractPages(source, [0]);
    expect(holds(bytes, 'Bob-Hidden')).toBe(false);
    let out = await PdfDocument.open(bytes);
    try {
      expect(summary(out, 0)).toEqual([
        ['Customer', FIELD.TEXTFIELD, 'Alice'],
        ['Agree', FIELD.CHECKBOX, true],
      ]);
      expect(readAnnotations(out, 0).map((a) => a.contents)).toEqual(['A note']);
      setFieldValue(out, 0, 0, 'Carol');
      out = await reopen(out);
      expect(readFields(out, 0)[0]!.value).toBe('Carol');
    } finally {
      out.dispose();
    }
  } finally {
    source.dispose();
  }
});

it('PDF Split gives each part only the fields of its own pages', async () => {
  const source = await twoPageForm();
  try {
    const [first, second] = await extractPageRanges(source, [[0], [1]]);
    expect(holds(first!, 'Bob-Hidden')).toBe(false);
    expect(holds(second!, 'Alice')).toBe(false);
    for (const [bytes, expected] of [
      [first!, ['Customer', 'Agree']],
      [second!, ['Secret']],
    ] as const) {
      const part = await PdfDocument.open(bytes);
      try {
        expect(readFields(part, 0).map((f) => f.name)).toEqual(expected);
      } finally {
        part.dispose();
      }
    }
  } finally {
    source.dispose();
  }
});
