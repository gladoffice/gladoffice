// SPDX-License-Identifier: Apache-2.0
// Links of copied, added and split pages (docs/spec/pdf-page-tools.md).
import { expect, it } from 'vitest';
import { get } from '@/engine/pdfdoc/compact';
import { createGridSplit } from '@/engine/pdfdoc/page-tools-grid';
import { PdfDocument } from '@/engine/pdfium/document';
import { readLinks } from '@/engine/pdfium/links';
import { duplicatePages, importFilePages, replacePages } from '@/engine/pdfium/pages';
import { buildClassicPdf } from './text/pdfFixtures';

const PAGE = '/Type /Page /Parent 2 0 R /MediaBox [0 0 300 500]';

/** Three pages; the links are on the first, and /place is on the page of object `place`. */
const book = (targets: string[], place = 5): Uint8Array =>
  buildClassicPdf(
    [
      { num: 1, body: `<< /Type /Catalog /Pages 2 0 R /Dests << /place [${place} 0 R /Fit] >> >>` },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>' },
      {
        num: 3,
        body: `<< ${PAGE} /Annots [${targets.map((_, i) => `${10 + i} 0 R`).join(' ')}] >>`,
      },
      { num: 4, body: `<< ${PAGE} >>` },
      { num: 5, body: `<< ${PAGE} >>` },
      ...targets.map((target, i) => ({
        num: 10 + i,
        body: `<< /Type /Annot /Subtype /Link /Rect [10 10 50 50] ${target} >>`,
      })),
    ],
    1,
  );
const CONTENTS = [
  '/Dest [5 0 R /XYZ null 400 null]',
  '/A << /S /GoTo /D [5 0 R /Fit] >>',
  '/Dest /place',
  '/A << /S /GoTo /D /place >>',
  '/Dest [4 0 R /Fit]',
  '/Dest [3 0 R /Fit]',
];
const targets = (doc: PdfDocument, page: number) =>
  readLinks(doc, page).map((link) => link.pageIndex);

it('the copy of a contents page keeps its links, to the copies of the pages copied with it', async () => {
  const doc = await PdfDocument.open(book(CONTENTS));
  await duplicatePages(doc, [0]);
  expect(targets(doc, 0)).toEqual([3, 3, 3, 3, 2, 0]);
  expect(targets(doc, 1)).toEqual([3, 3, 3, 3, 2, 1]);
  doc.dispose();
  const both = await PdfDocument.open(book(CONTENTS));
  await duplicatePages(both, [0, 2]);
  expect(targets(both, 0)).toEqual([2, 2, 2, 2, 1, 0]);
  expect(targets(both, 3)).toEqual([4, 4, 4, 4, 1, 3]);
  both.dispose();
});

it('a link to a page that was not added opens nothing, also where the file has a place of that name', async () => {
  const doc = await PdfDocument.open(book(CONTENTS));
  await importFilePages(doc, book(CONTENTS, 4), 3, [0]);
  const saved = await PdfDocument.open(doc.save());
  doc.dispose();
  expect(targets(saved, 0)).toEqual([2, 2, 2, 2, 1, 0]);
  expect(targets(saved, 3)).toEqual([undefined, undefined, undefined, undefined, undefined, 3]);
  saved.dispose();
});

it('a mended link has its page and no name, which Poppler does not find beside old /Dests', async () => {
  const doc = await PdfDocument.open(book(CONTENTS));
  await replacePages(doc, [2], book([]), [1]);
  const saved = await PdfDocument.open(doc.save());
  doc.dispose();
  expect(targets(saved, 0)).toEqual([2, 2, 2, 2, 1, 0]);
  const pdf = saved.readForCopy();
  const links = pdf.numbers.map((num) => pdf.object(num).value).filter((o) => get(o, 'Rect'));
  const kept = links.map((link) => [!!get(link, 'Dest'), !!get(link, 'A')]);
  expect(kept.filter(([dest, action]) => dest === action)).toEqual([]);
  expect(kept.filter(([dest]) => dest)).toHaveLength(2);
  saved.dispose();
});

it('PDF grid split: a link opens the part of its page that has the place', async () => {
  const links = [
    '/Dest [5 0 R /XYZ null 400 null]',
    '/Dest [5 0 R /XYZ null 100 null]',
    '/A << /S /GoTo /D [3 0 R /XYZ null 100 null] >>',
    '/Dest [4 0 R /Fit]',
  ];
  const doc = await PdfDocument.open(await createGridSplit(book(links), 4));
  for (const cell of [0, 1, 2, 3]) expect(targets(doc, cell)).toEqual([8, 10, 2, 4]);
  doc.dispose();
});
