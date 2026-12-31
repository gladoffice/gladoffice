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
import { saveDocument } from '@/app/document/saveDocument';
import { extractPageText } from '@/engine/pdfium/text';
import { renderPage } from '@/engine/pdfium/render';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { get, readCanonicalPdf, type Value } from '@/engine/pdfdoc/compact';
import { createSelfSignedId, signDocument, verifySignatures } from '@/engine/sign';
import { addAttachment } from '@/engine/pdfium/attachments';
import { encryptDocument } from '@/engine/pdfium/security';
import { decodeFormContent } from '@/engine/text/pdfdoc/formContent';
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
  expect((await applyRedactions(doc)).pages).toHaveLength(1);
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
  await applyRedactions(doc);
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

it.each([
  ['', false, ''],
  [' made an image', true, ''],
  [' of a protected PDF', false, 'owner'],
])(
  'no original of a redacted form stays in resources the pages share%s',
  async (_kind, rasterizePages, password) => {
    const form = (num: number, text: string) => ({
      num,
      body: streamBody(
        `/Type /XObject /Subtype /Form /BBox [0 0 300 300] /Resources << /Font << /F1 6 0 R >> >>`,
        `BT /F1 12 Tf 20 150 Td (${text}) Tj ET`,
      ),
    });
    const page = '/Type /Page /Parent 2 0 R /Resources 4 0 R';
    // as FPDI writes the pages it takes from another PDF; the structure tree names the form too
    const stm = '<< /S /P /Pg 3 0 R /K << /Type /MCR /Stm 10 0 R /MCID 0 >> >>';
    const source = buildClassicPdf(
      [
        { num: 1, body: `<< /Type /Catalog /Pages 2 0 R /StructTreeRoot << /K ${stm} >> >>` },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 /MediaBox [0 0 300 300] >>' },
        { num: 3, body: `<< ${page} /Contents 7 0 R >>` },
        { num: 4, body: '<< /XObject << /TPL0 10 0 R /TPL1 11 0 R >> >>' },
        { num: 5, body: `<< ${page} /Contents 8 0 R >>` },
        { num: 6, body: FONT },
        { num: 7, body: streamBody('', 'q /TPL0 Do Q') },
        { num: 8, body: streamBody('', 'q /TPL1 Do Q') },
        form(10, 'Smith Case'),
        form(11, 'General terms'),
      ],
      1,
    );
    const doc = await PdfDocument.open(source);
    if (password) encryptDocument(doc, { userPassword: 'user', ownerPassword: password });
    markAreaRedaction(doc, 0, { left: 10, right: 290, bottom: 140, top: 170 });
    await applyRedactions(doc, { rasterizePages });
    const saved = doc.save();
    doc.dispose();
    const after = await PdfDocument.open(saved, password);
    const pdf = readCanonicalPdf(after.saveWithoutSecurity());
    const drawings = pdf.numbers.flatMap((num) => {
      try {
        return pdf.object(num).stream ? [decodeFormContent(pdf, pdf.object(num))] : [];
      } catch {
        return [];
      }
    });
    expect(drawings.join()).not.toContain('Smith');
    expect(drawings.join()).toContain('General terms');
    expect(extractPageText(after, 1)).toContain('General terms');
    after.dispose();
  },
);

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
  await applyRedactions(doc);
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
  await applyRedactions(doc, { rasterizePages: true });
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

it('remove metadata drops the XMP streams of the document, its pages and pictures', async () => {
  const source = buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /Metadata 9 0 R >>' },
      { num: 9, body: '10 0 R' },
      { num: 10, body: '4 0 R' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
      {
        num: 3,
        body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Metadata 5 0 R /Resources << /Properties << /P << /Metadata 6 0 R >> >> /XObject << /Metadata 7 0 R >> >> >>',
      },
      ...[5, 6, 8].map((num) => ({
        num,
        body: streamBody('/Type /Metadata /Subtype /XML', '<a>XMP_AUTHOR_SECRET</a>'),
      })),
      {
        num: 7,
        body: streamBody(
          '/Type /XObject /Subtype /Image /Width 1 /Height 1 /BitsPerComponent 8 /ColorSpace /DeviceGray /Metadata 8 0 R',
          'x',
        ),
      },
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
  expect(saved).not.toMatch(/\/Type ?\/Metadata\b/);
  // a picture that only has that name stays
  expect(saved).toMatch(/\/Subtype ?\/Image/);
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
