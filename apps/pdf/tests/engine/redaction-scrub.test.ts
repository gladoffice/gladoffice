// SPDX-License-Identifier: Apache-2.0
// What redaction and Remove metadata take out besides the page content
// (docs/spec/editors/pdf.md, What redaction and Remove metadata take out).
import { zipSync, zlibSync } from 'fflate';
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { applyRedactions, markAreaRedaction, onVisiblePage } from '@/engine/pdfium/redact';
import { createAnnotation, readAnnotations, ANNOT } from '@/engine/pdfium/annots';
import { clearMetadata, readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import { encryptDocument } from '@/engine/pdfium/security';
import { saveDocument } from '@/app/document/saveDocument';
import { extractPageText } from '@/engine/pdfium/text';
import { renderPage } from '@/engine/pdfium/render';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { get, readCanonicalPdf, type Value } from '@/engine/pdfdoc/compact';
import { createSelfSignedId, signDocument, verifySignatures } from '@/engine/sign';
import { addAttachment } from '@/engine/pdfium/attachments';
import { writeBookmarks } from '@/engine/pdfium/bookmarks';
import { makeFixture } from './helpers/fixtures';
import { applyPdfOps } from '@/headless/apply';
import { listPages } from '@/app/ai/read-lists';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';

const FONT = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
const thumb = (marker: string) =>
  streamBody('/Width 4 /Height 4 /ColorSpace /DeviceGray /BitsPerComponent 8', marker);

/**
 * Two pages, each with a thumbnail and a figure whose alternate text names it; with
 * `field`, a text field with a widget on each page.
 */
function taggedPdf(field = false): Uint8Array {
  const form = field ? '/AcroForm << /Fields [20 0 R] >>' : '';
  return buildClassicPdf(
    [
      {
        num: 1,
        body: `<< /Type /Catalog /Pages 2 0 R /StructTreeRoot 10 0 R /MarkInfo << /Marked true >> ${form} >>`,
      },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>' },
      {
        num: 3,
        body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 5 0 R /Resources << /Font << /F1 9 0 R >> >> /Thumb 7 0 R /StructParents 0 ${field ? '/Annots [21 0 R]' : ''} >>`,
      },
      {
        num: 4,
        body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 6 0 R /Resources << /Font << /F1 9 0 R >> >> /Thumb 8 0 R /StructParents 1 ${field ? '/Annots [22 0 R]' : ''} >>`,
      },
      {
        num: 5,
        body: streamBody(
          '',
          '/Figure << /MCID 0 >> BDC BT /F1 12 Tf 50 150 Td (Secret one) Tj ET EMC',
        ),
      },
      {
        num: 6,
        body: streamBody(
          '',
          '/Figure << /MCID 0 >> BDC BT /F1 12 Tf 50 150 Td (Keep two) Tj ET EMC',
        ),
      },
      { num: 7, body: thumb('THUMB_ONE_SECRT') },
      { num: 8, body: thumb('THUMB_TWO_KEEPS') },
      { num: 9, body: FONT },
      { num: 10, body: '<< /Type /StructTreeRoot /K 11 0 R >>' },
      {
        num: 11,
        body: '<< /Type /StructElem /S /Document /P 10 0 R /K [12 0 R 13 0 R] /Alt (DOC_ALT_SECRET) >>',
      },
      {
        num: 12,
        body: '<< /Type /StructElem /S /Figure /P 11 0 R /Pg 3 0 R /K [0 14 0 R] /Alt (ALT_ONE_SECRET) /ActualText (ACTUAL_ONE_SECRET) >>',
      },
      {
        num: 13,
        body: '<< /Type /StructElem /S /Figure /P 11 0 R /K << /Type /MCR /Pg 4 0 R /MCID 0 >> /Alt (ALT_TWO_KEEP) >>',
      },
      {
        // its own /Pg overrides the parent's: it is on page two
        num: 14,
        body: '<< /Type /StructElem /S /Span /P 12 0 R /Pg 4 0 R /K 1 /Alt (ALT_CHILD_KEEP) >>',
      },
      ...(field
        ? [
            { num: 20, body: '<< /FT /Tx /T (Shared) /V (FIELD_SECRET) /Kids [21 0 R 22 0 R] >>' },
            {
              num: 21,
              body: '<< /Type /Annot /Subtype /Widget /Parent 20 0 R /P 3 0 R /Rect [40 40 200 70] >>',
            },
            {
              num: 22,
              body: '<< /Type /Annot /Subtype /Widget /Parent 20 0 R /P 4 0 R /Rect [40 40 200 70] >>',
            },
          ]
        : []),
    ],
    1,
  );
}

/** Whether each page of saved bytes has a thumbnail (PDFium compresses their data). */
function thumbs(bytes: Uint8Array): boolean[] {
  const pdf = readCanonicalPdf(bytes);
  const deref = (value: Value | undefined) =>
    value?.kind === 'ref' ? pdf.object(value.num).value : value;
  const kids = deref(get(deref(get(deref(get(pdf.trailer, 'Root'))!, 'Pages'))!, 'Kids'));
  return kids?.kind === 'array' ? kids.items.map((page) => !!get(deref(page)!, 'Thumb')) : [];
}

it('redaction drops the thumbnail and alternate text of a redacted page and keeps the others', async () => {
  const doc = await PdfDocument.open(taggedPdf());
  markAreaRedaction(doc, 0, { left: 40, bottom: 140, right: 200, top: 170 });
  expect(applyRedactions(doc)).toBe(1);
  const bytes = doc.save();
  doc.dispose();
  const saved = toLatin1(bytes);
  for (const gone of ['ALT_ONE_SECRET', 'ACTUAL_ONE_SECRET', 'DOC_ALT_SECRET'])
    expect(saved).not.toContain(gone);
  expect(saved).toContain('ALT_TWO_KEEP');
  expect(saved).toContain('ALT_CHILD_KEEP');
  expect(thumbs(bytes)).toEqual([false, true]);
});

it("redaction scrubs every page a removed field's widgets were on", async () => {
  const doc = await PdfDocument.open(taggedPdf(true));
  markAreaRedaction(doc, 0, { left: 30, bottom: 30, right: 210, top: 80 });
  applyRedactions(doc);
  const bytes = doc.save();
  doc.dispose();
  const saved = toLatin1(bytes);
  expect(saved).not.toContain('FIELD_SECRET');
  expect(saved).not.toContain('ALT_TWO_KEEP');
  expect(thumbs(bytes)).toEqual([false, false]);
});

it('a batch that redacts and then copies a page keeps no thumbnail of it', async () => {
  const result = await applyPdfOps(
    taggedPdf(),
    [
      {
        op: 'pdf_redact_area',
        areas: [{ page: 1, rect: { left: 40, bottom: 140, right: 200, top: 170 } }],
      },
      { op: 'pdf_pages_duplicate', pages: [1] },
    ],
    { readFile: () => new Uint8Array() },
  );
  expect(result).toMatchObject({ ok: true });
  expect(thumbs((result as { bytes: Uint8Array }).bytes)).toEqual([false, false, true]);
});

it('redaction drops hybrid XFA data', async () => {
  const source = buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /AcroForm 4 0 R /NeedsRendering false >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
      {
        num: 3,
        body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 6 0 R /Resources << /Font << /F1 9 0 R >> >> /Annots [7 0 R] >>',
      },
      { num: 4, body: '<< /Fields [7 0 R] /XFA 5 0 R >>' },
      {
        num: 5,
        body: streamBody(
          '',
          '<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/"><xfa:datasets xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/"><xfa:data><Name>XFA_VALUE_SECRET</Name></xfa:data></xfa:datasets></xdp:xdp>',
        ),
      },
      { num: 6, body: streamBody('', 'BT /F1 12 Tf 50 250 Td (Form) Tj ET') },
      {
        num: 7,
        body: '<< /Type /Annot /Subtype /Widget /FT /Tx /T (Name) /Rect [30 150 250 175] /P 3 0 R /V (XFA_VALUE_SECRET) /DA (/Helv 12 Tf 0 g) >>',
      },
      { num: 9, body: FONT },
    ],
    1,
  );
  const doc = await PdfDocument.open(source);
  markAreaRedaction(doc, 0, { left: 20, bottom: 140, right: 260, top: 185 });
  applyRedactions(doc);
  const saved = toLatin1(doc.save());
  doc.dispose();
  expect(saved).not.toContain('XFA_VALUE_SECRET');
  expect(saved).not.toMatch(/\/XFA\b/);
  expect(saved).not.toContain('/NeedsRendering');
});

it('rasterizing keeps unrelated annotations and honours the crop box origin', async () => {
  // the boxes are inherited from the page tree
  const source = buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      {
        num: 2,
        body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 400 400] /CropBox [100 100 300 300] >>',
      },
      {
        num: 3,
        body: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 9 0 R >> >> >>',
      },
      {
        // a black square at the crop box's top right, and text to redact at its bottom left
        num: 4,
        body: streamBody('', '0 g 260 260 40 40 re f BT /F1 12 Tf 110 110 Td (Secret) Tj ET'),
      },
      { num: 9, body: FONT },
    ],
    1,
  );
  let doc = await PdfDocument.open(source);
  expect(listPages(doc, [0])[0]!.box).toEqual({ left: 100, bottom: 100, right: 300, top: 300 });
  expect(onVisiblePage(doc, 0, { left: 10, bottom: 10, right: 50, top: 50 })).toBe(false);
  createAnnotation(doc, 0, {
    subtype: ANNOT.TEXT,
    rect: { left: 150, bottom: 200, right: 170, top: 220 },
    contents: 'KEEP_COMMENT',
  });
  markAreaRedaction(doc, 0, { left: 105, bottom: 105, right: 180, top: 125 });
  applyRedactions(doc, { rasterizePages: true, dpi: 72 });
  const saved = doc.save();
  doc.dispose();
  doc = await PdfDocument.open(saved);
  expect(extractPageText(doc, 0).trim()).toBe('');
  expect(readAnnotations(doc, 0).map((a) => a.contents)).toEqual(['KEEP_COMMENT']);
  // the square still sits at the top right of the visible page (200 x 200 points)
  const bmp = renderPage(doc, 0, { scale: 1, annotations: false });
  const at = (x: number, y: number) => bmp.data[(y * bmp.width + x) * 4]!;
  expect(at(bmp.width - 10, 10)).toBeLessThan(60);
  expect(at(bmp.width - 60, 60)).toBeGreaterThan(200);
  doc.dispose();
});

it('an area outside the crop box is refused', async () => {
  const doc = await PdfDocument.open(await makeFixture('text'));
  const { width, height } = doc.pageInfo(0);
  expect(onVisiblePage(doc, 0, { left: 10, bottom: 10, right: 50, top: 50 })).toBe(true);
  expect(
    onVisiblePage(doc, 0, {
      left: width + 10,
      bottom: height + 10,
      right: width + 50,
      top: height + 50,
    }),
  ).toBe(false);
  doc.dispose();
});

it('remove metadata drops the XMP and rewrites a signed PDF so no revision keeps the old Info', async () => {
  const doc = await PdfDocument.open(await makeFixture('text'));
  writeMetadata(doc, { author: 'INFO_AUTHOR_SECRET', title: 'INFO_TITLE_SECRET' });
  const withInfo = doc.save();
  doc.dispose();
  const { id } = await createSelfSignedId({ name: 'Metadata Test', password: 'test', days: 1 });
  const signedBytes = await signDocument(withInfo, { id, pageIndex: 0 });
  const signed = await PdfDocument.open(signedBytes);
  clearMetadata(signed);
  const saved = saveDocument(signed);
  signed.dispose();
  const text = toLatin1(saved);
  expect(text).not.toContain('INFO_AUTHOR_SECRET');
  expect(text).not.toContain('INFO_TITLE_SECRET');
  expect(text.match(/%%EOF/g)).toHaveLength(1);
  const reopened = await PdfDocument.open(saved);
  expect(readMetadata(reopened).author).toBe('');
  // the rewrite is what makes the signature invalid (the spec says so; the app asks first)
  expect(verifySignatures(reopened, saved)[0]?.intact).not.toBe(true);
  reopened.dispose();
});

it('remove metadata drops the XMP stream', async () => {
  const source = buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /Metadata 4 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
      { num: 3, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] >>' },
      {
        num: 4,
        body: streamBody(
          '/Type /Metadata /Subtype /XML',
          '<x:xmpmeta xmlns:x="adobe:ns:meta/"><dc:creator>XMP_AUTHOR_SECRET</dc:creator></x:xmpmeta>',
        ),
      },
    ],
    1,
  );
  const doc = await PdfDocument.open(source);
  clearMetadata(doc);
  const saved = toLatin1(saveDocument(doc));
  doc.dispose();
  expect(saved).not.toContain('XMP_AUTHOR_SECRET');
  expect(saved).not.toMatch(/\/Metadata\b/);
});

it('a redaction names every place that still holds the text', async () => {
  const doc = await PdfDocument.open(taggedPdf());
  writeMetadata(doc, { title: 'About SECRET One' });
  writeBookmarks(doc, [
    {
      title: 'Part',
      pageIndex: 0,
      children: [{ title: 'Secret', pageIndex: 0, children: [] }],
    },
  ]);
  addAttachment(doc, 'Secret one.txt', new TextEncoder().encode('Soup'));
  createAnnotation(doc, 1, {
    subtype: ANNOT.TEXT,
    rect: { left: 10, bottom: 10, right: 30, top: 30 },
    contents: 'see secret  one',
  });
  const source = doc.save();
  doc.dispose();
  const env = { readFile: () => new Uint8Array() };
  const find = { op: 'pdf_redact_text', page: 1, find: 'Secret one' };
  const area = {
    op: 'pdf_redact_area',
    areas: [{ page: 1, rect: { left: 40, bottom: 140, right: 200, top: 170 } }],
  };
  for (const op of [find, area]) {
    const result = await applyPdfOps(source, [op], env);
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    expect(result.warnings).toEqual([
      {
        code: 'redacted_text_elsewhere',
        message: expect.stringContaining('still in: bookmarks, properties, attachments, page 2 ('),
      },
    ]);
    // the warning does not repeat what was redacted
    expect(result.warnings[0]!.message).not.toContain('Secret one');
    // named, not removed
    const back = await PdfDocument.open(result.bytes!);
    expect(readMetadata(back).title).toBe('About SECRET One');
    back.dispose();
  }
  const cleared = [
    { op: 'pdf_metadata_set', title: '' },
    { op: 'pdf_bookmarks_set', items: [] },
    { op: 'pdf_attachment_remove', name: 'Secret one.txt' },
    { op: 'pdf_pages_delete', pages: [2] },
  ];
  expect(await applyPdfOps(source, [find, ...cleared], env)).toMatchObject({
    ok: true,
    warnings: [],
  });
});

it.each([
  ['plain', (xml: string) => streamBody('/Type /Metadata /Subtype /XML', xml)],
  [
    'compressed',
    (xml: string) =>
      streamBody(
        '/Type /Metadata /Subtype /XML /Filter /FlateDecode',
        toLatin1(zlibSync(new TextEncoder().encode(xml))),
      ),
  ],
])('a redaction names the %s XMP metadata that holds the text', async (_kind, stream) => {
  const source = buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /Metadata 4 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 300 300] >>' },
      {
        num: 3,
        body: '<< /Type /Page /Parent 2 0 R /Contents 5 0 R /Resources << /Font << /F1 6 0 R >> >> >>',
      },
      { num: 4, body: stream('<x:xmpmeta><dc:title>For Smith &amp; Co</dc:title></x:xmpmeta>') },
      { num: 5, body: streamBody('', 'BT /F1 12 Tf 50 150 Td (Smith & Co) Tj ET') },
      { num: 6, body: FONT },
    ],
    1,
  );
  const find = { op: 'pdf_redact_text', page: 1, find: 'Smith & Co' };
  const env = { readFile: () => source };
  expect(await applyPdfOps(source, [find], env)).toMatchObject({
    ok: true,
    warnings: [
      {
        code: 'redacted_text_elsewhere',
        message: expect.stringContaining('still in: properties ('),
      },
    ],
  });
  expect(await applyPdfOps(source, [find, { op: 'pdf_metadata_remove' }], env)).toMatchObject({
    ok: true,
    warnings: [],
  });
});

/** What a redaction of `find` warns of, in a one-page PDF that shows it. */
async function warned(
  find: string,
  { root = '', page = '', objects = [] as { num: number; body: string }[] },
  prepare?: (doc: PdfDocument) => void,
  password?: string,
): Promise<string> {
  let source = buildClassicPdf(
    [
      { num: 1, body: `<< /Type /Catalog /Pages 2 0 R ${root} >>` },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 300 300] >>' },
      {
        num: 3,
        body: `<< /Type /Page /Parent 2 0 R /Contents 5 0 R /Resources << /Font << /F1 6 0 R >> >> ${page} >>`,
      },
      { num: 5, body: streamBody('', `BT /F1 12 Tf 50 150 Td (${find}) Tj ET`) },
      {
        num: 6,
        body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      },
      ...objects,
    ],
    1,
  );
  if (prepare) {
    const doc = await PdfDocument.open(source);
    prepare(doc);
    source = doc.save();
    doc.dispose();
  }
  const op = { op: 'pdf_redact_text', page: 1, find };
  const result = await applyPdfOps(source, [op], { readFile: () => source, password });
  if (!result.ok) throw new Error(JSON.stringify(result.failure));
  return result.warnings.map((warning) => warning.message).join();
}

const xmp = (title: string) => `<x:xmpmeta><dc:title>${title}</dc:title></x:xmpmeta>`;
const xmpStream = (data: string, more = '') => ({
  num: 4,
  body: streamBody(`/Type /Metadata /Subtype /XML ${more}`, data),
});
const utf16 = (text: string) =>
  toLatin1(
    new Uint8Array(new Uint16Array([0xfeff, ...[...text].map((c) => c.charCodeAt(0))]).buffer),
  );

it.each([
  [
    'with an entity',
    'The "Fox" deal',
    xmpStream(xmp('The &quot;Fox&quot; deal')),
    'still in: properties (',
  ],
  [
    'with a character number',
    'The "Fox" deal',
    xmpStream(xmp('The &#x22;Fox&#34; deal')),
    'still in: properties (',
  ],
  ['in UTF-16', 'Smith Case', xmpStream(utf16(xmp('Smith Case'))), 'still in: properties ('],
  [
    'in a filter not read',
    'Smith Case',
    xmpStream('3c783e>', '/Filter /ASCIIHexDecode'),
    'the XMP metadata',
  ],
  ['cut off', 'Smith Case', xmpStream('<x:xmpmeta><dc:title>Smi'), 'the XMP metadata'],
])(
  'a redaction finds the text in XMP %s, or says it was not searched',
  async (_kind, find, stream, said) => {
    expect(await warned(find, { root: '/Metadata 4 0 R', objects: [stream] })).toContain(said);
    const onPage = await warned(find, { page: '/Metadata 4 0 R', objects: [stream] });
    expect(onPage).toContain(said);
  },
);

it('a redaction says that the XMP of a protected PDF was not searched', async () => {
  const objects = [xmpStream(xmp('Smith Case'))];
  const protect = (doc: PdfDocument) =>
    encryptDocument(doc, { userPassword: 'u', ownerPassword: 'o' });
  expect(await warned('Smith Case', { root: '/Metadata 4 0 R', objects }, protect, 'o')).toBe(
    'these were not searched for the redacted text: the XMP metadata',
  );
  expect(await warned('Smith Case', {}, protect, 'o')).toBe('');
});

it('an attached file counts as searched only when its text is surely read', async () => {
  const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
  const files: [string, Uint8Array][] = [
    ['a.csv', bytes('Name;M\xfcller')],
    ['b.txt', new Uint8Array([0xd5, 0xc5, 0xce, 0xb0])],
    ['c.rtf', bytes("{\\rtf1 M\\'fcller}")],
    ['d.eml', bytes('Content-Transfer-Encoding: base64\n\nU21pdGg=')],
    ['e.html', bytes('<p>M&uuml;ller</p>')],
    ['f.txt', new TextEncoder().encode('Soup, soupe à l’oignon')],
    ['g.txt', bytes(utf16('Soup'))],
    ['h.xml', bytes('<a>Soup</a>')],
    ['i.log', bytes('{"user":"M\\u00fcller"}')],
  ];
  const attach = (list: [string, Uint8Array][]) => (doc: PdfDocument) => {
    for (const [name, data] of list) addAttachment(doc, name, data);
  };
  expect(await warned('Smith Case', {}, attach(files))).toBe(
    'these were not searched for the redacted text: "a.csv", "b.txt", "c.rtf", "d.eml", "e.html", "i.log"',
  );
  for (const file of [
    ['g.txt', bytes(utf16('the Smith Case'))],
    ['h.xml', bytes('<a>Smith&#32;Case</a>')],
    ['i.html', bytes('<p>Smith Case</p>')],
  ] as [string, Uint8Array][])
    expect(await warned('Smith Case', {}, attach([file]))).toContain('still in: attachments (');
  const accents = new TextEncoder().encode('Müller'.normalize('NFD'));
  expect(await warned('M\xfcller', {}, attach([['k.txt', accents]]))).toContain('attachments (');
  // a spreadsheet's export doubles the quotes of a cell
  for (const name of ['j.txt', 'j.csv', 'j.tsv'])
    expect(
      await warned('The "Fox" deal', {}, attach([[name, bytes('Case\t"The ""Fox"" deal"')]])),
    ).toContain('still in: attachments (');
  const protect = (doc: PdfDocument) => {
    attach([['Smith Case.txt', bytes('Soup')]])(doc);
    encryptDocument(doc, { userPassword: 'u', ownerPassword: 'o' });
  };
  expect(await warned('Smith Case', {}, protect, 'o')).toContain('still in: attachments (');
});

it.each([
  [
    'of a note',
    {
      page: '/Annots [<< /Type /Annot /Subtype /FileAttachment /Rect [10 10 30 30] /FS 11 0 R >>]',
    },
  ],
  ['associated with the document', { root: '/AF [11 0 R]' }],
  ['associated with a page', { page: '/AF 11 0 R' }],
])('a redaction searches or names a file %s', async (_where, at) => {
  const file = (name: string, text: string) => [
    { num: 11, body: `<< /Type /Filespec /F (${name}) /EF << /F 12 0 R >> >>` },
    { num: 12, body: streamBody('/Type /EmbeddedFile', text) },
  ];
  const said = (name: string, text: string) =>
    warned('Smith Case', { ...at, objects: file(name, text) });
  expect(await said('a.txt', 'About the Smith Case')).toContain('still in: attachments (');
  expect(await said('a.txt', 'Soup')).toBe('');
  expect(await said('a.docx', 'PK')).toBe(
    'these were not searched for the redacted text: "a.docx"',
  );
});

it('a redaction finds the text in the XMP of a picture', async () => {
  const objects = [
    {
      num: 7,
      body: streamBody(
        '/Type /XObject /Subtype /Image /Width 1 /Height 1 /BitsPerComponent 8 /ColorSpace /DeviceGray /Metadata 4 0 R',
        'x',
      ),
    },
    xmpStream(xmp('Smith Case')),
  ];
  expect(await warned('Smith Case', { page: '/PieceInfo 7 0 R', objects })).toContain(
    'still in: properties (',
  );
});

it('a note without a file is not named by a redaction', async () => {
  const page = '/Annots [<< /Type /Annot /Subtype /FileAttachment /Rect [10 10 30 30] >>]';
  expect(await warned('Smith Case', { page })).toBe('');
});

it('a redaction finds an XMP title that is a part of the redacted line', async () => {
  const objects = [xmpStream(xmp('John Smith'))];
  const said = await warned('Contract with John Smith of May', {
    root: '/Metadata 4 0 R',
    objects,
  });
  expect(said).toContain('still in: properties (');
});

it('a redaction names a file without the redacted words in its name', async () => {
  const said = await warned('Smith Case', {}, (doc) => {
    addAttachment(doc, 'Smith case 2 (Smith).docx', new TextEncoder().encode('PK'));
  });
  expect(said).toContain('still in: attachments (');
  expect(said).toMatch(/not searched for the redacted text: "… 2 \(…\)\.docx"$/);
});

it('properties that hold the text are not also listed as not searched', async () => {
  const said = await warned(
    'Smith Case',
    { root: '/Metadata 4 0 R', objects: [xmpStream('<x')] },
    (doc) => writeMetadata(doc, { title: 'Smith Case' }),
  );
  expect(said).toContain('still in: properties (');
  expect(said).not.toContain('not searched');
});

it('a redaction names the attached files it could not search', async () => {
  const doc = await PdfDocument.open(taggedPdf());
  const text = new TextEncoder();
  addAttachment(doc, 'notes.txt', text.encode('Soup'));
  addAttachment(doc, 'report.docx', zipSync({ 'word/document.xml': text.encode('Secret one') }));
  addAttachment(doc, 'old.pdf', text.encode('%PDF-1.7 Soup'));
  const source = doc.save();
  doc.dispose();
  const find = { op: 'pdf_redact_text', page: 1, find: 'Secret one' };
  expect(await applyPdfOps(source, [find], { readFile: () => source })).toMatchObject({
    ok: true,
    warnings: [
      {
        code: 'redacted_text_elsewhere',
        message: 'these were not searched for the redacted text: "old.pdf", "report.docx"',
      },
    ],
  });
});

it('an attachment without a file does not stop a redaction', async () => {
  const source = buildClassicPdf(
    [
      {
        num: 1,
        body: '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(a.txt) 7 0 R] >> >> >>',
      },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 300 300] >>' },
      {
        num: 3,
        body: '<< /Type /Page /Parent 2 0 R /Contents 5 0 R /Resources << /Font << /F1 6 0 R >> >> >>',
      },
      { num: 5, body: streamBody('', 'BT /F1 12 Tf 50 150 Td (Alice Smith) Tj ET') },
      { num: 6, body: FONT },
      { num: 7, body: '<< /Type /Filespec /F (a.txt) /UF (a.txt) >>' },
    ],
    1,
  );
  const op = { op: 'pdf_redact_text', page: 1, find: 'Alice Smith' };
  expect(await applyPdfOps(source, [op], { readFile: () => source })).toMatchObject({
    ok: true,
    warnings: [],
  });
});
