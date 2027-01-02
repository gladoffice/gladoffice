// SPDX-License-Identifier: Apache-2.0
// Where redacted text still stands (docs/spec/editors/pdf.md, What redaction and Remove
// metadata take out): every place is searched for certain, or named as not searched.
import { zlibSync } from 'fflate';
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { addAttachment } from '@/engine/pdfium/attachments';
import { writeMetadata } from '@/engine/pdfium/metadata';
import { encryptDocument } from '@/engine/pdfium/security';
import { findTextPlaces, placesNote } from '@/engine/pdfium/text-places';
import { fromLatin1, toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { buildClassicPdf, buildXrefStreamPdf, streamBody } from './text/pdfFixtures';

type Obj = { num: number; body: string };
interface Parts {
  root?: string;
  page1?: string;
  page2?: string;
  more?: Obj[];
}
const W = 'Smith Case';
const objects = ({ root = '', page1 = '', page2 = '', more = [] }: Parts): Obj[] => [
  { num: 1, body: `<< /Type /Catalog /Pages 2 0 R ${root} >>` },
  { num: 2, body: '<< /Type /Pages /Kids [3 0 R 7 0 R] /Count 2 /MediaBox [0 0 300 300] >>' },
  {
    num: 3,
    body: `<< /Type /Page /Parent 2 0 R /Contents 5 0 R /Resources << /Font << /F1 6 0 R >> >> ${page1} >>`,
  },
  { num: 5, body: streamBody('', 'BT /F1 12 Tf 50 150 Td (Soup) Tj ET') },
  { num: 6, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
  { num: 7, body: `<< /Type /Page /Parent 2 0 R ${page2} >>` },
  ...more,
];
const pdf = (parts: Parts) => buildClassicPdf(objects(parts), 1);

/** The places as a short line: `bookmarks, 2 ? "a.docx"`; what follows `?` was not searched. */
async function places(source: Uint8Array, terms = [W], password?: string): Promise<string> {
  const doc = await PdfDocument.open(source, password);
  try {
    const list = await findTextPlaces(doc, terms);
    const left = list.filter((place) => typeof place !== 'object').join(', ');
    const rest = list.flatMap((place) =>
      typeof place === 'object'
        ? [place.file ? JSON.stringify(place.file) : `${place.unsearched}`]
        : [],
    );
    return [left, ...(rest.length ? [`? ${rest.join(', ')}`] : [])].join(' ').trim();
  } finally {
    doc.dispose();
  }
}

const utf8 = (text: string) => toLatin1(new TextEncoder().encode(text));
const utf16 = (text: string, big = false) => {
  const units = [0xfeff, ...Array.from({ length: text.length }, (_, i) => text.charCodeAt(i))];
  const pair = (unit: number) => [unit & 255, unit >> 8];
  return units
    .flatMap((unit) => (big ? pair(unit).reverse() : pair(unit)))
    .map((byte) => String.fromCharCode(byte))
    .join('');
};
const flate = (text: string) => toLatin1(zlibSync(fromLatin1(text)));
const hex = (text: string) =>
  [...text].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');

// --- XMP -------------------------------------------------------------------
const META = '/Type /Metadata /Subtype /XML';
const xmp = (title: string) =>
  `<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${title}</rdf:li></rdf:Alt></dc:title></x:xmpmeta>`;
const picture = (dict: string, data = 'x') =>
  streamBody(
    `/Type /XObject /Subtype /Image /Width 1 /Height 1 /BitsPerComponent 8 /ColorSpace /DeviceGray ${dict}`,
    data,
  );
/** The gamma and the pixel size, each one number. */
const GAMMA = [
  'Exif\0\0MM\0*\0\0\0\x08\0\x05',
  '\x03\x01\0\x05\0\0\0\x01\0\0\0\x4a',
  '\x03\x03\0\x01\0\0\0\x01\0\0\0\0',
  '\x51\x10\0\x01\0\0\0\x01\x01\0\0\0',
  '\x51\x11\0\x04\0\0\0\x01\0\0\x0e\xc4',
  '\x51\x12\0\x04\0\0\0\x01\0\0\x0e\xc4',
  '\0\0\0\0\0\x01\x86\xa0\0\0\xb1\x8f',
].join('');
const jpeg = (marker: number, data: string) =>
  `\xff\xd8\xff${String.fromCharCode(marker, 0, data.length + 2)}${data}\xff\xda\0\x02\xff\xd9`;

it.each([
  ['plain', xmp(W), '', 'properties'],
  ['of another title', xmp('Other'), '', ''],
  ['in UTF-8', utf8(xmp('Müller')), '', 'properties', 'Müller'],
  ['with a byte order mark', utf8('\ufeff' + xmp(W)), '', 'properties'],
  ['in UTF-16', utf16(xmp(W)), '', 'properties'],
  ['in UTF-16 big-endian', utf16(xmp(W), true), '', 'properties'],
  ['in UTF-16 without a mark', utf16(xmp(W)).slice(2), '', '? properties'],
  ['with a decimal reference', xmp('M&#252;ller'), '', 'properties', 'Müller'],
  ['with a hexadecimal reference', xmp('M&#xFC;ller'), '', 'properties', 'Müller'],
  ['with a letter as a reference', xmp('Smi&#116;h Case'), '', 'properties'],
  ['with an apostrophe', xmp('O&apos;Brien'), '', 'properties', "O'Brien"],
  ['with quotes', xmp('The &quot;Fox&quot; deal'), '', 'properties', 'The "Fox" deal'],
  ['in an attribute', '<a dc:title="Smith &#x43;ase"/>', '', 'properties'],
  ['split by CDATA', xmp('Smi<![CDATA[th Case]]>'), '', 'properties'],
  [
    'with an entity of its own',
    `<!DOCTYPE a [<!ENTITY c "Smith">]><a>&c; Case</a>`,
    '',
    '? properties',
  ],
  [
    'whose title is in a longer line',
    xmp('John Smith'),
    '',
    'properties',
    'With John Smith of May',
  ],
  ['compressed', flate(xmp(W)), '/Filter /FlateDecode', 'properties'],
  [
    'in two filters',
    hex(flate(xmp(W))) + '>',
    '/Filter [/ASCIIHexDecode /FlateDecode]',
    // PDFium leaves the filters of XMP out of its save, but not the filtering
    '? properties',
  ],
  ['cut off', xmp(W).slice(0, 80), '', '? properties'],
  ['empty', '', '', '? properties'],
  ['with zeros behind', xmp('Other') + '\0\0', '', '? properties'],
])('XMP %s', async (_kind, data, filter, said, term = W) => {
  const stream = { num: 13, body: streamBody(`${META} ${filter}`, data) };
  const untyped = { num: 13, body: streamBody(filter, data) };
  const image = { num: 12, body: picture('/Metadata 13 0 R') };
  const font = '/Font << /F2 << /Type /Font /FontDescriptor << /FontFile2 14 0 R >> >> >>';
  for (const [at, parts] of Object.entries({
    page: { page1: '/Metadata 13 0 R', more: [stream] },
    picture: { page2: '/Resources << /XObject << /I 12 0 R >> >>', more: [image, stream] },
    font: {
      page2: `/Resources << ${font} >>`,
      more: [{ num: 14, body: streamBody('/Metadata 13 0 R', 'x') }, stream],
    },
    document: { root: '/Metadata 13 0 R', more: [stream] },
  }))
    expect(`${at}: ${await places(pdf(parts), [term])}`).toBe(`${at}: ${said}`);
  const noType = await places(pdf({ page1: '/Metadata 13 0 R', more: [untyped] }), [term]);
  expect(noType).toBe(filter.includes('[') ? 'properties' : said);
});

it('the XMP of a protected PDF is named, and not beside properties that hold the text', async () => {
  const doc = await PdfDocument.open(
    pdf({ root: '/Metadata 13 0 R', more: [{ num: 13, body: streamBody(META, xmp(W)) }] }),
  );
  addAttachment(doc, 'a.txt', new TextEncoder().encode(W));
  encryptDocument(doc, { userPassword: 'u', ownerPassword: 'o' });
  expect(await places(doc.save(), [W], 'o')).toBe('attachments ? properties');
  writeMetadata(doc, { title: W });
  expect(await places(doc.save(), [W], 'o')).toBe('properties, attachments');
  doc.dispose();
});

// --- attached files -----------------------------------------------------------
const attached = (file: string, data: string, dict = ''): Obj[] => [
  { num: 11, body: `<< /Type /Filespec /F (${file}) /EF << /F 14 0 R >> >>` },
  { num: 14, body: streamBody(`/Type /EmbeddedFile ${dict}`, data) },
];
const runs = '<w:p><w:r><w:t>The Smi</w:t></w:r><w:r><w:t>th Case</w:t></w:r></w:p>';
const cut = flate(Array.from({ length: 60 }, (_, i) => `${i * 7919} soup`).join('\n'));

it.each([
  ['a.txt', 'About the smith\r\n case', '', 'attachments'],
  ['a.txt', 'Soup', '', ''],
  ['a.txt', '', '', ''],
  ['A.TXT', utf16('About the Smith Case'), '', 'attachments'],
  ['a.txt', utf8('Müller'.normalize('NFD')), '', 'attachments', 'Müller'],
  ['a.txt', utf8('Sm\u00adith\u00a0Case'), '', 'attachments'],
  ['a.txt', 'M\xfcller', '', '? "a.txt"', 'Müller'],
  ['a.txt', '\xd5\xc5\xce\xb0', '', '? "a.txt"', '张伟'],
  ['a.csv', 'Case;Sum\r\n"The ""Fox"" deal";12', '', 'attachments', 'The "Fox" deal'],
  ['a.tsv', 'Case\tSum\r\n"The ""Fox"" deal"\t12', '', 'attachments', 'The "Fox" deal'],
  ['a.txt', flate('About the Smith Case'), '/Filter /FlateDecode', 'attachments'],
  ['a.txt', flate('Soup') + '\r\n', '/Filter /FlateDecode', ''],
  ['a.txt', cut.slice(0, -40), '/Filter /FlateDecode', '? "a.txt"'],
  ['a.txt', flate(`Smith Case${'\n'.repeat(17_000_000)}`), '/Filter /FlateDecode', '? "a.txt"'],
  ['a.xml', runs, '', '? "a.xml"'],
  ['a.xml', '<!DOCTYPE p [<!ENTITY nbsp "&#160;">]><p>Smith&nbsp;Case</p>', '', '? "a.xml"'],
  ['a.html', '<p>M&uuml;ller</p>', '', '? "a.html"', 'Müller'],
  ['a.rtf', "{\\rtf1 M\\'fcller}", '', '? "a.rtf"', 'Müller'],
  ['a.eml', 'Content-Transfer-Encoding: base64\n\nU21pdGg=', '', '? "a.eml"'],
  ['a.log', '{"user":"M\\u00fcller"}', '', '? "a.log"', 'Müller'],
  ['a.docx', 'PK\x03\x04', '', '? "a.docx"'],
  ['in.pdf', '%PDF-1.7', '', '? "in.pdf"'],
  ['', W, '', '? attachments'],
  ['Smith case 2 \\(Smith\\).docx', 'PK', '', 'attachments ? "… … 2 (…).docx"'],
])('an attached %s that reads %j', async (file, data, dict, said, term = W) => {
  const note =
    '/Annots [<< /Type /Annot /Subtype /FileAttachment /Rect [10 10 30 30] /FS 11 0 R >>]';
  for (const at of [
    { root: '/Names << /EmbeddedFiles << /Names [(x) 11 0 R] >> >>' },
    { root: '/AF [11 0 R]' },
    { page1: '/AF 11 0 R' },
    { page2: note },
  ])
    expect(await places(pdf({ ...at, more: attached(file, data, dict) }), [term])).toBe(said);
});

// --- every other place ------------------------------------------------------------
const annot = (body: string) => ({
  page2: `/Annots [<< /Type /Annot /Rect [9 9 90 30] ${body} >>]`,
});
const field = (body: string) => ({
  root: '/AcroForm << /Fields [10 0 R] /DR << /Font << /Helv 6 0 R >> >> /DA (/Helv 10 Tf 0 g) >>',
  page2: '/Annots [10 0 R]',
  more: [
    { num: 10, body: `<< /Type /Annot /Subtype /Widget /Rect [10 10 90 30] /T (A) ${body} >>` },
  ],
});
const outline = (item: string) => ({
  root: '/Outlines 20 0 R',
  more: [
    { num: 20, body: '<< /Type /Outlines /First 21 0 R /Last 21 0 R /Count 1 >>' },
    { num: 21, body: `<< /Parent 20 0 R ${item} >>` },
  ],
});
const FONTS = '/Resources << /Font << /F1 6 0 R >> >>';
const drawn = (num: number, text = '', resources = FONTS): Obj => ({
  num,
  body: streamBody(
    `/Type /XObject /Subtype /Form /BBox [0 0 9 9] ${resources}`,
    text ? `BT /F1 12 Tf 9 9 Td (${text}) Tj ET` : '',
  ),
});
const TEXT = '/FT /Tx';

const PLACES: [string, Parts, string, string?][] = [
  ['nothing', {}, ''],
  ['a field value', field(`${TEXT} /V (${W})`), '2'],
  // PDFium draws the field anew from it
  ['a field value that is a stream', field(`${TEXT} /V 16 0 R`), '2'],
  ['a default value that is a stream', field(`${TEXT} /DV 16 0 R`), '? 2'],
  ['a default value', field(`${TEXT} /DV (${W}) /V (Other)`), '2'],
  ['a choice not taken', field(`/FT /Ch /Ff 131072 /Opt [(${W}) (Other)] /V (Other)`), '2'],
  ['an export value', field(`/FT /Ch /Opt [[(${W}) (Shown)] [(b) (Other)]] /V (b)`), '2'],
  ['two chosen', field(`/FT /Ch /Ff 2097152 /Opt [(a) (b)] /V [(b) (${W})]`), '2'],
  ['the state of a button', field('/FT /Btn /V /Smith#20Case'), '2'],
  [
    'a state not chosen',
    { ...field('/FT /Btn /AP << /N << /Smith#20Case 15 0 R /Off 15 0 R >> >>') },
    '2',
  ],
  ['a tooltip', field(`${TEXT} /TU (Client Smith Case)`), '2'],
  ['a field name', field(`${TEXT} /TM (${W})`), '2'],
  ['a caption', field(`/FT /Btn /MK << /CA (${W}) >>`), '2'],
  ['a script of a field', field(`${TEXT} /AA << /F << /S /JavaScript /JS (a="${W}") >> >>`), '2'],
  ['a note', annot(`/Subtype /Text /Contents (see smith  case)`), '2'],
  ['the author of a note', annot(`/Subtype /Text /T (${W}) /Contents (hi)`), '2'],
  ['the subject of a note', annot(`/Subtype /Text /Subj (${W}) /Contents (hi)`), '2'],
  ['a note that says something else', annot('/Subtype /Text /Contents (hi)'), ''],
  [
    'rich text split by a tag',
    annot('/Subtype /FreeText /RC (<p>Smi<b>th</b> <i>Case</i></p>)'),
    '2',
  ],
  ['rich text not well-formed', annot('/Subtype /FreeText /RC (<p>Smi<b>)'), '? 2'],
  ['a link', annot(`/Subtype /Link /A << /S /URI /URI (mailto:${W}) >>`), '2'],
  [
    'an escaped link',
    annot('/Subtype /Link /A << /S /URI /URI (x:?a=M%C3%BCller+B) >>'),
    '2',
    'Müller B',
  ],
  [
    'a link to a file outside',
    annot(`/Subtype /Link /A << /S /Launch /F << /Type /Filespec /F (${W}.txt) >> >>`),
    '2',
  ],
  ['a note without its file', annot('/Subtype /FileAttachment'), ''],
  ['a stamp drawn without words', annot('/Subtype /Stamp /AP << /N 15 0 R >>'), ''],
  ['a stamp drawn with words', annot('/Subtype /Stamp /AP << /N 17 0 R >>'), '2'],
  ['a button drawn with words', field('/FT /Btn /Ff 65536 /AP << /N 17 0 R >>'), '2'],
  ['a field drawn otherwise than its value', field(`${TEXT} /V (x) /AP << /N 17 0 R >>`), '2'],
  ['a form no page draws', { page2: '/Resources << /XObject << /X 17 0 R >> >>' }, '2'],
  ['a form in a form', { page2: '/Resources << /XObject << /X 18 0 R >> >>' }, '2'],
  [
    'a pattern',
    {
      page2: '/Resources << /Pattern << /P 19 0 R >> >>',
      more: [
        {
          num: 19,
          body: streamBody(
            `/PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 9 9] /XStep 9 /YStep 9 ${FONTS}`,
            `BT /F1 12 Tf 9 9 Td (${W}) Tj ET`,
          ),
        },
      ],
    },
    '2',
  ],
  [
    'a field on no page whose sibling is on one',
    {
      root: '/AcroForm << /Fields [20 0 R] >>',
      page2: '/Annots [21 0 R]',
      more: [
        { num: 20, body: '<< /T (a) /Kids [21 0 R 22 0 R] >>' },
        { num: 21, body: '<< /Subtype /Widget /Rect [9 9 90 30] /T (b) /FT /Tx /Parent 20 0 R >>' },
        { num: 22, body: `<< /T (c) /FT /Tx /V (${W}) /Parent 20 0 R >>` },
      ],
    },
    'properties',
  ],
  ['a sound', annot('/Subtype /Sound /Sound 16 0 R'), '? 2'],
  ['a bookmark', outline(`/Title (${W})`), 'bookmarks'],
  ['a bookmark in a longer line', outline('/Title (John Smith)'), 'bookmarks', 'With John Smith'],
  ['a bookmark in PDFDocEncoding', outline('/Title (Smith\\220s)'), 'bookmarks', 'Smith’s'],
  ['a bookmark in UTF-8', outline('/Title <efbbbf4dc3bc6c6c6572>'), 'bookmarks', 'Müller'],
  ['the link of a bookmark', outline(`/Title (x) /A << /S /URI /URI (${W}) >>`), 'bookmarks'],
  [
    'a destination',
    { root: `/Names << /Dests << /Names [(${W}) [3 0 R /Fit]] >> >>` },
    'bookmarks',
  ],
  ['an old destination', { root: '/Dests << /Smith#20Case [3 0 R /Fit] >>' }, 'bookmarks'],
  ['a script', { root: `/OpenAction << /S /JavaScript /JS (${W}) >>` }, 'properties'],
  ['a script in a stream', { root: '/OpenAction << /S /JavaScript /JS 16 0 R >>' }, '? properties'],
  ['a page label', { root: `/PageLabels << /Nums [0 << /P (${W}) >>] >>` }, 'properties'],
  [
    'an alternative text',
    { root: `/StructTreeRoot << /K << /S /Figure /Pg 7 0 R /Alt (${W}) >> >>` },
    '2',
  ],
  ['a layer', { page1: `/X << /Type /OCG /Name (${W}) >>` }, '1'],
  ["a program's own data", { page1: '/PieceInfo << /Ai << /Private 16 0 R >> >>' }, '? 1'],
  ['data no one knows', { root: '/Odd [16 0 R]' }, '? properties'],
];

it.each(PLACES)('%s', async (_place, parts, said, term = W) => {
  const more = [
    ...(parts.more ?? []),
    drawn(15),
    drawn(17, W),
    drawn(18, '', '/Resources << /XObject << /X 17 0 R >> >>'),
    { num: 16, body: streamBody('/Private true', W) },
  ];
  expect(await places(pdf({ ...parts, more }), [term])).toBe(said);
});

it.each([
  ['XMP', jpeg(0xe1, `http://ns.adobe.com/xap/1.0/\0${xmp('x')}`), '/DCTDecode', '? properties'],
  ['Exif', jpeg(0xe1, 'Exif\0\0MM'), '/DCTDecode', '? properties'],
  ['Exif of numbers, as Word writes it', jpeg(0xe1, GAMMA), '/DCTDecode', ''],
  ['bytes after the numbers', jpeg(0xe1, `${GAMMA}${W}`), '/DCTDecode', '? properties'],
  // two entries with one value: it is counted once
  [
    'bytes after a shared number',
    jpeg(
      0xe1,
      `Exif\0\0MM\0*\0\0\0\x08\0\x02\x01\x1a\0\x05\0\0\0\x01\0\0\0\x26\x01\x1b\0\x05\0\0\0\x01\0\0\0\x26\0\0\0\0\0\0\0\x60\0\0\0\x01${W.slice(0, 8)}`,
    ),
    '/DCTDecode',
    '? properties',
  ],
  ['a short word after the numbers', jpeg(0xe1, `${GAMMA}Kim`), '/DCTDecode', '? properties'],
  [
    'a word beside a short number',
    jpeg(0xe1, GAMMA.replace('\x01\x01\0\0\0', '\x01\x01Kim')),
    '/DCTDecode',
    '? properties',
  ],
  ['a comment after the numbers', jpeg(0xe1, GAMMA) + jpeg(0xfe, W), '/DCTDecode', '? properties'],
  [
    'a word among the numbers',
    jpeg(0xe1, GAMMA.replace('\x51\x10\0\x01', '\x51\x10\0\x02')),
    '/DCTDecode',
    '? properties',
  ],
  ['a comment', jpeg(0xfe, W), '/DCTDecode', '? properties'],
  ['only a picture', jpeg(0xe0, 'JFIF\0'), '/DCTDecode', ''],
  ['more than one filter', 'x', '[/FlateDecode /DCTDecode]', '? properties'],
  ['a JPEG 2000 with XMP', '\0\0\0\x20uuid', '/JPXDecode', '? properties'],
  ['no JPEG', `http://ns.adobe.com/ ${W}`, '/RunLengthDecode', ''],
])('a picture whose own bytes hold %s', async (_kind, data, filter, said) => {
  const more = [{ num: 12, body: picture(`/Filter ${filter}`, data) }];
  const page2 = '/Resources << /XObject << /I 12 0 R >> >>';
  expect(await places(pdf({ page2, more }))).toBe(said);
});

it.each([
  ['Exif', '/F /DCT', jpeg(0xe1, `Exif\0\0MM${W}`), '? properties'],
  ['a comment', '/Filter [/DCTDecode]', jpeg(0xfe, W), '? properties'],
  ['more than one filter', '/F [/A85 /DCT]', 'x~>', '? properties'],
  ['Exif of numbers', '/F /DCT', jpeg(0xe1, GAMMA), ''],
  ['only a picture', '/F /DCT', jpeg(0xe0, 'JFIF\0'), ''],
])('a picture inside a drawing that holds %s', async (_kind, filter, data, said) => {
  const inline = `q BI /W 1 /H 1 /BPC 8 /CS /G ${filter} ID ${data} EI Q`;
  const own = [{ num: 12, body: streamBody('/Filter /FlateDecode', flate(inline)) }];
  expect(await places(pdf({ page2: '/Contents [12 0 R]', more: own }))).toBe(said);
  const inForm = [
    { num: 12, body: streamBody('/Type /XObject /Subtype /Form /BBox [0 0 9 9]', inline) },
  ];
  const page2 = '/Resources << /XObject << /X 12 0 R >> >>';
  expect(await places(pdf({ page2, more: inForm }))).toBe(said);
});

it('a page whose drawing cannot be read is named', async () => {
  const more = [{ num: 12, body: streamBody('', 'BI /F /DCT ID x') }];
  expect(await places(pdf({ page2: '/Contents 12 0 R', more }))).toBe('? 2');
});

it('dates, ids and font settings are not taken for text', async () => {
  const parts = {
    ...field(`${TEXT} /V (x) /DA (/Helv 12 Tf 0 g) /M (D:20261224120000Z) /NM (abc-12)`),
    root: '/Lang (en-US) /Dests << /a [3 0 R /XYZ 0 12 0] >>',
  };
  expect(await places(pdf(parts), ['12', 'en', 'Fit', 'XYZ', 'Helv'])).toBe('');
});

it('damaged and odd files are read, or every place is named', async () => {
  const more = attached('a.docx', 'PK');
  const all = '? attachments, bookmarks, 1, 2, properties';
  const deep = '['.repeat(120) + ']'.repeat(120);
  for (const odd of ['<< /A 1 /B [1.2.3 --5 1e5] >>', '<< /A <4x1> >>', deep]) {
    const said = await places(pdf({ root: `/AF [11 0 R] /Odd ${odd}`, more }));
    expect(['? "a.docx"', all]).toContain(said);
  }
  const text = toLatin1(pdf({ root: `/AF [11 0 R] /Odd (${W})`, more }));
  const broken = text
    .replace(/startxref\n\d+/, 'startxref\n7')
    .replace(/\d{10} 00000 n/g, '0000000099 00000 n');
  expect(await places(fromLatin1(broken))).toBe('properties ? "a.docx"');
});

it.each([
  ['O’Brien', "Offer to O'Brien, May"],
  ["O'Brien", 'O’Brien'],
  ['Smith–Jones', 'Smith-Jones, May'],
  ['Smith-Jones', 'SmithJones'],
  ['Hauptstraße 5', 'HAUPTSTRASSE 5'],
  ['İstanbul', 'to istanbul'],
  ['Istanbul', 'İSTANBUL'],
  ['ΟΔΟΣ', 'οδος 5'],
  ['Griffin', 'Griﬃn'],
  ['Smithson', 'Smith\u00adson'],
  ['Smithson', 'we met Smith-\r\nson in May'],
  ['the “Fox” deal', 'The "Fox" Deal'],
])('%j is found as %j', async (term, written) => {
  const title = `/Title <${hex(utf16(written, true))}>`;
  expect(await places(pdf(outline(title)), [term])).toBe('bookmarks');
});

it('a word hyphenated over two lines of a page is found', async () => {
  const data = 'BT /F1 12 Tf 20 150 Td (we met Smith-) Tj 0 -14 Td (son in May) Tj ET';
  const page2 = '/Resources << /Font << /F1 6 0 R >> >> /Contents 13 0 R';
  const more = [{ num: 13, body: streamBody('', data) }];
  expect(await places(pdf({ page2, more }), ['Smithson'])).toBe('2');
});

it('all terms are looked for, whatever signs they hold', async () => {
  const terms = ['none', 'a', '$5 (x|y)', 'C:\\dir', '...'];
  expect(await places(pdf(annot('/Subtype /Text /Contents (for $5 \\(X|Y\\))')), terms)).toBe('2');
  expect(await places(pdf(annot('/Subtype /Text /Contents (abc)')), terms)).toBe('');
  expect(await places(pdf(annot(`/Subtype /Text /Contents (abc)`)), ['a', ' '])).toBe('');
});

it('the note to an agent names the places and never the text', () => {
  expect(
    placesNote([1, { unsearched: 'properties' }, { unsearched: 'attachments', file: 'a' }]),
  ).toBe(
    'the redacted text is still in: page 1 (pdf_bookmarks_set, pdf_metadata_set, pdf_metadata_remove and pdf_attachment_remove change what is not on a page); these were not searched for the redacted text: properties, "a"',
  );
  expect(placesNote([])).toBe('');
});

// --- a word hidden anywhere ------------------------------------------------------------
it('a word hidden in any place, encoding and object stream is found, or its place is named', async () => {
  let state = 20261224;
  const random = (below: number) => {
    state = (Math.imul(state ^ (state >>> 15), state | 1) + 0x6d2b79f5) >>> 0;
    return ((state ^ (state >>> 14)) >>> 0) % below;
  };
  const pick = <T>(list: readonly T[]): T => list[random(list.length)]!;
  const literal = (bytes: string) =>
    `(${[...bytes].map((c) => (/[a-z ]/i.test(c) && random(4) ? c : `\\${c.charCodeAt(0).toString(8).padStart(3, '0')}`)).join('')})`;
  const string = (text: string) => {
    const encoded = [utf16(text, true), utf16(text), `\xef\xbb\xbf${utf8(text)}`];
    if (/^[\x20-\x7e\xa1-\xff]*$/.test(text)) encoded.push(text, text);
    const bytes = pick(encoded);
    return random(2) ? literal(bytes) : `<${hex(bytes)}>`;
  };
  const stream = (dict: string, text: string) => {
    const bytes = pick([utf8, utf16, (t: string) => utf16(t, true)])(text);
    const [filter, data] = pick([
      ['', bytes],
      ['/Filter /FlateDecode', flate(bytes)],
      ['/Filter [/AHx /Fl]', hex(flate(bytes)) + '>'],
      ['/Filter /Odd', bytes],
    ]);
    return streamBody(`${dict} ${filter}`, data);
  };
  /** `value`, or a reference to it. */
  const at = (more: Obj[], value: string) => {
    if (random(2)) return value;
    more.push({ num: 40 + more.length, body: value });
    return `${39 + more.length} 0 R`;
  };
  const escaped = (text: string) =>
    text.replace(/[&<>]|[^\0-\x7f]/gu, (c) => `&#${c.codePointAt(0)};`);
  const kinds: Record<string, (more: Obj[], text: string) => Parts> = {
    '1': (more, text) => ({
      page1: `/Annots ${at(more, `[${at(more, `<< /Type /Annot /Rect [1 1 9 9] /Subtype /${pick(['Text', 'Link', 'Widget', 'Stamp'])} /${pick(['Contents', 'T', 'Subj', 'V', 'TU', 'Odd'])} ${at(more, string(text))} >>`)}]`)}`,
    }),
    '2': (more, text) => ({
      page2: `/Annots [<< /Subtype /Link /Rect [1 1 9 9] /A ${at(more, `<< /S /${pick(['URI /URI', 'Launch /F', 'JavaScript /JS', 'GoTo /D'])} ${string(text)} >>`)} >>]`,
    }),
    bookmarks: (more, text) =>
      pick([
        {
          root: `/Outlines ${at(more, `<< /First ${at(more, `<< /Title (x) /Next ${at(more, `<< /Title ${at(more, string(text))} >>`)} >>`)} >>`)}`,
        },
        {
          root: `/Names ${at(more, `<< /Dests << /Kids [${at(more, `<< /Names [${string(text)} [3 0 R /Fit]] >>`)}] >> >>`)}`,
        },
      ]),
    properties: (more, text) => {
      const hidden = pick([
        `/PageLabels << /Nums [0 << /P ${string(text)} >>] >>`,
        `/Odd ${at(more, `[[${at(more, string(text))}] 3]`)}`,
        '/Metadata 30 0 R',
        '/Odd [30 0 R]',
      ]);
      more.push({ num: 30, body: stream(META, `<a><dc:title>${escaped(text)}</dc:title></a>`) });
      for (let i = 0; i < 9; i++) more.push({ num: 31 + i, body: 'null' });
      return { root: hidden };
    },
    attachments: (more, text) => {
      const file = pick(['a.txt', 'a.csv', 'a.docx', 'a']);
      more.push({ num: 30, body: stream('', text) });
      for (let i = 0; i < 9; i++) more.push({ num: 31 + i, body: 'null' });
      const spec = at(more, `<< /UF ${string(file)} /F (a) /EF ${at(more, '<< /F 30 0 R >>')} >>`);
      return pick([
        { root: `/AF [${spec}]` },
        { page2: `/AF ${spec}` },
        { root: `/Names << /EmbeddedFiles << /Names [(a) ${spec}] >> >>` },
      ]);
    },
  };
  for (let round = 0; round < 400; round++) {
    const text = pick([W, 'Müller & Co', "O'Brien", 'the “Fox” deal', '山田 太郎', '50 euro']);
    const place = pick(Object.keys(kinds));
    const more: Obj[] = [];
    const parts = kinds[place]!(more, `see ${text} here`);
    const list = objects({ ...parts, more });
    const inside = list.filter(({ body }) => !body.includes('stream\n'));
    let source = buildClassicPdf(list, 1);
    if (random(2)) {
      let head = '';
      let data = '';
      for (const { num, body } of inside) {
        head += `${num} ${data.length} `;
        data += `${body} `;
      }
      const dict = `/Type /ObjStm /N ${inside.length} /First ${head.length} /Filter /FlateDecode`;
      const holder = { num: 90, body: streamBody(dict, flate(head + data)) };
      const rest = list.filter((object) => !inside.includes(object));
      const numbers = new Map(inside.map(({ num }) => [num, 90]));
      source = buildXrefStreamPdf([...rest, holder], 1, numbers);
    }
    const doc = await PdfDocument.open(source);
    const places = await findTextPlaces(doc, ['nothing', text]);
    doc.dispose();
    // only a stream may be named instead
    const said = places.map((found) =>
      typeof found !== 'object'
        ? `${found}`
        : /^(properties|attachments)$/.test(`${found.unsearched}`) && `${found.unsearched}`,
    );
    const why = `round ${round}: ${text} in ${JSON.stringify(parts)}`;
    expect(said, why).toContain(place);
    expect(places.length, why).toBeLessThan(3);
  }
});
