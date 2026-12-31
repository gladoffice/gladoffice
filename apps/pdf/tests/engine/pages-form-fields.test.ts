// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import { expect, it } from 'vitest';
import { applyPdfOps } from '@/headless/apply';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  allFields,
  createField,
  FIELD,
  flattenForms,
  readFields,
  setFieldValue,
} from '@/engine/pdfium/forms';
import { evaluateFormScript } from '@/engine/forms/sandbox';
import { calculationOrder, commitFieldValue, readFormScripts } from '@/engine/forms/scripts';
import { createSelfSignedId, signDocument, verifySignatures } from '@/engine/sign';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import {
  duplicatePages,
  extractPageRanges,
  extractPages,
  insertBlankPage,
} from '@/engine/pdfium/pages';
import { extractPageText } from '@/engine/pdfium/text';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { encryptFixture, makeFixture } from './helpers/fixtures';
import { filledForm } from './helpers/filled-form';
import { buildClassicPdf } from './text/pdfFixtures';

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

it('PDF Duplicate gives the copied form fields their own names and values', async () => {
  let doc = await twoPageForm();
  try {
    await duplicatePages(doc, [0]);
    doc = await reopen(doc);
    expect(summary(doc, 1)).toEqual([
      ['Customer_2', FIELD.TEXTFIELD, 'Alice'],
      ['Agree_2', FIELD.CHECKBOX, true],
    ]);
    setFieldValue(doc, 1, 0, 'Bob');
    setFieldValue(doc, 1, 1, false);
    doc = await reopen(doc);
    expect(summary(doc, 0)).toEqual([
      ['Customer', FIELD.TEXTFIELD, 'Alice'],
      ['Agree', FIELD.CHECKBOX, true],
    ]);
    expect(summary(doc, 1)).toEqual([
      ['Customer_2', FIELD.TEXTFIELD, 'Bob'],
      ['Agree_2', FIELD.CHECKBOX, false],
    ]);
    await duplicatePages(doc, [0]);
    doc = await reopen(doc);
    expect(readFields(doc, 1).map((f) => f.name)).toEqual(['Customer_3', 'Agree_3']);
    await flattenForms(doc);
    doc = await reopen(doc);
    expect(extractPageText(doc, 0)).toContain('Alice');
    expect(extractPageText(doc, 2)).toContain('Bob');
  } finally {
    doc.dispose();
  }
});

it('a duplicated calculated field reads the copies and has its place in the calculation order', async () => {
  let doc = await PdfDocument.open(filledForm('Alice', '5'));
  try {
    await duplicatePages(doc, [0]);
    doc = await reopen(doc);
    const { byName } = readFormScripts(doc);
    expect(calculationOrder(doc)).toEqual([
      byName.get('Total')!.object,
      byName.get('Total_2')!.object,
    ]);
    expect(byName.get('Total')!.calculate).toContain('getField("a").value');
    const quickjs = await newQuickJSWASMModuleFromVariant(releaseSync);
    const index = readFields(doc, 1).find((f) => f.name === 'a_2')!.index;
    await commitFieldValue(doc, 1, index, '9', async (request) =>
      evaluateFormScript(quickjs, request),
    );
    const value = (name: string) =>
      allFields(doc).find(({ field }) => field.name === name)!.field.value;
    expect([value('Total'), value('Total_2')]).toEqual(['6', '10']);
  } finally {
    doc.dispose();
  }
});

it('a duplicated field with its script in the field above its box leaves the original’s script alone', async () => {
  const box = (parent: number, y: number) =>
    `<< /Type /Annot /Subtype /Widget /F 4 /Rect [50 ${y} 250 ${y + 20}] /Parent ${parent} 0 R >>`;
  const page = (annots: string) =>
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [${annots}] >>`;
  let doc = await PdfDocument.open(
    buildClassicPdf(
      [
        {
          num: 1,
          body: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [10 0 R 20 0 R 30 0 R] /CO [22 0 R] >> >>',
        },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>' },
        { num: 3, body: page('11 0 R 23 0 R') },
        { num: 4, body: page('31 0 R') },
        { num: 10, body: '<< /FT /Tx /T (net) /V (5) /Kids [11 0 R] >>' },
        { num: 11, body: box(10, 700) },
        { num: 20, body: '<< /T (sum) /Kids [22 0 R] >>' },
        { num: 21, body: '<< /S /JavaScript /JS (AFSimple_Calculate\\("SUM", "net, rate"\\);) >>' },
        {
          num: 22,
          body: '<< /FT /Tx /T (gross) /Parent 20 0 R /AA << /C 21 0 R /V 21 0 R >> /Kids [23 0 R] >>',
        },
        { num: 23, body: box(22, 600) },
        { num: 30, body: '<< /FT /Tx /T (rate) /V (2) /Kids [31 0 R] >>' },
        { num: 31, body: box(30, 700) },
      ],
      1,
    ),
  );
  try {
    await duplicatePages(doc, [0]);
    doc = await reopen(doc);
    const { byName } = readFormScripts(doc);
    expect([...byName.keys()].sort()).toEqual(['net', 'net_2', 'rate', 'sum.gross', 'sum.gross_2']);
    expect(byName.get('sum.gross')!.calculate).toBe('AFSimple_Calculate("SUM", "net, rate");');
    expect(byName.get('sum.gross')!.validate).toBe(byName.get('sum.gross')!.calculate);
    // rate is on the page that was not copied
    expect(byName.get('sum.gross_2')!.calculate).toBe('AFSimple_Calculate("SUM", "net_2, rate");');
    expect(calculationOrder(doc)).toHaveLength(2);
  } finally {
    doc.dispose();
  }
});

it('a page duplicated in a protected or signed PDF shows its answers as fixed text', async () => {
  const plain = await twoPageForm();
  const form = plain.save();
  plain.dispose();
  const { id } = await createSelfSignedId({ name: 'Test', password: 'test', days: 1 });
  const signed = await signDocument(form, { id, pageIndex: 0 });
  for (const [bytes, password] of [
    [await encryptFixture(form, 'user', 'owner'), 'owner'],
    [signed, undefined],
  ] as const) {
    const doc = await PdfDocument.open(bytes, password);
    await duplicatePages(doc, [0]);
    const out = doc.save({ incremental: !password });
    doc.dispose();
    const back = await PdfDocument.open(out, password);
    try {
      expect(summary(back, 0).slice(0, 2)).toEqual([
        ['Customer', FIELD.TEXTFIELD, 'Alice'],
        ['Agree', FIELD.CHECKBOX, true],
      ]);
      expect(readFields(back, 1)).toEqual([]);
      expect(extractPageText(back, 1)).toContain('Alice');
      expect(readAnnotations(back, 1).map((a) => a.contents)).toEqual(['A note']);
      if (!password) expect(verifySignatures(back, out)[0]).toMatchObject({ intact: true });
    } finally {
      back.dispose();
    }
  }
});

it('pdf apply fills a duplicated form page apart from the original in one batch', async () => {
  const source = await twoPageForm();
  const bytes = source.save();
  source.dispose();
  const result = await applyPdfOps(
    bytes,
    [
      { op: 'pdf_pages_duplicate', pages: [1] },
      { op: 'pdf_fields_set', page: 2, fieldIndex: 0, name: 'Customer_2', value: 'Bob' },
    ],
    { readFile: readFileSync, fileName: 'form.pdf' },
  );
  if (!result.ok) throw new Error(JSON.stringify(result.failure));
  const doc = await PdfDocument.open(result.bytes!);
  try {
    expect(readFields(doc, 0)[0]!.value).toBe('Alice');
    expect(readFields(doc, 1)[0]!.value).toBe('Bob');
  } finally {
    doc.dispose();
  }
});

it('pdf apply says that the copies of a protected form page cannot be filled', async () => {
  const source = await twoPageForm();
  const plain = source.save();
  source.dispose();
  const duplicate = async (bytes: Uint8Array, password?: string) => {
    const result = await applyPdfOps(bytes, [{ op: 'pdf_pages_duplicate', pages: [1] }], {
      readFile: readFileSync,
      fileName: 'form.pdf',
      ...(password ? { password } : {}),
    });
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return JSON.stringify(result);
  };
  expect(await duplicate(plain)).not.toContain('fixed text');
  expect(await duplicate(await encryptFixture(plain, 'user', 'owner'), 'owner')).toContain(
    'the form fields of the copies became fixed text',
  );
});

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
