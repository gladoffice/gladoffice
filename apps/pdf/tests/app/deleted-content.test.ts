// SPDX-License-Identifier: Apache-2.0
// What was deleted or replaced is in no object of an unsigned save
// (docs/spec/editors/pdf.md, A save keeps nothing that was deleted).
import { deflateSync, inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { buildClassicPdf, streamBody } from '../engine/text/pdfFixtures';
import { readCanonicalPdf } from '@/engine/pdfdoc/compact';
import { deleteAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { PdfDocument } from '@/engine/pdfium/document';
import { writeMetadata } from '@/engine/pdfium/metadata';
import { deletePages } from '@/engine/pdfium/pages';
import { encryptDocument } from '@/engine/pdfium/security';
import { extractPageText } from '@/engine/pdfium/text';
import { DeleteImageCommand } from '@/engine/text/commands/DeleteImageCommand';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { openForEditing, readPage, serialize } from '@/engine/text/session';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';

const FORM =
  '/Type /XObject /Subtype /Form /BBox [0 0 300 300] /Resources << /Font << /F1 6 0 R >> >>';
const PICTURE =
  '/Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 8';
const XMP = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" pdf:Keywords="OldKeyword"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">OldTitle</rdf:li></rdf:Alt></dc:title><dc:rights>KeptRights</dc:rights></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

/**
 * Tagged, as Word exports it, with one table of forms and pictures for both pages, as FPDI
 * writes it, a thumbnail for each page, and a note with a pop-up window, as Acrobat writes it.
 */
function tagged(): Uint8Array {
  const element = (num: number, page: number, mcid: number, more: string) => ({
    num,
    body: `<< /Type /StructElem /P 40 0 R /Pg ${page} 0 R /K ${mcid} ${more} >>`,
  });
  const page = (num: number, more: string) => ({
    num,
    body: `<< /Type /Page /Parent 2 0 R /Resources 5 0 R /Contents ${num + 4} 0 R /Thumb ${num + 6} 0 R ${more} >>`,
  });
  const drawing = (n: number) =>
    streamBody(
      '',
      `/P <</MCID 0>> BDC BT /F1 18 Tf 20 250 Td (Body${n}) Tj ET EMC /Figure <</MCID 1>> BDC q 60 0 0 60 20 100 cm /Im${n} Do Q EMC /Figure <</MCID 2>> BDC q 60 0 0 60 120 100 cm /Im3 Do Q EMC /Fm${n} Do`,
    );
  return buildClassicPdf(
    [
      {
        num: 1,
        body: '<< /Type /Catalog /Pages 2 0 R /MarkInfo << /Marked true >> /StructTreeRoot 40 0 R /Metadata 60 0 R >>',
      },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 300 300] >>' },
      page(3, '/Annots [50 0 R 51 0 R]'),
      page(4, ''),
      {
        num: 5,
        body: '<< /Font << /F1 6 0 R >> /XObject << /Fm1 20 0 R /Fm2 21 0 R /Im1 22 0 R /Im2 23 0 R /Im3 24 0 R >> >>',
      },
      { num: 6, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      { num: 7, body: drawing(1) },
      { num: 8, body: drawing(2) },
      { num: 9, body: streamBody(PICTURE.slice(31), 'ThumbOne'.repeat(8)) },
      { num: 10, body: streamBody(PICTURE.slice(31), 'ThumbTwo'.repeat(8)) },
      { num: 20, body: streamBody(FORM, 'BT /F1 9 Tf 20 200 Td (FormOne) Tj ET') },
      { num: 21, body: streamBody(FORM, 'BT /F1 9 Tf 20 200 Td (FormTwo) Tj ET') },
      { num: 22, body: streamBody(PICTURE, 'PixelOne'.repeat(8)) },
      { num: 23, body: streamBody(PICTURE, 'PixelTwo'.repeat(8)) },
      { num: 24, body: streamBody(PICTURE, 'PixelAll'.repeat(8)) },
      {
        num: 40,
        body: '<< /Type /StructTreeRoot /K [41 0 R 42 0 R 43 0 R 44 0 R 45 0 R 46 0 R 47 0 R] >>',
      },
      element(41, 3, 0, '/S /P /ActualText (ActualOne)'),
      element(42, 3, 1, '/S /Figure /Alt (AltOne) /T (NameOne)'),
      element(43, 3, 2, '/S /Figure /Alt (AltKept)'),
      element(44, 4, 0, '/S /P /ActualText (ActualTwo)'),
      element(45, 4, 1, '/S /Figure /Alt (AltTwo) /T (NameTwo)'),
      element(46, 4, 2, '/S /Figure /Alt (AltThree)'),
      {
        num: 47,
        body: '<< /Type /StructElem /S /Annot /P 40 0 R /Alt (AltNote) /K << /Type /OBJR /Obj 50 0 R /Pg 3 0 R >> >>',
      },
      {
        num: 50,
        body: '<< /Type /Annot /Subtype /Text /Rect [200 250 220 270] /Contents (NoteWords) /T (NoteAuthor) /Popup 51 0 R /F 4 >>',
      },
      {
        num: 51,
        body: '<< /Type /Annot /Subtype /Popup /Rect [200 100 290 200] /Parent 50 0 R >>',
      },
      { num: 60, body: streamBody('/Type /Metadata /Subtype /XML', XMP) },
    ],
    1,
  );
}

const WORDS = [
  ...['Body1', 'FormOne', 'PixelOne', 'ThumbOne', 'ActualOne', 'AltOne', 'NameOne', 'AltKept'],
  ...['Body2', 'FormTwo', 'PixelTwo', 'ThumbTwo', 'ActualTwo', 'AltTwo', 'NameTwo', 'AltThree'],
  ...['PixelAll', 'NoteWords', 'NoteAuthor', 'AltNote', 'OldTitle', 'OldKeyword', 'KeptRights'],
];

/** The words of the file that `bytes` no longer has, in any object it still lists. */
async function gone(bytes: Uint8Array, password?: string): Promise<string[]> {
  let plain = bytes;
  if (password) {
    const doc = await PdfDocument.open(bytes, password);
    plain = (doc as unknown as { write(flags: number): Uint8Array }).write(3);
    doc.dispose();
  }
  const pdf = readCanonicalPdf(plain);
  const all = pdf.numbers.map((num) => {
    const { value, stream } = pdf.object(num);
    let data = '';
    if (stream)
      try {
        data = inflateSync(stream).toString('latin1');
      } catch {
        data = toLatin1(stream);
      }
    // PDFium writes a changed text as hex strings
    const hex = data.replace(/<([\dA-F]+)>/gi, (_, h: string) =>
      Buffer.from(h, 'hex').toString('latin1'),
    );
    return `${JSON.stringify(value)} ${data} ${hex}`;
  });
  return WORDS.filter((word) => !all.join('\n').includes(word));
}

async function saved(
  change: (doc: PdfDocument) => void,
  password?: string,
): Promise<{ bytes: Uint8Array; gone: string[] }> {
  let doc = await PdfDocument.open(tagged());
  if (password) {
    encryptDocument(doc, { userPassword: 'user', ownerPassword: password });
    const locked = doc.save();
    doc.dispose();
    doc = await PdfDocument.open(locked, password);
  }
  change(doc);
  const bytes = doc.save();
  doc.dispose();
  return { bytes, gone: await gone(bytes, password) };
}

it('a save that deletes nothing keeps everything', async () => {
  expect((await saved(() => {})).gone).toEqual([]);
});

const SECOND = [
  'Body2',
  'FormTwo',
  'PixelTwo',
  'ThumbTwo',
  'ActualTwo',
  'AltTwo',
  'NameTwo',
  'AltThree',
];

it.each([undefined, 'owner'])(
  'a deleted page leaves nothing in resources, structure or thumbnails, password %s',
  async (password) => {
    const result = await saved((doc) => deletePages(doc, [1]), password);
    // PDFium does not decrypt the XMP of a protected PDF
    expect(result.gone.filter((word) => !/^(Old|Kept)/.test(word))).toEqual(SECOND);
  },
);

it('a deleted note goes with its pop-up window and its alternative text', async () => {
  const result = await saved((doc) =>
    deleteAnnotation(
      doc,
      0,
      readAnnotations(doc, 0).find((a) => a.contents === 'NoteWords')!.index,
    ),
  );
  expect(result.gone).toEqual(['NoteWords', 'NoteAuthor', 'AltNote']);
  const doc = await PdfDocument.open(result.bytes);
  expect(doc.m.FPDFPage_GetAnnotCount(doc.page(0))).toBe(0);
  doc.dispose();
});

it('a changed title and removed keywords leave the XMP, which keeps the rest', async () => {
  const result = await saved((doc) => writeMetadata(doc, { title: 'New', keywords: '' }));
  // the file has them in the XMP only
  expect(result.gone).toEqual(['OldTitle']);
  const again = await saved((doc) => {
    writeMetadata(doc, { title: 'New', keywords: 'a' });
    writeMetadata(doc, { keywords: '' });
  });
  expect(again.gone).toEqual(['OldTitle', 'OldKeyword']);
});

it('a compressed XMP is saved readable, and loses only the title that changed', async () => {
  const bytes = buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /Metadata 60 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 300 300] >>' },
      { num: 3, body: '<< /Type /Page /Parent 2 0 R >>' },
      {
        num: 60,
        body: streamBody(
          '/Type /Metadata /Subtype /XML /Filter /FlateDecode',
          toLatin1(deflateSync(XMP)),
        ),
      },
    ],
    1,
  );
  for (const title of [undefined, 'New']) {
    const doc = await PdfDocument.open(bytes);
    if (title) writeMetadata(doc, { title });
    const saved = toLatin1(doc.save());
    doc.dispose();
    expect(saved).toContain('KeptRights');
    expect(saved.includes('OldTitle')).toBe(!title);
  }
});

/** `bytes` after one command in the text editor, saved as the editor saves. */
async function edited(
  bytes: Uint8Array,
  command: (page: ReturnType<typeof readPage>) => EditTextCommand | DeleteImageCommand,
): Promise<Uint8Array> {
  const session = await openForEditing(bytes);
  try {
    session.store.dispatch(command(readPage(session.store, 0)));
    return await serialize(session.doc);
  } finally {
    session.store.clearDocument();
    session.pdf.dispose();
  }
}
const retype = (from: string, nextText: string) => (page: ReturnType<typeof readPage>) =>
  new EditTextCommand({
    pageIndex: 0,
    runId: page.runs.find((run) => run.text.includes(from))!.id,
    nextText,
  });

it('changed text leaves its old words nowhere, also when saved in between', async () => {
  const once = await edited(tagged(), retype('Body1', 'Fresh'));
  expect(await gone(once)).toEqual(['Body1', 'ThumbOne', 'ActualOne', 'NameOne']);
  const twice = await edited(once, retype('Fresh', 'Later'));
  const doc = await PdfDocument.open(twice);
  expect(extractPageText(doc, 0)).toContain('Later');
  const pdf = readCanonicalPdf(twice);
  const drawings = pdf.numbers.filter(
    (num) =>
      pdf.object(num).stream && !/Width|BBox|XML/.test(JSON.stringify(pdf.object(num).value)),
  );
  // one drawing a page
  expect(
    drawings.filter(
      (num) => !/FontFile|Length1|CIDInit/.test(JSON.stringify(pdf.object(num).value)),
    ),
  ).toHaveLength(2);
  doc.dispose();
});

it('a deleted picture takes its alternative text along, not that of the others', async () => {
  const bytes = await edited(
    tagged(),
    (page) => new DeleteImageCommand({ pageIndex: 0, imageId: page.images[0]!.id }),
  );
  expect(await gone(bytes)).toEqual(['PixelOne', 'ThumbOne', 'ActualOne', 'AltOne', 'NameOne']);
});
