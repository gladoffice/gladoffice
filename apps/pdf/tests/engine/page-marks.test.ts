// SPDX-License-Identifier: Apache-2.0
// Watermarks, numbers, headers and backgrounds drawn on one sheet (docs/spec/editors/pdf.md, Marks on many pages).
import './helpers/pdfium';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { get, readCanonicalPdf, resolveValue } from '@/engine/pdfdoc/compact';
import { addBatesNumbers } from '@/engine/pdfium/bates';
import { decorate, type DecorationEdit } from '@/engine/pdfium/decorate';
import {
  markNames,
  readDecorationGroups,
  removeDecorationGroup,
} from '@/engine/pdfium/decoration-groups';
import {
  addBackground,
  addHeaderFooter,
  addPageNumbers,
  addWatermark,
} from '@/engine/pdfium/decorations';
import { PdfDocument } from '@/engine/pdfium/document';
import { renderPage } from '@/engine/pdfium/render';
import { encryptDocument } from '@/engine/pdfium/security';
import { extractPageText } from '@/engine/pdfium/text';
import { createSelfSignedId, signDocument } from '@/engine/sign';
import { setFallbackFontSource } from '@/engine/text/config';
import { fromLatin1, toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { decodeFormContent } from '@/engine/text/pdfdoc/formContent';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';

beforeAll(() => {
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
});

const text = (words: string) => `BT /F1 12 Tf 20 150 Td (${words}) Tj ET`;
/** Pages with resources of their own, shared and inherited ones, and contents that leave a state behind. */
const PAGES: [entries: string, ...contents: string[]][] = [
  ['/Resources << /Font << /F1 3 0 R >> >>', `1 0 0 rg 0.5 0 0 0.5 30 30 cm ${text('own')}`],
  ['/Resources 4 0 R', text('shared (q inside')],
  ['/Resources 4 0 R /Rotate 90', `q 2 0 0 2 0 0 cm ${text('left open')}`],
  ['/CropBox [20 30 180 190]', 'q 0 1 0 rg', `${text('in two parts')} Q`],
  ['/Rotate 180', `${text('closed twice')} Q Q 0 0 1 rg 1 0 0 1 9 9 cm`],
  [''],
];
const FONTS = '<< /Font << /F1 3 0 R >> >>';
function source(
  pages = PAGES,
  resources = FONTS,
  more: { num: number; body: string }[] = [],
): Uint8Array {
  const objects = [
    ...more,
    { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
    { num: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
    { num: 4, body: resources },
  ];
  const kids = pages.map(([entries, ...contents], index) => {
    const num = 10 + index * 10;
    contents.forEach((content, k) =>
      objects.push({ num: num + 1 + k, body: streamBody('', content.replace('(q', '\\(q')) }),
    );
    const refs = contents.map((_, k) => `${num + 1 + k} 0 R`).join(' ');
    const held = contents.length ? `/Contents ${contents.length > 1 ? `[${refs}]` : refs}` : '';
    objects.push({ num, body: `<< /Type /Page /Parent 2 0 R ${entries} ${held} >>` });
    return `${num} 0 R`;
  });
  const tree = `/Kids [${kids.join(' ')}] /Count ${pages.length} /MediaBox [0 0 200 300]`;
  objects.push({ num: 2, body: `<< /Type /Pages ${tree} /Resources ${resources} >>` });
  return buildClassicPdf(objects, 1);
}

const style = { font: 'Helvetica', size: 10, color: { r: 200, g: 0, b: 90, a: 255 } } as const;
const pages = PAGES.map((_, index) => index);
const pixels = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 37) % 256);
const image = { rgba: pixels(6 * 4 * 4), width: 6, height: 4 };
const mark = { opacity: 0.4, rotation: 30, pages } as const;
const header = { left: 'Żółć {page}', right: 'B' };
const color = { r: 250, g: 240, b: 200, a: 255 };
const EDITS: Record<string, DecorationEdit> = {
  'a text watermark': {
    kind: 'watermark',
    spec: { ...mark, kind: 'text', text: 'DRAFT', position: 'tile' },
  },
  'a picture behind': {
    kind: 'watermark',
    spec: { ...mark, kind: 'image', image, position: 'center', behind: true },
  },
  'a header and footer': {
    kind: 'headerFooter',
    spec: { header, footer: { center: '{page} / {total}' }, margin: 20, style, pages },
  },
  'page numbers': {
    kind: 'pageNumbers',
    spec: { position: 'bottom-right', format: 'p. {page}', start: 7, margin: 15, style, pages },
  },
  'Bates numbers': {
    kind: 'bates',
    spec: {
      ...{ start: 9, digits: 4, prefix: 'A-', suffix: '' },
      ...{ position: 'top-left', margin: 15, style, pages },
    },
  },
  'a background': { kind: 'background', spec: { color, image, opacity: 0.8, pages } },
};
/** The same marks, which PDFium writes page by page. */
async function onPages(doc: PdfDocument, edit: DecorationEdit): Promise<void> {
  if (edit.kind === 'watermark') await addWatermark(doc, edit.spec);
  if (edit.kind === 'headerFooter') await addHeaderFooter(doc, edit.spec);
  if (edit.kind === 'pageNumbers') await addPageNumbers(doc, edit.spec);
  if (edit.kind === 'bates') await addBatesNumbers(doc, edit.spec);
  if (edit.kind === 'background') addBackground(doc, edit.spec);
}

async function using<T>(
  bytes: Uint8Array,
  use: (doc: PdfDocument) => T | Promise<T>,
  password?: string,
): Promise<T> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    return await use(doc);
  } finally {
    doc.dispose();
  }
}
const decorated = (bytes: Uint8Array, edit: DecorationEdit, password?: string) =>
  using(bytes, async (doc) => (await decorate(doc, edit))!, password);
const drawings = (bytes: Uint8Array, password?: string) =>
  using(
    bytes,
    (doc) => doc.allPageInfos().map(({ index }) => renderPage(doc, index, { scale: 2 }).data),
    password,
  );
/** The greatest difference of a pixel's value, by page. */
const apart = (a: Uint8ClampedArray[], b: Uint8ClampedArray[]) =>
  a.map((page, k) => page.reduce((most, v, i) => Math.max(most, Math.abs(v - b[k]![i]!)), 0));
const same = PAGES.map(() => 0);
const texts = (bytes: Uint8Array, password?: string) =>
  using(bytes, (doc) => pages.map((page) => extractPageText(doc, page)), password);

describe('marks drawn on one sheet', () => {
  for (const [name, edit] of Object.entries(EDITS))
    it(`${name} looks and reads as PDFium writes it on each page`, async () => {
      const wanted = await using(source(), async (doc) => {
        await onPages(doc, edit);
        return doc.save();
      });
      const got = await decorated(source(), edit);
      expect(apart(await drawings(got), await drawings(source()))).not.toEqual(same);
      expect(apart(await drawings(got), await drawings(wanted))).toEqual(same);
      expect(await texts(got)).toEqual(await texts(wanted));
      const groups = (bytes: Uint8Array) =>
        using(bytes, (doc) => readDecorationGroups(doc).map(({ id: _, ...group }) => group));
      expect(await groups(got)).toEqual(await groups(wanted));
    });

  it('PDFium writes one content for 50 pages', async () => {
    const many = Array.from({ length: 60 }, () => PAGES[1]!);
    const all = many.map((_, index) => index);
    const spec = { position: 'top-left', format: '{page}', start: 1, margin: 9, style } as const;
    await using(source(many), async (doc) => {
      const writes = vi.spyOn(doc.m, 'FPDFPage_GenerateContent');
      const done = await decorate(doc, { kind: 'pageNumbers', spec: { ...spec, pages: all } });
      // and the blank pages of the sheets once each
      expect(writes).toHaveBeenCalledTimes(4);
      writes.mockRestore();
      await using(done!, (after) =>
        all.forEach((page) =>
          expect(extractPageText(after, page).match(/^\d+/m)?.[0]).toBe(`${page + 1}`),
        ),
      );
    });
  });

  it('keeps what the pages have byte for byte, and a picture once', async () => {
    const got = await decorated(source(), EDITS['a picture behind']!);
    const pdf = readCanonicalPdf(await using(got, (doc) => doc.rawSave().bytes));
    const streams = pdf.numbers.map((num) => pdf.object(num));
    const held = streams.filter((o) => o.stream).map((object) => decodeFormContent(pdf, object));
    for (const [, ...contents] of PAGES.filter((page) => !page[1]?.includes('(q')))
      for (const content of contents) expect(held).toContain(content);
    const pictures = streams.filter(({ value }) => {
      const subtype = resolveValue(pdf, get(value, 'Subtype'));
      return subtype?.kind === 'atom' && subtype.raw === '/Image' && get(value, 'SMask');
    });
    expect(pictures.length).toBeLessThanOrEqual(1);
  });

  it('the many marks of a page are one part, which sets its state once', async () => {
    const got = await decorated(source(), EDITS['a text watermark']!);
    const pdf = readCanonicalPdf(await using(got, (doc) => doc.rawSave().bytes));
    const marks = pdf.numbers
      .map((num) => pdf.object(num))
      .flatMap((object) => (object.stream ? (decodeFormContent(pdf, object) ?? []) : []))
      .filter((content) => content.includes('GladOfficeDecoration'));
    expect(marks.length).toBeGreaterThan(0);
    for (const content of marks) {
      expect(content.split(' BMC').length).toBeGreaterThan(2);
      expect(content.split('1 w 0 J 0 j')).toHaveLength(2);
    }
  });

  it('a group is taken out with what it drew with, others stay, and more can be added', async () => {
    const first = EDITS['a picture behind']!;
    const second = EDITS['a header and footer']!;
    const ids = (bytes: Uint8Array) =>
      using(bytes, (doc) => readDecorationGroups(doc).map(({ id }) => id));
    const one = await decorated(source(), first);
    const [picture] = await ids(one);
    const both = await decorated(one, second);
    const other = (await ids(both)).find((id) => id !== picture)!;
    const alone = await decorated(source(), second);

    const left = await decorated(both, { kind: 'remove', groupId: picture! });
    expect(await ids(left)).toEqual([other]);
    expect(apart(await drawings(left), await drawings(alone))).toEqual(same);
    expect(toLatin1(await using(left, (doc) => doc.rawSave().bytes))).not.toContain('/Image');

    const none = await decorated(left, { kind: 'remove', groupId: other });
    expect(await ids(none)).toEqual([]);
    expect(apart(await drawings(none), await drawings(source()))).toEqual(same);
    const again = await decorated(none, second);
    expect(apart(await drawings(again), await drawings(alone))).toEqual(same);
    expect(await using(none, (doc) => decorate(doc, { kind: 'remove', groupId: other }))).toBe(
      null,
    );
  });

  it('PDFium takes such a group out too, and a group that PDFium wrote is taken out here', async () => {
    const edit = EDITS['a header and footer']!;
    const ours = await using(await decorated(source(), edit), (doc) => {
      expect(removeDecorationGroup(doc, readDecorationGroups(doc)[0]!.id)).toBeGreaterThan(0);
      return doc.save();
    });
    const theirs = await using(source(), async (doc) => {
      await onPages(doc, edit);
      const [group] = readDecorationGroups(doc);
      return decorated(doc.save(), { kind: 'remove', groupId: group!.id });
    });
    for (const bytes of [ours, theirs])
      expect(apart(await drawings(bytes), await drawings(source()))).toEqual(same);
  });

  it('a protected and a signed file get them from PDFium, and stay what they are', async () => {
    const edit = EDITS['page numbers']!;
    const locked = await using(source(), (doc) => {
      encryptDocument(doc, { userPassword: 'user', ownerPassword: 'owner' });
      return doc.save();
    });
    const numbered = await decorated(locked, edit, 'owner');
    await expect(PdfDocument.open(numbered)).rejects.toMatchObject({ code: 'NEEDS_PASSWORD' });
    expect((await texts(numbered, 'user'))[5]).toContain('p. 12');

    const { id } = await createSelfSignedId({ name: 'Ann', password: 'x', days: 1 });
    const signed = await signDocument(source(), { id, pageIndex: 0 });
    const added = await decorated(signed, edit);
    expect(added.subarray(0, signed.length)).toEqual(signed);
    expect((await texts(added))[5]).toContain('p. 12');
  });

  const ID = '11111111-2222-4333-8444-555555555555';
  const remove = { kind: 'remove', groupId: ID } as const;
  const marked = (drawing: string) =>
    `/GladOfficeDecoration-v1-watermark-${ID} BMC q ${drawing} Q EMC`;
  const rgb = '/Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8';
  const logo = {
    num: 5,
    body: streamBody(`/Type /XObject /Subtype /Image ${rgb}`, '\xff\x00\x00'),
  };
  const empty = (...entries: string[]) =>
    drawings(source(entries.map((entry) => [entry, '']))).then((pages) => pages[0]!);

  it('a letterhead that draws the picture of a removed mark from the page keeps it', async () => {
    const form = '/Type /XObject /Subtype /Form /BBox [0 0 200 300]';
    const letter = { num: 6, body: streamBody(form, 'q 40 0 0 40 10 200 cm /Logo Do Q') };
    const table = '<< /XObject << /Logo 5 0 R /Letter 6 0 R >> >>';
    const mark = marked('20 0 0 20 100 50 cm /Logo Do');
    const page = (content: string) => source([['', content]], table, [logo, letter]);
    const got = await decorated(page(`/Letter Do ${mark}`), remove);
    expect(apart(await drawings(got), await drawings(page('/Letter Do')))).toEqual([0]);
  });

  it('the picture of a removed mark leaves the table that pages inherit', async () => {
    const mark = marked('20 0 0 20 100 50 cm /Logo Do');
    const pages: typeof PAGES = [
      ['', mark],
      ['', mark],
    ];
    const got = await decorated(source(pages, '<< /XObject << /Logo 5 0 R >> >>', [logo]), remove);
    expect(toLatin1(await using(got, (doc) => doc.rawSave().bytes))).not.toContain('/Image');
  });

  it('a mark after a picture in the content whose bytes open a string is taken out', async () => {
    const inline = 'q 9 0 0 9 0 0 cm BI /W 1 /H 1 /CS /RGB /BPC 8 ID (aa EI Q\n';
    const mark = marked('0 0 0 rg 50 50 20 20 re f');
    const got = await decorated(source([['', inline + mark]]), remove);
    expect(apart(await drawings(got), await drawings(source([['', inline]])))).toEqual([0]);
  });

  it.each(['Q 1 0 0 1 250 0 cm q', '1 0 0 1 250 0 cm % end page', '1 0 0 1 250 0 cm q'])(
    'a number stands in its place after %s',
    async (content) => {
      const edit = EDITS['page numbers'] as Extract<DecorationEdit, { kind: 'pageNumbers' }>;
      const number: DecorationEdit = { ...edit, spec: { ...edit.spec, pages: [0] } };
      const got = await drawings(await decorated(source([['', content]]), number));
      expect(apart(got, await drawings(await decorated(source([['', '']]), number)))).toEqual([0]);
      expect(apart(got, [await empty('')])).not.toEqual([0]);
    },
  );

  it.each(['/Rotate 90', '/CropBox [20 30 180 190]'])(
    'a background fills a page with %s',
    async (entries) => {
      const spec = { color: { r: 255, g: 0, b: 0, a: 255 }, opacity: 1, pages: [0] };
      const got = await decorated(source([[entries, '']]), { kind: 'background', spec });
      const [page] = await drawings(got);
      expect(page!.every((value, i) => value === [255, 0, 0, 255][i % 4])).toBe(true);
    },
  );

  it('marks are artifacts, for a tagged file', async () => {
    for (const edit of Object.values(EDITS))
      await using(await decorated(source(), edit), (doc) => {
        const page = doc.page(0);
        const objects = Array.from({ length: doc.m.FPDFPage_CountObjects(page) }, (_, index) =>
          markNames(doc, doc.m.FPDFPage_GetObject(page, index)),
        );
        expect(objects.filter((names) => names.includes('Artifact')).length).toBeGreaterThan(0);
        expect(objects.flat().filter((name) => name.startsWith('GladOfficePage'))).toEqual([]);
      });
  });

  it('what is left of a mark that many pages share is in the file once', async () => {
    const many = Array.from({ length: 40 }, () => PAGES[1]!);
    const spec = { ...mark, kind: 'text', text: 'DRAFT', position: 'center' } as const;
    const pages = many.map((_, index) => index);
    const one = await decorated(source(many), { kind: 'watermark', spec: { ...spec, pages } });
    const count = (bytes: Uint8Array) =>
      using(bytes, (doc) => readCanonicalPdf(doc.rawSave().bytes).numbers.length);
    const [group] = await using(one, readDecorationGroups);
    const none = await decorated(one, { kind: 'remove', groupId: group!.id });
    expect(await count(none)).toBeLessThanOrEqual(await count(one));
  });

  it('a content that cannot be read gets its marks all the same', async () => {
    const bytes = fromLatin1(
      toLatin1(source()).replace('/Length 46 >>', '/Length 46 /Filter /Unknown >>'),
    );
    const got = await decorated(bytes, EDITS['page numbers']!);
    expect((await texts(got))[1]).toContain('p. 8');
  });
});
