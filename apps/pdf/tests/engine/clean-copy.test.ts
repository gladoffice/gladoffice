// SPDX-License-Identifier: Apache-2.0
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { cleanPdf } from '@/headless';
import { PdfDocument } from '@/engine/pdfium/document';
import { renderPage } from '@/engine/pdfium/render';
import { get, readCanonicalPdf } from '@/engine/pdfdoc/compact';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';
import { RED_JPEG } from './helpers/red-jpeg';

function file(objects: string[]) {
  return Buffer.from(
    buildClassicPdf(
      objects.map((body, i) => ({ num: i + 1, body })),
      1,
    ),
  );
}
const tree = '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 100 100] >>';
const page = '/Type /Page /Parent 2 0 R /Contents 4 0 R';
const image = '/Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /BitsPerComponent 8';
const inline = 'BI /W 3 /H 1 /CS /RGB /BPC 8 ID (%\xff EI ab EI';
it('a cleaned PDF holds nothing but what the pages draw', async () => {
  const markers: string[] = [];
  function mark(key: string) {
    const m = 'Secret' + key + 'End';
    markers.push(m);
    return m;
  }
  const extra = (key: string) => `/Unknown (${mark(key)})`;
  const segment = (type: number, data: string) =>
    String.fromCharCode(255, type, 0, data.length + 2) + data;
  const jpeg =
    '\xff\xd8' +
    segment(238, 'Adobe\0d\0\0\0\0\x01') +
    segment(225, 'Exif\0\0' + mark('Exif')) +
    segment(254, mark('Com')) +
    Buffer.from(RED_JPEG).subarray(2).toString('latin1');
  const source = file([
    `<< /Type /Catalog /Pages 2 0 R /Metadata 6 0 R /AcroForm << /Fields [30 0 R] >> /AF [9 0 R]
 /Names << /EmbeddedFiles << /Names [(${mark('File')}) 9 0 R] >> /AP << /Names [(${mark('App')}) 12 0 R] >> /Dests << /Names [(here) [3 0 R /Fit]] >> >>
 /StructTreeRoot << /Alt (${mark('Alt')}) /ActualText (${mark('Actual')}) >>
 /OpenAction << /S /JavaScript /JS (${mark('Script')}) >> /Outlines 18 0 R ${extra('Root')} >>`,
    tree,
    `<< ${page} /Annots [10 0 R 11 0 R 13 0 R 14 0 R 15 0 R] /Metadata 20 0 R /Thumb 16 0 R /PieceInfo << /App (${mark('Piece')}) >>
 /Resources << /Font << /F 21 0 R >> /XObject << /Photo 8 0 R /Unused 17 0 R /UnusedForm 23 0 R >>
 /ExtGState << /G 24 0 R >> /Pattern << /P 25 0 R >> /Shading << /S 26 0 R >> /ColorSpace << /CS [/CalGray << /WhitePoint [1 1 1] ${extra('Space')} >>] >> >> ${extra('Page')} >>`,
    streamBody(
      extra('Contents'),
      `% ${mark('Comment')}\n/Span << /ActualText (${mark('BDC')}) >> BDC BT /F 10 Tf 2 60 Td (Visible) Tj ET EMC
 /G gs /S sh /CS cs /Pattern cs /P scn /Photo Do q ${inline} Q`,
    ),
    `<< /Author (${mark('Author')}) /Custom (${mark('Custom')}) /__proto__ (${mark('Proto')}) /Stra#DFe (${mark('Street')}) /Trapped /${mark('Trap')} >>`,
    '7 0 R',
    streamBody('/Subtype /XML', mark('Xmp')),
    streamBody(
      `${image} /Width 80 /Height 80 /Metadata 28 0 R /Filter /DCTDecode ${extra('Image')}`,
      jpeg,
    ),
    `<< /Type /Filespec /F (${mark('AF')}) /EF << /F 29 0 R >> >>`,
    `<< /Subtype /Text /Rect [1 1 3 3] /Contents (${mark('Note')}) /Popup 11 0 R /AP << /N 12 0 R >> >>`,
    `<< /Subtype /Popup /Parent 10 0 R /Contents (${mark('Popup')}) >>`,
    streamBody('/Subtype /Form /BBox [0 0 1 1]', mark('Appearance')),
    `<< /Subtype /FileAttachment /FS 9 0 R /Contents (${mark('Annotation')}) >>`,
    `<< /Subtype /Link /Rect [0 0 5 5] /A << /S /URI /URI (https://example.org) ${extra('Action')} >> ${extra('Link')} >>`,
    `<< /Subtype /Link /Rect [0 0 5 5] /A << /S /Launch /F (${mark('Launch')}) >> >>`,
    streamBody(image + ' /Width 1 /Height 1', mark('Thumb')),
    streamBody(image + ' /Width 1 /Height 1', mark('Picture')),
    '<< /Type /Outlines /First 19 0 R /Last 19 0 R /Count 1 >>',
    `<< /Parent 18 0 R /Title (Chapter) /Dest (here) ${extra('Outline')} >>`,
    streamBody('', mark('PageXmp')),
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Metadata 101 0 R /FontDescriptor 22 0 R ${extra('Font')} >>`,
    `<< /Type /FontDescriptor /FontName /Helvetica /Flags 32 /Ascent (${mark('WrongType')}) ${extra('Descriptor')} >>`,
    streamBody('/Subtype /Form /BBox [0 0 1 1]', mark('Form')),
    `<< /Type /ExtGState /ca 1 ${extra('State')} >>`,
    `<< /Type /Pattern /PatternType 2 /Shading 26 0 R ${extra('Pattern')} >>`,
    `<< /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 1 1] /Function 27 0 R ${extra('Shading')} >>`,
    `<< /FunctionType 2 /Domain [0 1] /N 1 ${extra('Function')} >>`,
    streamBody('', mark('ImageXmp')),
    streamBody('/Type /EmbeddedFile', mark('Attachment')),
    ...Array.from({ length: 70 }, (_, i) => `<< /Kids [${31 + i} 0 R] >>`),
    `<< /FT /Ch /T (Choice) /V (${mark('Value')}) /DV (${mark('Default')}) /I [(${mark('Index')})] /Opt [(${mark('Option')})] >>`,
    streamBody('', mark('FontXmp')),
  ])
    .toString('latin1')
    .replace('/Root', `/Info 5 0 R ${extra('Trailer')} /Root`);
  const { bytes, found } = await cleanPdf(Buffer.from(source, 'latin1'));
  expect(found.map((f) => f.id).sort()).toEqual([
    'attachments',
    'comments',
    'form-data',
    'other',
    'properties',
    'scripts',
    'tags',
  ]);
  expect(found.find((f) => f.id === 'other')?.items).toContain('PieceInfo');
  const pdf = readCanonicalPdf(bytes);
  let all = Buffer.from(bytes).toString('latin1');
  for (const num of pdf.numbers) {
    const { stream, value } = pdf.object(num);
    const filter = get(value, 'Filter');
    if (stream && filter?.kind === 'atom' && filter.raw === '/FlateDecode')
      all += '\n' + inflateSync(stream).toString('latin1');
  }
  for (const m of markers)
    for (const b of [Buffer.from(m), Buffer.from(m, 'utf16le').swap16()]) {
      expect(all.includes(b.toString('latin1')), m).toBe(false);
      expect(all.toLowerCase().includes(b.toString('hex')), m).toBe(false);
    }
  for (const word of ['Visible', 'https://example.org', 'Chapter', '/Fit', 'Adobe', inline])
    expect(all).toContain(word);
});

async function compare(bytes: Uint8Array, label: string) {
  const before = await PdfDocument.open(bytes);
  const after = await PdfDocument.open((await cleanPdf(bytes)).bytes);
  try {
    for (let i = 0; i < before.pageCount; i++) {
      const draw = (doc: PdfDocument) =>
        renderPage(doc, i, { scale: 1, annotations: false, forms: true });
      const a = draw(before),
        b = draw(after);
      expect.soft([b.width, b.height], label).toEqual([a.width, a.height]);
      expect
        .soft(Buffer.from(a.data).equals(Buffer.from(b.data)), label + ' page ' + (i + 1))
        .toBe(true);
    }
  } finally {
    before.dispose();
    after.dispose();
  }
}
it('a cleaned PDF draws the same pages', async () => {
  for (const dir of ['', 'stirling']) {
    const path = join(import.meta.dirname, '../fixtures', dir);
    for (const f of readdirSync(path).filter((f) => f.endsWith('.pdf'))) {
      const bytes = readFileSync(join(path, f));
      if (['signed-sample.pdf', 'encrypted.pdf'].includes(f))
        await expect(cleanPdf(bytes), f).rejects.toMatchObject({ code: 'UNSUPPORTED' });
      else await compare(bytes, f);
    }
  }
}, 30000);
it('resource names that look like metadata still draw', async () => {
  for (const key of ['AF', 'Metadata', 'DV'])
    await compare(
      file([
        '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [6 0 R] /D << /BaseState /ON >> >> >>',
        tree,
        `<< ${page} /Resources << /XObject << /${key} 5 0 R >> >> >>`,
        streamBody('', `50 0 0 50 0 0 cm /${key} Do`),
        streamBody(image + ' /OC 6 0 R /Width 1 /Height 1', '\xff\0\0'),
        '<< /Type /OCG /Name (On) >>',
      ]),
      key,
    );
});
it('refuses unsafe rewrites and unreadable drawings', async () => {
  for (const [catalog, annotation, content, message] of [
    ['/Perms << >>', '', 'q Q', /signed/i],
    ['/AcroForm << /XFA (form) >>', '', 'q Q', /XFA/],
    ['', '/Annots [<< /Subtype /Redact /Rect [1 1 4 4] >>]', 'q Q', /apply/i],
    ['/OCProperties << /OCGs [5 0 R] /D << /OFF [5 0 R] >> >>', '', 'q Q', /layer/i],
    [
      '',
      '/Resources << /Properties << /H << /Type /OCMD /OCGs [5 0 R] /P /AllOff >> >> >>',
      '/OC /H BDC q Q EMC',
      /layer/i,
    ],
    ['', '', 'BT (broken', /drawing/i],
    ['', '', 'q EI Q', /drawing/i],
    ['', '', '/OC << /Type /OCMD /P /AnyOff >> BDC q Q EMC', /layer/i],
  ] as const)
    await expect(
      cleanPdf(
        file([
          `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`,
          tree,
          `<< ${page} ${annotation} >>`,
          streamBody('', content),
          '<< /Type /OCG /Name (layer) >>',
        ]),
      ),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED', message: expect.stringMatching(message) });
});

it('shared forms use each page’s resources', async () => {
  const draw = (color: string) => streamBody(image + ' /Width 1 /Height 1', color);
  const sheet = (picture: number) =>
    `<< ${page} /Resources << /XObject << /F 5 0 R /I ${picture} 0 R >> >> >>`;
  await compare(
    file([
      '<< /Type /Catalog /Pages 2 0 R >>',
      tree.replace('[3 0 R] /Count 1', '[3 0 R 8 0 R] /Count 2'),
      sheet(6),
      streamBody('', '/F Do'),
      streamBody('/Type /XObject /Subtype /Form /BBox [0 0 100 100]', '50 0 0 50 0 0 cm /I Do'),
      draw('\xff\0\0'),
      draw('\0\xff\0'),
      sheet(7),
    ]),
    'shared form',
  );
});
it('hidden and no-view widgets leave no ink', async () => {
  const widget = (flag: number) =>
    `<< /Type /Annot /Subtype /Widget /F ${flag} /FT /Tx /T (Field${flag}) /V (Hidden${flag}) /Rect [1 1 50 50] /AP << /N 7 0 R >> >>`;
  const source = file([
    '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [5 0 R 6 0 R] >> >>',
    tree,
    `<< ${page} /Annots [5 0 R 6 0 R] >>`,
    streamBody('', 'q Q'),
    widget(2),
    widget(32),
    streamBody('/Type /XObject /Subtype /Form /BBox [0 0 49 49]', '0 0 49 49 re f'),
  ]);
  const { bytes } = await cleanPdf(source);
  const doc = await PdfDocument.open(bytes);
  expect(renderPage(doc, 0, { scale: 1 }).data.every((v) => v === 255)).toBe(true);
  expect(Buffer.from(bytes).includes('Hidden')).toBe(false);
  doc.dispose();
});

it('a picture inside other filters or in the content loses its metadata', async () => {
  const jpeg = Buffer.from(RED_JPEG).toString('latin1');
  // the second is a kind no list of metadata names
  const exif = '\xff\xe1\0\x14Exif\0\0SecretArtist\xff\xec\0\x0eSecretArtist';
  const tagged = Buffer.from('\xff\xd8' + exif + jpeg.slice(2), 'latin1');
  const source = file([
    '<< /Type /Catalog /Pages 2 0 R >>',
    tree,
    `<< ${page} /Resources << /XObject << /I 5 0 R >> >> >>`,
    streamBody(
      '',
      `q 40 0 0 40 0 0 cm /I Do Q q 40 0 0 40 50 50 cm BI /W 80 /H 80 /BPC 8 /CS /RGB /F /DCT ID ${tagged.toString('latin1')} EI Q`,
    ),
    streamBody(
      `${image} /Width 80 /Height 80 /Filter [/ASCIIHexDecode /DCTDecode] /DecodeParms [null null]`,
      tagged.toString('hex') + '>',
    ),
  ]);
  const { bytes, found } = await cleanPdf(source);
  expect(found).toEqual([expect.objectContaining({ id: 'properties', count: 2 })]);
  const pdf = readCanonicalPdf(bytes);
  for (const num of pdf.numbers) {
    const { stream, value } = pdf.object(num);
    if (!stream) continue;
    const filter = get(value, 'Filter');
    const flate = filter?.kind === 'atom' && filter.raw === '/FlateDecode';
    const text = Buffer.from(flate ? inflateSync(stream) : stream);
    expect(text.includes('SecretArtist')).toBe(false);
  }
  await compare(source, 'pictures');
});

it('drawing that names nothing of its own keeps its look', async () => {
  const gray = '[/CalRGB << /WhitePoint [0.95 1 1.09] /Gamma [4 4 4] >>]';
  await compare(
    file([
      '<< /Type /Catalog /Pages 2 0 R >>',
      tree,
      `<< ${page} /Resources << /Font << /F 7 0 R >> /XObject << /Outer 5 0 R >> /ColorSpace << /DefaultRGB ${gray} >> >> >>`,
      streamBody('', '.6 .5 .3 rg 0 0 50 50 re f /Outer Do'),
      streamBody(
        '/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Resources << /XObject << /Inner 6 0 R >> >>',
        '/Inner Do',
      ),
      streamBody(
        '/Type /XObject /Subtype /Form /BBox [0 0 100 100]',
        'BT /F 20 Tf 10 60 Td (Invoice) Tj ET',
      ),
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ]),
    'missing names',
  );
});

it('refuses a page that would lose something it draws', async () => {
  const drawn = (resources: string, content: string) =>
    cleanPdf(
      file([
        '<< /Type /Catalog /Pages 2 0 R >>',
        tree,
        `<< ${page} /Resources << ${resources} >> >>`,
        streamBody('', content),
      ]),
    );
  await expect(
    drawn('/Font << /F << /Subtype /Odd /BaseFont /Helvetica >> >>', 'BT /F 20 Tf (Hi) Tj ET'),
  ).rejects.toThrow('something that a page draws');
  // PDFium reads this opacity as none; without the entry the square would show
  await expect(drawn('/ExtGState << /G << /ca (0) >> >>', '/G gs 0 0 50 50 re f')).rejects.toThrow(
    'would not look the same',
  );
});

it('a link keeps its look and its full address', async () => {
  const { bytes, found } = await cleanPdf(
    file([
      '<< /Type /Catalog /Pages 2 0 R /URI << /Base (https://example.org/doc/) >> >>',
      tree,
      `<< ${page} /Annots [5 0 R] >>`,
      streamBody('', 'q Q'),
      '<< /Subtype /Link /Rect [0 0 50 50] /A << /S /URI /URI (a\\(1\\).html) >> /AP << /N 6 0 R >> >>',
      streamBody('/Type /XObject /Subtype /Form /BBox [0 0 50 50]', '0 0 50 50 re f'),
    ]),
  );
  expect(found.map((f) => f.items).flat()).toEqual(['URI']);
  expect(Buffer.from(bytes).toString('latin1')).toContain(
    '(https://example.org/doc/a\\(1\\).html)',
  );
  const doc = await PdfDocument.open(bytes);
  const { data } = renderPage(doc, 0, { scale: 1, annotations: true });
  expect(data.some((v) => v === 0)).toBe(true);
  doc.dispose();
});

it('a picture that no page draws counts once in a table all pages inherit', async () => {
  const pages = Array.from({ length: 5 }, (_, i) => 6 + i);
  const { found } = await cleanPdf(
    file([
      '<< /Type /Catalog /Pages 2 0 R >>',
      `<< /Type /Pages /Kids [3 0 R ${pages.map((n) => n + ' 0 R').join(' ')}] /Count 6 /MediaBox [0 0 100 100] /Resources << /XObject << /A 5 0 R /B 5 0 R >> >> >>`,
      `<< ${page} >>`,
      streamBody('', '/A Do'),
      streamBody(image + ' /Width 1 /Height 1', '\xff\0\0'),
      ...pages.map(() => `<< ${page} >>`),
    ]),
  );
  expect(found).toEqual([expect.objectContaining({ id: 'other', count: 1, items: ['B'] })]);
});

it('layers are taken away only when all of them show everywhere', async () => {
  const layers = (group: string, extra = '') =>
    cleanPdf(
      file([
        '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [5 0 R] /D << >> >> >>',
        tree,
        `<< ${page} /Resources << /Properties << /L 6 0 R >> >> >>`,
        streamBody('', '/OC /L BDC q Q EMC'),
        `<< /Type /OCG /Name (L) ${group} >>`,
        `<< /Type /OCMD /OCGs [5 0 R] ${extra} >>`,
      ]),
    );
  await expect(layers('/Usage << /Print << /PrintState /OFF >> >>')).rejects.toThrow(/layer/i);
  await expect(layers('', '/VE [/And [/Not 5 0 R]]')).rejects.toThrow(/layer/i);
  await layers('/Usage << /Print << /PrintState /ON >> >>', '/VE [/And 5 0 R]');
});

it('the inventory counts discarded keys on forms and destinations', async () => {
  const { found, bytes } = await cleanPdf(
    file([
      '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] /CustomForm (private) >> /Dests << /Here << /D [3 0 R /Fit] /CustomTarget (private) >> >> >>',
      tree,
      `<< ${page} /Annots [5 0 R] >>`,
      streamBody('', 'q Q'),
      '<< /Subtype /Link /Rect [1 1 5 5] /A << /S /GoTo /D /Here >> >>',
      '<< /FT /Tx /T (Field) /V (secret) /A << /S /JavaScript /JS (example) >> >>',
    ]),
  );
  expect((await cleanPdf(bytes)).found).toEqual([]);
  expect(found.find((f) => f.id === 'form-data')?.count).toBe(1);
  expect(found.find((f) => f.id === 'other')?.items).toEqual(
    expect.arrayContaining(['CustomForm', 'CustomTarget']),
  );
  expect(found.find((f) => f.id === 'scripts')?.count).toBe(1);
});
