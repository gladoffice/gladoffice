// SPDX-License-Identifier: Apache-2.0
// Form fields and comments of pages added from other PDFs, and fields left by deleted pages.
import './helpers/pdfium';
import { expect, it } from 'vitest';
import { zlibSync } from 'fflate';
import { buildPdf, type Piece } from '@/app/add-files/build';
import { readAnnotations } from '@/engine/pdfium/annots';
import { PdfDocument } from '@/engine/pdfium/document';
import { allFields } from '@/engine/pdfium/forms';
import { importFilePages } from '@/engine/pdfium/pages';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { encryptFixture, makeFixture } from './helpers/fixtures';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';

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
          '/FT /Btn /T (Clear) /Ff 65536 /A << /S /ResetForm /Fields [(a)] /Next << /S /JavaScript /JS (app.alert\\("a, b"\\); f\\("a, c"\\)) >> >>',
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
  doc.dispose();
});

