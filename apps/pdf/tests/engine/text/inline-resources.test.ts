// SPDX-License-Identifier: Apache-2.0
// What a page's resources hold inline outlives a text edit (docs/spec/editors/pdf.md, What a text
// edit keeps of its page).
import '../helpers/pdfium';
import { describe, expect, it } from 'vitest';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { PdfDocument } from '@/engine/pdfium/document';
import { renderPage } from '@/engine/pdfium/render';
import { prepareForEditing } from '@/engine/text/pdfdoc/prepareForEditing';
import { openForEditing, readPage, serialize, type EditSession } from '@/engine/text/session';
import { encryptFixture } from '../helpers/fixtures';
import { close, runs } from './cov-obj-helpers';
import { buildClassicPdf, buildXrefStreamPdf, streamBody } from './pdfFixtures';

const FADE = '<< /FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [0 0 1] /N 1 >>';
const SHADING =
  '<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [20 0 100 0] /Extend [true true] ' +
  `/Function ${FADE} >>`;
const PATTERN = `<< /Type /Pattern /PatternType 2 /Shading ${SHADING} >>`;
const BOX = '20 20 80 60 re';

/** Two pages that draw alike: [the resources, the drawing, objects from 20 on]. */
const KINDS: Record<string, [string, string, string[]?]> = {
  'a gradient': [`/Shading << /R1 ${SHADING} >>`, `q ${BOX} W n /R1 sh Q`],
  'a gradient in a table of its own': [
    '/Shading 20 0 R',
    `${BOX} W n /R1 sh`,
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

type Build = typeof buildClassicPdf | typeof buildXrefStreamPdf;
function pages([resources, drawing, more = []]: [string, string, string[]?], build: Build) {
  const page = `<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>`;
  return build(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      {
        num: 2,
        body: `<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 /MediaBox [0 0 200 200] /Resources << /Font << /F1 5 0 R >> ${resources} >> >>`,
      },
      { num: 3, body: page },
      { num: 4, body: streamBody('', `${drawing} BT /F1 12 Tf 20 150 Td (hello world) Tj ET`) },
      { num: 5, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      { num: 6, body: page },
      ...more.map((body, i) => ({ num: 20 + i, body })),
    ],
    1,
  );
}

/** The pixels of a page below its text. */
function drawing(pdf: PdfDocument, index: number): number[] {
  const { data, width } = renderPage(pdf, index, { scale: 1 });
  return [...data.slice(80 * width * 4)];
}

async function drawings(bytes: Uint8Array, password?: string): Promise<number[][]> {
  const pdf = await PdfDocument.open(bytes, password);
  try {
    return [0, 1].map((index) => drawing(pdf, index));
  } finally {
    pdf.dispose();
  }
}

async function start(bytes: Uint8Array, password?: string): Promise<EditSession> {
  const s = await openForEditing(bytes, password);
  readPage(s.store, 0);
  return s;
}

const type = (s: EditSession, nextText: string) =>
  s.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: runs(s)[0]!.id, nextText }));

describe('a text edit keeps what the page holds inline', () => {
  for (const [kind, parts] of Object.entries(KINDS))
    for (const build of [buildClassicPdf, buildXrefStreamPdf])
      it(`${kind}, in the saved file, after Undo and after a second save (${build.name})`, async () => {
        const bytes = pages(parts, build);
        const before = await drawings(bytes);
        expect(new Set(before[0]).size).toBeGreaterThan(1);
        const s = await start(bytes);
        type(s, 'hello earth');
        const saved = await serialize(s.doc);
        expect(await drawings(saved)).toEqual(before);
        s.store.undo();
        expect(await drawings(await serialize(s.doc))).toEqual(before);
        close(s);
        const again = await start(saved);
        type(again, 'hello moon');
        expect(await drawings(await serialize(again.doc))).toEqual(before);
        close(again);
      });

  it('in a protected file, which stays protected', async () => {
    const bytes = await encryptFixture(
      pages(KINDS['a gradient']!, buildClassicPdf),
      'user',
      'other',
    );
    const before = await drawings(bytes, 'user');
    const s = await start(bytes, 'user');
    type(s, 'hello earth');
    const saved = await serialize(s.doc);
    close(s);
    expect(await drawings(saved, 'user')).toEqual(before);
    await expect(PdfDocument.open(saved)).rejects.toMatchObject({ code: 'NEEDS_PASSWORD' });
  });

  it('and a page without anything inline is opened as it is', async () => {
    const bytes = pages(['/Shading << /R1 20 0 R >>', '/R1 sh', [SHADING]], buildClassicPdf);
    expect(await prepareForEditing(bytes)).toBe(bytes);
  });
});
