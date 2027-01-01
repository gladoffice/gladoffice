// SPDX-License-Identifier: Apache-2.0
// What a page draws with outlives PDFium's writing of the page (docs/spec/editors/pdf.md, What an
// edit keeps of its page).
import '../../engine/helpers/pdfium';
import { describe, expect, it } from 'vitest';
import { documentStore } from '@/app/stores/documentStore';
import { decorationActions } from '@/app/document/decoration-actions';
import { operate } from '@/app/document/operations';
import { currentDocumentBytes, enterEditMode, exitEditMode } from '@/app/editor/editorSession';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { SetColourCommand } from '@/engine/text/commands/SetColourCommand';
import { createGridSplit } from '@/engine/pdfdoc/page-tools-grid';
import { KEPT_SPACE } from '@/engine/pdfdoc/compact';
import { compressDocument } from '@/engine/pdfium/compress';
import {
  addBackground,
  addHeaderFooter,
  addPageNumbers,
  addWatermark,
} from '@/engine/pdfium/decorations';
import { PdfDocument } from '@/engine/pdfium/document';
import { applyRedactions, markAreaRedaction } from '@/engine/pdfium/redact';
import { renderPage } from '@/engine/pdfium/render';
import { fromLatin1, toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { openToWrite, prepareForEditing } from '@/engine/text/pdfdoc/prepareForEditing';
import { RawPdf } from '@/engine/text/pdfdoc/raw';
import { openForEditing, readPage, serialize, type EditSession } from '@/engine/text/session';
import { addSignatureField } from '@/engine/sign';
import { extractPageRanges, extractPages, saveHandle } from '@/engine/pdfium/pages';
import { readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import { applyPdfOps } from '@/headless/apply';
import { encryptFixture } from '../../engine/helpers/fixtures';
import { close, runs } from '../../engine/text/cov-obj-helpers';
import { buildClassicPdf, buildXrefStreamPdf, streamBody } from '../../engine/text/pdfFixtures';

const FADE = '<< /FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [0 0 1] /N 1 >>';
const SHADING =
  '<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [20 0 100 0] /Extend [true true] ' +
  `/Function ${FADE} >>`;
const PATTERN = `<< /Type /Pattern /PatternType 2 /Shading ${SHADING} >>`;
const SPOT = `/DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [0 1 0 0] /N 1 >>]`;
const WHITE = '<< /WhitePoint [0.95 1 1.09] >>';
const BOX = '20 20 80 60 re';
/** A fill, a line and a word in the colour space /R1. */
const inSpace = (colour: string) =>
  `q /R1 cs ${colour} scn 20 40 80 40 re f Q q 9 w /R1 CS ${colour} SCN 20 30 m 100 30 l S Q ` +
  `BT /R1 cs ${colour} scn /F1 20 Tf 20 85 Td (HH) Tj ET 0 g`;

type Kind = [resources: string, drawing: string, objects?: string[]];
const DRAWN: Record<string, Kind> = {
  'a gradient': [`/Shading << /R1 ${SHADING} >>`, `q ${BOX} W n /R1 sh Q`],
  'a gradient in a table of its own': [
    '/Shading 20 0 R',
    `q ${BOX} W n /R1 sh Q`,
    [`<< /R1 ${SHADING} >>`],
  ],
  'a gradient under a transparent state': [
    `/Shading<</R1${SHADING}>>/ExtGState<</G1<</ca 0.4>>>>`,
    `q /G1 gs ${BOX} W n /R1 sh Q`,
  ],
  'a pattern in a fill': [`/Pattern << /R1 ${PATTERN} >>`, `q /Pattern cs /R1 scn ${BOX} f Q`],
  'a pattern in a line': [
    `/Pattern << /R1 ${PATTERN} >>`,
    'q 30 w /Pattern CS /R1 SCN 20 50 m 100 50 l S Q',
  ],
};
const SPACES: Record<string, Kind> = {
  Separation: [`/ColorSpace << /R1 [/Separation /Spot ${SPOT} >>`, inSpace('0.8')],
  'Separation in an object of its own': [
    '/ColorSpace << /R1 20 0 R >>',
    inSpace('0.8'),
    [`[/Separation /Spot ${SPOT}`],
  ],
  'DeviceN of one ink': [`/ColorSpace << /R1 [/DeviceN [/Spot] ${SPOT} >>`, inSpace('0.8')],
  'DeviceN of three inks': [
    '/ColorSpace << /R1 [/DeviceN [/A /B /C] /DeviceRGB 20 0 R] >>',
    inSpace('0.9 0.2 0.1'),
    [streamBody('/FunctionType 4 /Domain [0 1 0 1 0 1] /Range [0 1 0 1 0 1]', '{ exch }')],
  ],
  Lab: [
    `/ColorSpace << /R1 [/Lab << /WhitePoint [0.95 1 1.09] /Range [-100 100 -100 100] >>] >>`,
    inSpace('60 50 -20'),
  ],
  CalRGB: [`/ColorSpace << /R1 [/CalRGB ${WHITE}] >>`, inSpace('0.9 0.2 0.1')],
  CalGray: [`/ColorSpace << /R1 [/CalGray ${WHITE}] >>`, inSpace('0.6')],
  Indexed: ['/ColorSpace << /R1 [/Indexed /DeviceRGB 2 <FF000000FF000000FF>] >>', inSpace('2')],
};
const ink = (name: string, cmyk: string) =>
  `[/Separation /${name} /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [${cmyk}] /N 1 >>]`;
const INKS = [ink('Red', '0 1 1 0'), ink('Blue', '1 0.6 0 0'), ink('Beige', '0 0.1 0.3 0.1')];
/** Bars in the colour spaces /S0, /S1 and so on. */
const bars = (colours: string[]) =>
  colours.map((c, i) => `/S${i} cs ${c} scn ${20 + i * 10} 20 10 60 re f`).join(' ') + ' 0 g';
const named = (spaces: string[]) =>
  `/ColorSpace << ${spaces.map((space, i) => `/S${i} ${space}`).join(' ')} >>`;
const SEVERAL: Record<string, Kind> = {
  'three inks, as Illustrator writes them': [
    named(['20 0 R', '21 0 R', '22 0 R']),
    bars(['1', '1', '1']),
    INKS,
  ],
  'eight spaces of one and three components': [
    named([
      ...INKS,
      '[/Indexed /DeviceRGB 1 <00FF00FF00FF>]',
      `[/CalGray ${WHITE}]`,
      `[/CalRGB ${WHITE}]`,
      '[/Lab << /WhitePoint [0.95 1 1.09] /Range [-100 100 -100 100] >>]',
      '[/Lab << /WhitePoint [0.95 1 1.09] /Range [0 100 0 100] >>]',
    ]),
    bars(['1', '0.5', '1', '1', '0.4', '0.1 0.8 0.1', '60 50 -20', '60 50 20']),
  ],
};
/** One pixel of the third colour, which a profile's alternate would read as the first. */
const INLINE_PICTURE = 'q 80 0 0 60 20 20 cm BI /W 1 /H 1 /BPC 8 /CS /R1 ID \x02 EI Q';

type Build = typeof buildClassicPdf | typeof buildXrefStreamPdf;
const FIELD = '<< /Type /Annot /Subtype /Widget /FT /Tx /T (Name) /Rect [20 110 100 130] >>';
/** Two pages that draw alike, with what their parent's resources name, and a `field` on both. */
function pages(
  [resources, drawing, more = []]: Kind,
  build: Build = buildClassicPdf,
  field?: string,
) {
  const page = `<< /Type /Page /Parent 2 0 R /Contents 4 0 R ${field ? `/Annots [${field}]` : ''} >>`;
  const form = field ? '/AcroForm << /Fields [] >>' : '';
  return build(
    [
      { num: 1, body: `<< /Type /Catalog /Pages 2 0 R ${form} >>` },
      {
        num: 2,
        body: `<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 /MediaBox [0 0 200 200] /Resources << /Font << /F1 5 0 R >> /XObject << /Im 7 0 R >> ${resources} >> >>`,
      },
      { num: 3, body: page },
      {
        num: 4,
        body: streamBody(
          '',
          `${drawing} q 40 0 0 40 150 20 cm /Im Do Q BT /F1 12 Tf 20 150 Td (hello world) Tj ET`,
        ),
      },
      { num: 5, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      { num: 6, body: page },
      {
        num: 7,
        body: streamBody(
          '/Type /XObject /Subtype /Image /Width 90 /Height 90 /ColorSpace /DeviceGray /BitsPerComponent 8',
          'x'.repeat(8100),
        ),
      },
      ...more.map((body, i) => ({ num: 20 + i, body })),
    ],
    1,
  );
}

/** The pixels of what a page draws, without its text, its picture and what an operation adds. */
function drawing(pdf: PdfDocument, index: number): string {
  const { data, width } = renderPage(pdf, index, { scale: 1 });
  const rows = Array.from({ length: 80 }, (_, row) => (row + 95) * width * 4);
  return rows.map((at) => data.slice(at + 60, at + 420).join()).join('\n');
}

async function drawings(bytes: Uint8Array, password?: string): Promise<string[]> {
  const pdf = await PdfDocument.open(bytes, password);
  try {
    return [0, 1].map((index) => drawing(pdf, index));
  } finally {
    pdf.dispose();
  }
}

/** Not toEqual, which takes a minute to say how two pictures differ. */
const same = (a: string[], b: string[]) => a.join() === b.join();

async function start(bytes: Uint8Array, password?: string): Promise<EditSession> {
  const s = await openForEditing(bytes, password);
  readPage(s.store, 0);
  return s;
}

const hello = (s: EditSession) => runs(s).find((run) => run.text.includes('hello'))!;
const type = (s: EditSession, nextText: string) =>
  s.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: hello(s).id, nextText }));

/** The colour spaces that the first page names, resolved. */
async function spacesOf(bytes: Uint8Array): Promise<string> {
  const pdf = (await RawPdf.parse(bytes))!;
  const table = pdf.resolve(pdf.pageInherited(pdf.pageNumberAt(0)!, 'Resources')!, 'ColorSpace')!;
  return table.replace(/(\d+) 0 R/g, (_, num: string) => pdf.objectBody(Number(num))!);
}

describe('a text edit keeps what the page draws with', () => {
  for (const [kind, parts] of Object.entries({ ...DRAWN, ...SPACES, ...SEVERAL }))
    for (const build of [buildClassicPdf, buildXrefStreamPdf])
      it(`${kind}, in the saved file, after Undo and after a second save (${build.name})`, async () => {
        const bytes = pages(parts, build);
        const before = await drawings(bytes);
        const s = await start(bytes);
        expect(
          same(
            [0, 1].map((index) => drawing(s.pdf, index)),
            before,
          ),
        ).toBe(true);
        type(s, 'hello earth');
        const saved = await serialize(s.doc);
        expect(same(await drawings(saved), before)).toBe(true);
        s.store.undo();
        expect(same(await drawings(await serialize(s.doc)), before)).toBe(true);
        close(s);
        const again = await start(saved);
        type(again, 'hello moon');
        expect(same(await drawings(await serialize(again.doc)), before)).toBe(true);
        close(again);
      });

  for (const [kind, parts] of Object.entries(SPACES))
    it(`${kind}, as the same colour space`, async () => {
      const s = await start(pages(parts));
      type(s, 'hello earth');
      const saved = await serialize(s.doc);
      close(s);
      expect(await spacesOf(saved)).toContain(`[/${kind.split(' ')[0]}`);
      expect(await spacesOf(saved)).not.toContain('ICCBased');
      expect(toLatin1(saved)).not.toContain(KEPT_SPACE);
    });

  it('but not a colour that the user changed', async () => {
    const s = await start(pages(SPACES.Separation!));
    const run = runs(s).find(({ text }) => text.includes('HH'))!;
    const nextFill = { r: 0, g: 0, b: 255, a: 255 };
    s.store.dispatch(new SetColourCommand({ pageIndex: 0, runId: run.id, nextFill }));
    const saved = await serialize(s.doc);
    close(s);
    const pdf = (await RawPdf.parse(saved))!;
    const content = toLatin1((await pdf.pageContent(pdf.pageNumberAt(0)!))!);
    expect(content).toMatch(/0 0 1 rg[^Q]*<4848> Tj/);
    expect(content.match(/\bcs\b/gi)).toHaveLength(2);
  });

  it('in a protected file, which stays protected', async () => {
    const inks: Kind = [named(['20 0 R', '21 0 R', '22 0 R']), bars(['1', '1', '1']), INKS];
    for (const parts of [DRAWN['a gradient']!, SPACES.Separation!, inks]) {
      const bytes = await encryptFixture(pages(parts), 'user', 'other');
      const before = await drawings(bytes, 'user');
      const s = await start(bytes, 'user');
      type(s, 'hello earth');
      const saved = await serialize(s.doc);
      close(s);
      expect(same(await drawings(saved, 'user'), before)).toBe(true);
      expect(toLatin1(saved)).not.toContain(KEPT_SPACE);
      await expect(PdfDocument.open(saved)).rejects.toMatchObject({ code: 'NEEDS_PASSWORD' });
    }
  });

  it('and leaves the colours that a picture in the content, or in a form, reads', async () => {
    const form = streamBody('/Type /XObject /Subtype /Form /BBox [0 0 200 200]', INLINE_PICTURE);
    for (const parts of [
      [SPACES.Indexed![0], INLINE_PICTURE],
      [SPACES.Indexed![0], '/Im Do', [form]],
    ] as Kind[]) {
      const drawn = pages(parts);
      // the form in the place of the picture
      const text = toLatin1(drawn).replace('/Im 7 0 R >>', '/Im 20 0 R>>');
      const bytes = parts[2] ? fromLatin1(text) : drawn;
      const s = await start(bytes);
      expect(same([drawing(s.pdf, 0), drawing(s.pdf, 1)], await drawings(bytes))).toBe(true);
      close(s);
    }
  });

  it('and a blank signature field, which signs nothing', async () => {
    const bytes = await addSignatureField(
      pages(BOTH),
      0,
      { left: 150, bottom: 150, right: 190, top: 190 },
      'Blank',
    );
    const s = await start(bytes);
    type(s, 'hello earth');
    const saved = await serialize(s.doc);
    close(s);
    expect(same(await drawings(saved), await drawings(bytes))).toBe(true);
    expect(toLatin1(saved)).not.toContain(KEPT_SPACE);
  });

  it('and a page that needs nothing, and a signed file, are opened as they are', async () => {
    const plain = pages(['/Shading << /R1 20 0 R >>', '/R1 sh', [SHADING]]);
    expect(await prepareForEditing(plain)).toBe(plain);
    const [resources, drawn] = DRAWN['a gradient']!;
    const signed = pages([resources, drawn, ['<< /Type /Sig /ByteRange [0 1 2 3] >>']]);
    expect(await prepareForEditing(signed)).toBe(signed);
  });
});

const style = { font: 'Helvetica', size: 10, color: { r: 0, g: 0, b: 0, a: 1 } } as const;
const all = { pages: [0, 1], style, margin: 10 };
const OPERATIONS: Record<string, (doc: PdfDocument) => unknown> = {
  background: (doc) =>
    addBackground(doc, { color: { r: 255, g: 255, b: 255, a: 1 }, opacity: 1, pages: [0, 1] }),
  Compress: (doc) => compressDocument(doc, { maxDpi: 72 }),
  redaction: (doc) => {
    markAreaRedaction(doc, 0, { left: 15, right: 100, top: 165, bottom: 145 });
    return applyRedactions(doc);
  },
  'header and footer': (doc) =>
    addHeaderFooter(doc, { ...all, header: { left: 'Top' }, footer: { left: 'End' } }),
  'page numbers': (doc) =>
    addPageNumbers(doc, { ...all, position: 'top-left', format: '{page}', start: 1 }),
  watermark: (doc) =>
    addWatermark(doc, {
      ...all,
      kind: 'text',
      text: 'X',
      opacity: 1,
      rotation: 0,
      position: 'top',
    }),
};
const BOTH: Kind = [
  `${DRAWN['a gradient']![0]} ${named(INKS)}`,
  `q 20 20 80 10 re W n /R1 sh Q ${bars(['1', '1', '1'])}`,
];

describe('a page written anew keeps its gradients and colour spaces', () => {
  for (const [name, change] of Object.entries(OPERATIONS))
    it(`by a ${name}`, async () => {
      const bytes = pages(BOTH);
      const doc = await openToWrite(bytes);
      await change(doc);
      const saved = doc.save();
      doc.dispose();
      expect(toLatin1(saved)).not.toBe(toLatin1(bytes));
      expect(same(await drawings(saved), await drawings(bytes))).toBe(true);
      expect(await spacesOf(saved)).toContain('[/Separation');
    });

  it('by the command line', async () => {
    const bytes = pages(BOTH);
    const ops = [{ op: 'pdf_background_add', pages: [1, 2], color: '#ffffff' }];
    const result = await applyPdfOps(bytes, ops, {} as never);
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(same(await drawings(result.bytes!), await drawings(bytes))).toBe(true);
  });

  it('in every file that is written, without a trace of how', async () => {
    const bytes = pages(BOTH);
    const before = await drawings(bytes);
    const doc = await openToWrite(bytes);
    const outputs = [
      doc.save(),
      doc.save({ open: true }),
      doc.saveWithoutSecurity(),
      saveHandle(doc, doc.handle),
      await extractPages(doc, [0, 1]),
      ...(await extractPageRanges(doc, [[0, 1]])),
    ];
    doc.dispose();
    for (const op of ['pdf_pages_extract', 'pdf_pages_split']) {
      const how = op === 'pdf_pages_extract' ? { pages: [1, 2] } : { every: 2 };
      const result = await applyPdfOps(bytes, [{ op, ...how }], {} as never);
      if (!result.ok) throw new Error(JSON.stringify(result));
      outputs.push(result.outputs![0]!.bytes);
    }
    for (const output of outputs) {
      expect(await spacesOf(output)).not.toContain('ICCBased');
      expect((await spacesOf(output)).match(/\/Separation \/\w+/g)).toHaveLength(3);
      expect(toLatin1(output)).not.toContain(KEPT_SPACE);
      expect(same(await drawings(output), before)).toBe(true);
    }
  });

  it('as one function writes every file', () => {
    const sources = import.meta.glob<string>('/src/**/*.{ts,svelte}', {
      query: '?raw',
      import: 'default',
      eager: true,
    });
    const writers = Object.keys(sources).filter((path) =>
      /FPDF_Save(AsCopy|WithVersion)\(/.test(sources[path]!),
    );
    expect(writers).toEqual(['/src/engine/pdfium/write.ts']);
  });

  it('and a title in a file that had none', async () => {
    const doc = await openToWrite(pages(BOTH));
    writeMetadata(doc, { title: 'New' });
    const reopened = await PdfDocument.open(doc.save());
    expect(readMetadata(reopened).title).toBe('New');
    reopened.dispose();
    doc.dispose();
  });

  it('and the looks of the fields, which no reader is to draw again', async () => {
    for (const parts of [BOTH, ['', '0 g'] as Kind]) {
      const plain = toLatin1(pages(parts));
      const at = plain.indexOf('<< /Type /Catalog');
      const form = '/AcroForm << /Fields [] /NeedAppearances true /SigFlags 0 >> ';
      // the objects after it move, which a cross-reference table made anew allows for
      const bytes = fromLatin1(
        `${plain.slice(0, at)}<< ${form}${plain.slice(at + 3)}`.replace(
          /startxref\s+\d+/,
          'startxref 0',
        ),
      );
      const doc = await openToWrite(bytes);
      expect(doc.keepAppearances()).toBe(true);
      // not packed, so that the form can be read as text
      const saved = toLatin1(doc.save({ open: true }));
      doc.dispose();
      expect(saved).toContain('/SigFlags 0');
      expect(saved).not.toMatch(/NeedAppearances\s+true/);
      expect(saved).not.toContain(KEPT_SPACE);
    }
  });

  it('and a picture like one that is redacted', async () => {
    const picture = streamBody(
      '/Type /XObject /Subtype /Image /Width 90 /Height 90 /ColorSpace /DeviceGray /BitsPerComponent 8',
      'x'.repeat(8100),
    );
    const page = (own: number) =>
      `<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /XObject << /Im ${own} 0 R >> ${named(INKS)} >> >>`;
    const bytes = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 /MediaBox [0 0 200 200] >>' },
        { num: 3, body: page(6) },
        { num: 4, body: streamBody('', `q 60 0 0 60 100 20 cm /Im Do Q ${bars(['1', '1', '1'])}`) },
        { num: 5, body: page(7) },
        { num: 6, body: picture },
        { num: 7, body: picture },
      ],
      1,
    );
    const doc = await openToWrite(bytes);
    markAreaRedaction(doc, 0, { left: 95, right: 165, top: 85, bottom: 15 });
    await applyRedactions(doc);
    const saved = doc.save();
    doc.dispose();
    const [first, second] = await drawings(saved);
    const before = await drawings(bytes);
    expect(first === before[0]).toBe(false);
    expect(second === before[1]).toBe(true);
  });

  it("by the app's redaction, which opens the file itself", async () => {
    const bytes = pages(BOTH);
    const areas = [{ index: 0, rect: { left: 15, right: 100, top: 165, bottom: 145 } }];
    const args = [false, areas];
    const { bytes: saved } = await operate({ name: 'redact', bytes, password: undefined, args });
    expect(same(await drawings(saved), await drawings(bytes))).toBe(true);
    expect(await spacesOf(saved)).toContain('[/Separation');
  });

  for (const [kind, parts] of Object.entries({
    'a gradient': DRAWN['a gradient']!,
    'a spot colour': SPACES.Separation!,
  }))
    it(`by flattened form fields: ${kind}`, async () => {
      const bytes = pages(parts, buildClassicPdf, FIELD);
      const flat = await operate({ name: 'flatten', bytes, password: undefined, args: [] });
      expect(toLatin1(flat)).not.toContain('/Widget');
      expect(same(await drawings(flat), await drawings(bytes))).toBe(true);
      if (kind === 'a spot colour') expect(await spacesOf(flat)).toContain('[/Separation');
      expect(toLatin1(flat)).not.toContain(KEPT_SPACE);
    });

  it('by a split into a grid', async () => {
    const saved = await createGridSplit(pages(BOTH), 2);
    expect(await spacesOf(saved)).toContain('[/Separation');
    expect(toLatin1(saved)).not.toContain(KEPT_SPACE);
  });

  it('in the app, where the file itself is never the repaired one', async () => {
    const bytes = pages(BOTH);
    const before = await drawings(bytes);
    await documentStore.getState().openBytes({ name: 'a.pdf', bytes });
    await enterEditMode();
    expect(await currentDocumentBytes()).toBe(bytes);
    exitEditMode();
    const color = { r: 255, g: 255, b: 255, a: 1 };
    expect(await decorationActions.background({ color, opacity: 1, pages: [0, 1] })).toBe(true);
    const saved = documentStore.getState().file!.bytes;
    expect(saved).not.toBe(bytes);
    expect(same(await drawings(saved), before)).toBe(true);
    documentStore.getState().close();
  });
});
