// SPDX-License-Identifier: Apache-2.0
// Form fields and comments of pages added from other PDFs, and fields left by deleted pages.
import './helpers/pdfium';
import { describe, expect, it, vi } from 'vitest';
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import { zlibSync } from 'fflate';
import { buildPdf } from '@/app/add-files/build';
import type { Piece } from '@/app/add-files/pieces';
import { saveDocument } from '@/app/document/saveDocument';
import { ANNOT, readAnnotations } from '@/engine/pdfium/annots';
import { PdfDocument } from '@/engine/pdfium/document';
import { allFields, FIELD, setFieldValue } from '@/engine/pdfium/forms';
import {
  deletePages,
  duplicatePages,
  extractPageRanges,
  importFilePages,
  replacePages,
} from '@/engine/pdfium/pages';
import { extractPageText } from '@/engine/pdfium/text';
import { get, readCanonicalPdf, rewriteCanonicalPdf } from '@/engine/pdfdoc/compact';
import { encryptDocument } from '@/engine/pdfium/security';
import { evaluateFormScript } from '@/engine/forms/sandbox';
import { calculationOrder, commitFieldValue, readFormScripts } from '@/engine/forms/scripts';
import { applyPdfOps } from '@/headless/apply';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { encryptFixture, makeFixture } from './helpers/fixtures';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';

vi.mock('@/engine/pdfdoc/compact', async (original) => {
  const compact = await original<typeof import('@/engine/pdfdoc/compact')>();
  return { ...compact, rewriteCanonicalPdf: vi.fn(compact.rewriteCanonicalPdf) };
});

/**
 * Two pages as Acrobat writes a form: Name (a widget on each page) and the radio group Pay
 * are parent fields, Total is calculated from a and b by a script in a stream, page 1 has a
 * Reset button for a, and a note with a pop-up; page 2 has Secret.
 */
function filledForm(name: string, amount: string, extra = ''): Uint8Array {
  const widget = (y: number, more: string, page = 3) =>
    `<< /Type /Annot /Subtype /Widget /F 4 /Rect [50 ${y} 250 ${y + 20}] /P ${page} 0 R ${more} >>`;
  const text = (t: string, v: string) => `/FT /Tx /T (${t}) /V (${v}) /DA (/Helv 12 Tf 0 g)`;
  const box = (ink: string) => streamBody('/Type /XObject /Subtype /Form /BBox [0 0 14 14]', ink);
  const script = Buffer.from(
    zlibSync(Buffer.from('event.value = getField("a").value + this.getField(\'b\').value; // a')),
  ).toString('latin1');
  const page = (annots: string) =>
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [${annots}] >>`;
  return buildClassicPdf(
    [
      {
        num: 1,
        body: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [20 0 R 21 0 R 24 0 R 25 0 R 26 0 R 27 0 R 28 0 R] /CO [26 0 R] /DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv 9 0 R >> >> ${extra} >> >>`,
      },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>' },
      { num: 3, body: page('30 0 R 22 0 R 23 0 R 24 0 R 25 0 R 26 0 R 27 0 R 40 0 R 41 0 R') },
      { num: 4, body: page('31 0 R 28 0 R') },
      { num: 9, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      { num: 10, body: box('2 2 10 10 re f') },
      { num: 11, body: box('') },
      { num: 20, body: `<< ${text('Name', name)} /Kids [30 0 R 31 0 R] >>` },
      { num: 30, body: widget(740, '/Parent 20 0 R') },
      { num: 31, body: widget(740, '/Parent 20 0 R', 4) },
      { num: 21, body: '<< /FT /Btn /T (Pay) /Ff 49152 /V /Bank /Kids [22 0 R 23 0 R] >>' },
      {
        num: 22,
        body: widget(700, '/Parent 21 0 R /AS /Bank /AP << /N << /Bank 10 0 R /Off 11 0 R >> >>'),
      },
      {
        num: 23,
        body: widget(660, '/Parent 21 0 R /AS /Off /AP << /N << /Cash 10 0 R /Off 11 0 R >> >>'),
      },
      { num: 24, body: widget(620, text('a', amount)) },
      { num: 25, body: widget(580, text('b', '1')) },
      {
        num: 26,
        body: widget(540, `${text('Total', '')} /AA << /C << /S /JavaScript /JS 12 0 R >> >>`),
      },
      {
        num: 27,
        body: widget(
          500,
          '/FT /Btn /T (Clear) /Ff 65536 /A << /S /ResetForm /Fields [(a)] /Next << /S /JavaScript /JS (app.alert\\("a, b"\\); f\\("a, c"\\); x == "a" || "a" == x) >> >>',
        ),
      },
      { num: 28, body: widget(700, text('Secret', `Hidden-${name}`), 4) },
      { num: 12, body: streamBody('/Filter /FlateDecode', script) },
      {
        num: 40,
        body: '<< /Type /Annot /Subtype /Text /Rect [300 600 320 620] /Contents (A note) /T (a) /Popup 41 0 R >>',
      },
      {
        num: 41,
        body: '<< /Type /Annot /Subtype /Popup /Rect [330 600 500 700] /Parent 40 0 R >>',
      },
    ],
    1,
  );
}

async function using<T>(bytes: Uint8Array, fn: (doc: PdfDocument) => T | Promise<T>): Promise<T> {
  const doc = await PdfDocument.open(bytes);
  try {
    return await fn(doc);
  } finally {
    doc.dispose();
  }
}
const list = (doc: PdfDocument) =>
  allFields(doc).map(({ pageIndex, field }) => `${pageIndex} ${field.name}=${field.value}`);
const pdf = (bytes: Uint8Array): Piece => ({ type: 'pdf', name: 'a.pdf', bytes });

const FIRST = [
  '0 Name=Alice',
  '0 Pay=Bank',
  '0 Pay=Bank',
  '0 a=5',
  '0 b=1',
  '0 Total=',
  '0 Clear=',
  '1 Name=Alice',
  '1 Secret=Hidden-Alice',
];

it('PDF merge keeps fields with a parent and comments with pop-ups of the added file', async () => {
  const merged = await buildPdf([pdf(await makeFixture('text')), pdf(filledForm('Alice', '5'))]);
  await using(merged, (doc) => {
    expect(list(doc).map((entry) => entry.replace(/^\d/, (page) => `${+page - 1}`))).toEqual(FIRST);
    expect(readAnnotations(doc, 1, true).map((a) => a.contents)).toContain('A note');
    const text = toLatin1(merged);
    // the pop-up names its note, by the note's number in this file
    const note = /(\d+) 0 obj\s<<[^\n]*\/Contents ?\(A note\)/.exec(text)![1];
    expect(new RegExp(`/Subtype ?/Popup[^\\n]*`).exec(text)![0]).toContain(`/Parent ${note} 0 R`);
  });
});

it('PDF merge keeps the other pages of an open form apart and undamaged on a second save', async () => {
  await using(filledForm('Alice', '5'), async (doc) => {
    expect(await importFilePages(doc, filledForm('Bob', '7'), 2, [0])).toBe(1);
    doc.save();
    await using(doc.save(), (back) => {
      expect(list(back)).toEqual([
        ...FIRST,
        '2 Name_2=Bob',
        '2 Pay_2=Bank',
        '2 Pay_2=Bank',
        '2 a_2=7',
        '2 b_2=1',
        '2 Total_2=',
        '2 Clear_2=',
      ]);
    });
    expect(toLatin1(doc.save()).includes('Hidden-Bob')).toBe(false);
  });
});

it('two filled copies of one form keep their own values, choices and calculations', async () => {
  const merged = await buildPdf([pdf(filledForm('Alice', '5')), pdf(filledForm('Bob', '7'))]);
  await using(merged, async (doc) => {
    const at = (page: number, name: string) =>
      allFields(doc).find((f) => f.pageIndex === page && f.field.name === name)!;
    expect(at(0, 'Name').field.value).toBe('Alice');
    expect(at(2, 'Name_2').field.value).toBe('Bob');
    expect(at(3, 'Name_2').field.value).toBe('Bob');
    // one radio group in each copy
    const cash = allFields(doc).filter((f) => f.field.name === 'Pay_2')[1]!;
    setFieldValue(doc, cash.pageIndex, cash.field.index, true);
    expect(at(0, 'Pay').field.checked).toBe(true);
    expect(at(2, 'Pay_2').field.checked).toBe(false);
    // the second Total is calculated from the second a and b, in the form's order
    const scripts = readFormScripts(doc);
    expect(calculationOrder(doc)).toEqual([
      scripts.byName.get('Total')!.object,
      scripts.byName.get('Total_2')!.object,
    ]);
    const quickjs = await newQuickJSWASMModuleFromVariant(releaseSync);
    const { field } = at(2, 'a_2');
    await commitFieldValue(doc, 2, field.index, '9', async (request) =>
      evaluateFormScript(quickjs, request),
    );
    expect(at(2, 'Total_2').field.value).toBe('10');
    expect(at(0, 'Total').field.value).toBe('6');
  });
  const text = toLatin1(merged);
  const hex = (s: string) => Buffer.from(s, 'latin1').toString('hex');
  expect(text.includes(`/Fields [<${hex('a_2')}>]`)).toBe(true);
  // a list of field names follows them; a text that names something else stays
  expect(text.includes(hex('app.alert("a_2, b_2"); f("a, c"); x == "a" || "a" == x'))).toBe(true);
});

it('PDF merge leaves the parts of a computed field name alone', async () => {
  const script = 'getField("a" + i); getField(i + "b"); getField("a")';
  const form = filledForm('Bob', '7');
  const added = rewriteCanonicalPdf(form, {
    mutate(pdf) {
      pdf.object(12).stream = zlibSync(Buffer.from(script));
    },
  });
  const merged = await buildPdf([pdf(form), pdf(added)]);
  await using(merged, (doc) => {
    expect(readFormScripts(doc).byName.get('Total_2')!.calculate).toBe(
      'getField("a" + i); getField(i + "b"); getField("a_2")',
    );
  });
});

it('pdf apply gives the fields of inserted and replacing pages their own names at once', async () => {
  const result = await applyPdfOps(
    filledForm('Alice', '5'),
    [
      { op: 'pdf_pages_insert_file', file: 'bob.pdf', after: 2 },
      { op: 'pdf_fields_set', page: 3, fieldIndex: 3, name: 'a_2', value: '8' },
      { op: 'pdf_pages_replace', file: 'bob.pdf', pages: [2], sourcePages: [2] },
    ],
    { readFile: () => filledForm('Bob', '7') },
  );
  if (!result.ok) throw new Error(JSON.stringify(result.failure));
  await using(result.bytes!, (doc) => {
    expect(list(doc)).toEqual(expect.arrayContaining(['0 a=5', '2 a_2=8', '1 Name_3=Bob']));
    // the replaced page's own field went with it, so its name is free
    expect(list(doc)).toContain('1 Secret=Hidden-Bob');
  });
  expect(toLatin1(result.bytes!).includes('Hidden-Alice')).toBe(false);
});

it('PDF merge into a protected PDF leaves no field pointing at an unrelated object', async () => {
  const target = await PdfDocument.open(
    await encryptFixture(await makeFixture('text'), 'user', 'owner'),
    'owner',
  );
  await importFilePages(target, filledForm('Alice', '5'), 1);
  const bytes = target.save();
  target.dispose();
  const doc = await PdfDocument.open(bytes, 'user');
  expect(doc.pageCount).toBe(3);
  expect(toLatin1(bytes)).not.toMatch(
    /\/Subtype ?\/Widget[^\n]*\/Parent|\/Parent \d+ 0 R[^\n]*\/Widget/,
  );
  // no box that looks like a field and takes nothing: the answers are text of the page
  expect(allFields(doc)).toEqual([]);
  expect(extractPageText(doc, 1)).toContain('Alice');
  doc.dispose();
});

it('deleted pages take the values of their form fields out of the file', async () => {
  const doc = await PdfDocument.open(filledForm('Alice', '5', '/XFA (Hidden-Alice)'));
  deletePages(doc, [1]);
  const bytes = saveDocument(doc);
  doc.dispose();
  expect(toLatin1(bytes).includes('Hidden-Alice')).toBe(false);
  await using(bytes, (back) => {
    // Name still shows on page 1
    expect(list(back)).toEqual(FIRST.slice(0, 7));
    setFieldValue(back, 0, 0, 'Ann');
    expect(list(back)[0]).toBe('0 Name=Ann');
  });
});

it('a deleted page leaves the fields of its duplicate and of a protected PDF whole', async () => {
  const doc = await PdfDocument.open(filledForm('Alice', '5'));
  await duplicatePages(doc, [1]);
  deletePages(doc, [1]);
  const bytes = doc.save();
  doc.dispose();
  await using(bytes, (back) => {
    expect(list(back).slice(7)).toEqual(['1 Name_2=Alice', '1 Secret_2=Hidden-Alice']);
  });

  const locked = await PdfDocument.open(filledForm('Alice', '5'));
  encryptDocument(locked, { userPassword: 'user', ownerPassword: 'owner' });
  const encrypted = locked.save();
  locked.dispose();
  const open = await PdfDocument.open(encrypted, 'owner');
  deletePages(open, [1]);
  const after = open.save();
  open.dispose();
  const back = await PdfDocument.open(after, 'user');
  expect(list(back)).toEqual(FIRST.slice(0, 7));
  back.dispose();
  // counted in the dictionaries: encrypted bytes can spell a /T too
  const names = (bytes: Uint8Array) => {
    const pdf = readCanonicalPdf(bytes);
    return pdf.numbers.filter((num) => get(pdf.object(num).value, 'T')).length;
  };
  expect(names(after)).toBeLessThan(names(encrypted));
});

it('replacing a page of a form keeps the new field’s name when the old one is gone', async () => {
  await using(filledForm('Alice', '5'), async (doc) => {
    await replacePages(doc, [1], filledForm('Bob', '7'), [1]);
    await using(doc.save(), (back) => {
      expect(list(back)).toEqual([...FIRST.slice(0, 7), '1 Name_2=Bob', '1 Secret=Hidden-Bob']);
      expect(readAnnotations(back, 0, true).some((a) => a.subtype === ANNOT.POPUP)).toBe(true);
      expect(allFields(back)[0]!.field.type).toBe(FIELD.TEXTFIELD);
    });
  });
});

it('combining many PDFs with annotations rewrites the output once', async () => {
  vi.mocked(rewriteCanonicalPdf).mockClear();
  const names = ['Ann', 'Bob', 'Cy', 'Di'];
  const merged = await buildPdf(names.map((name) => pdf(filledForm(name, '1'))));
  // the fields of all four in one, and the one that ends every save (withoutDeleted)
  expect(rewriteCanonicalPdf).toHaveBeenCalledTimes(2);
  await using(merged, (doc) => {
    const values = allFields(doc).filter(({ field }) => field.name.startsWith('Name'));
    expect(values.map(({ field }) => field.value)).toEqual(names.flatMap((n) => [n, n]));
  });
});

describe('a page that lists the pop-up of a deleted note before its fields', () => {
  // a save takes that pop-up out, and the fields of a copy are found by their place on the page
  const field = (num: number, y: number) => [
    {
      num,
      body: `<< /FT /Tx /T (F${num}) /V (V${num}) /Kids [${num + 1} 0 R] /DA (/Helv 12 Tf 0 g) >>`,
    },
    {
      num: num + 1,
      body: `<< /Type /Annot /Subtype /Widget /F 4 /Rect [50 ${y} 250 ${y + 20}] /Parent ${num} 0 R >>`,
    },
  ];
  const file = buildClassicPdf(
    [
      {
        num: 1,
        body: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [10 0 R 20 0 R] /DR << /Font << /Helv 9 0 R >> >> >> >>',
      },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
      {
        num: 3,
        body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [5 0 R 11 0 R 21 0 R] >>',
      },
      { num: 4, body: '<< /Type /Annot /Subtype /Text /Rect [9 9 29 29] /Popup 5 0 R >>' },
      { num: 5, body: '<< /Type /Annot /Subtype /Popup /Rect [9 9 99 99] /Parent 4 0 R >>' },
      { num: 9, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      ...field(10, 700),
      ...field(20, 600),
    ],
    1,
  );
  const fields = ['0 F10=V10', '0 F20=V20'];

  it('keeps its fields when added to another file', async () =>
    using(await buildPdf([pdf(file)]), (doc) => expect(list(doc)).toEqual(fields)));

  it('keeps its fields when extracted', async () => {
    const [part] = await using(file, (doc) => extractPageRanges(doc, [[0]]));
    await using(part!, (doc) => expect(list(doc)).toEqual(fields));
  });
});

it('replacing every page of a form leaves none of the old answers', async () => {
  await using(filledForm('Alice', '5'), async (doc) => {
    await replacePages(doc, [0, 1], filledForm('Bob', '7'));
    const bytes = doc.save();
    expect(toLatin1(bytes).includes('Alice')).toBe(false);
    await using(bytes, (back) => {
      expect(list(back)).toEqual(
        FIRST.map((entry) => entry.replace('Alice', 'Bob').replace('a=5', 'a=7')),
      );
    });
  });
});

it('a page that replaces one of a smaller form keeps its fields', async () => {
  const small = buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] >> >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
      { num: 3, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 99 99] /Annots [4 0 R] >>' },
      {
        num: 4,
        body: '<< /Type /Annot /Subtype /Widget /Rect [9 9 90 30] /FT /Tx /T (Old) /V (Alice) >>',
      },
    ],
    1,
  );
  await using(small, async (doc) => {
    await replacePages(doc, [0], filledForm('Bob', '7'), [1]);
    await using(doc.save(), (back) => {
      expect(list(back)).toEqual(['0 Name=Bob', '0 Secret=Hidden-Bob']);
    });
  });
});

it('a form added to a signed PDF shows its own answers, as fixed text', async () => {
  const signed = buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [20 0 R 5 0 R] >> >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
      {
        num: 3,
        body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [30 0 R 5 0 R] >>',
      },
      {
        num: 5,
        body: '<< /Type /Annot /Subtype /Widget /Rect [9 9 90 30] /FT /Sig /T (Sig) /V 6 0 R >>',
      },
      {
        num: 6,
        body: '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 10 20 10] /Contents <3082000400> >>',
      },
      { num: 20, body: '<< /FT /Tx /T (Name) /V (Signer) /Kids [30 0 R] >>' },
      {
        num: 30,
        body: '<< /Type /Annot /Subtype /Widget /Rect [50 740 250 760] /Parent 20 0 R >>',
      },
    ],
    1,
  );
  await using(signed, async (doc) => {
    await importFilePages(doc, filledForm('Bob', '7'), 1);
    const bytes = saveDocument(doc);
    expect(Buffer.from(bytes.subarray(0, signed.length)).equals(signed)).toBe(true);
    await using(bytes, (back) => {
      expect(list(back)).toEqual(['0 Name=Signer', '0 Sig=']);
      expect(extractPageText(back, 1)).toContain('Bob');
      // the window of the added note names that note, not what had its number here
      const page = back.page(1);
      const annots = Array.from({ length: back.m.FPDFPage_GetAnnotCount(page) }, (_, i) =>
        back.m.FPDFPage_GetAnnot(page, i),
      );
      const kinds = annots.map((annot) => back.m.FPDFAnnot_GetSubtype(annot));
      const parent = back.m.FPDFAnnot_GetLinkedAnnot(annots[kinds.indexOf(ANNOT.POPUP)]!, 'Parent');
      expect(back.m.FPDFPage_GetAnnotIndex(page, parent)).toBe(kinds.indexOf(ANNOT.TEXT));
      for (const annot of [...annots, parent]) back.m.FPDFPage_CloseAnnot(annot);
    });
  });
});
