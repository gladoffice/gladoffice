// SPDX-License-Identifier: Apache-2.0
// Every page keeps its label when pages are deleted, added, moved or replaced, read in the saved
// file (docs/spec/pdf-page-tools.md, Page labels).
import './helpers/pdfium';
import { describe, expect, it } from 'vitest';
import { buildPdf } from '@/app/add-files/build';
import { labelTree } from '@/engine/pdfdoc/page-labels';
import { reorderPages } from '@/engine/pdfdoc/reorder';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  deletePages,
  duplicatePages,
  extractPageRanges,
  importFilePages,
  insertBlankPages,
  replacePages,
  splitByRanges,
} from '@/engine/pdfium/pages';
import { applyPdfOps } from '@/headless/apply';
import { encryptFixture } from './helpers/fixtures';
import { buildClassicPdf } from './text/pdfFixtures';

const SIZE = { width: 200, height: 200 };

/** A PDF of `count` pages with these label ranges, none when left out. */
function file(count: number, nums?: string): Uint8Array {
  const pages = Array.from({ length: count }, (_, i) => i + 3);
  const labels = nums ? `/PageLabels << /Nums [${nums}] >>` : '';
  const kids = pages.map((num) => `${num} 0 R`).join(' ');
  return buildClassicPdf(
    [
      { num: 1, body: `<< /Type /Catalog /Pages 2 0 R ${labels} >>` },
      {
        num: 2,
        body: `<< /Type /Pages /Kids [${kids}] /Count ${count} /MediaBox [0 0 200 200] >>`,
      },
      ...pages.map((num) => ({ num, body: '<< /Type /Page /Parent 2 0 R >>' })),
    ],
    1,
  );
}

const book = () => file(8, '0 << /S /r >> 3 << /S /D >> 6 << /S /D /P (A-) >>');
const appendix = () => file(2, '0 << /S /D /P <FEFF9644> /St 9 >>');

async function labels(bytes: Uint8Array, password?: string): Promise<string> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    return doc
      .allPageInfos()
      .map(({ label }) => label ?? 'none')
      .join(' ');
  } finally {
    doc.dispose();
  }
}

async function after(
  bytes: Uint8Array,
  change: (doc: PdfDocument) => unknown,
  password?: string,
): Promise<string> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    await change(doc);
    return await labels(doc.save(), password);
  } finally {
    doc.dispose();
  }
}

describe('page labels', () => {
  it('stay with the pages when others are deleted', async () => {
    expect(await labels(book())).toBe('i ii iii 1 2 3 A-1 A-2');
    expect(await after(book(), (doc) => deletePages(doc, [0, 4]))).toBe('ii iii 1 3 A-1 A-2');
  });

  it('stay with the pages when others are added; an empty page has none', async () => {
    expect(await after(book(), (doc) => insertBlankPages(doc, 4, 2, SIZE))).toBe(
      'i ii iii 1 none none 2 3 A-1 A-2',
    );
    expect(await after(book(), (doc) => duplicatePages(doc, [6]))).toBe(
      'i ii iii 1 2 3 A-1 A-1 A-2',
    );
  });

  it('come along with the pages of another file, or their numbers there', async () => {
    expect(await after(book(), (doc) => importFilePages(doc, appendix(), 3))).toBe(
      'i ii iii 附9 附10 1 2 3 A-1 A-2',
    );
    expect(await after(file(2), (doc) => importFilePages(doc, appendix(), 1))).toBe('1 附9 附10 2');
    expect(await after(book(), (doc) => replacePages(doc, [3], file(3), [1]))).toBe(
      'i ii iii 2 2 3 A-1 A-2',
    );
  });

  it('come along when files are merged into a new one', async () => {
    const pieces = [book(), file(2)].map((bytes) => ({ type: 'pdf', name: 'a', bytes }) as const);
    expect(await labels(await buildPdf(pieces))).toBe('i ii iii 1 2 3 A-1 A-2 1 2');
  });

  it('go with the pages that are extracted or split off', async () => {
    const doc = await PdfDocument.open(book());
    const parts = await extractPageRanges(doc, [[1, 2, 3], [7, 0], [4]]);
    doc.dispose();
    expect(await Promise.all(parts.map((part) => labels(part)))).toEqual([
      'ii iii 1',
      'A-2 i',
      '2',
    ]);
    expect(await splitByRanges(file(3), [[1, 2]]).then(([part]) => labels(part!))).toBe(
      'none none',
    );
  });

  it('that only repeat the page numbers stay the page numbers', async () => {
    const usual = () => file(4, '0 << /S /D >>');
    expect(await after(usual(), (doc) => deletePages(doc, [0]))).toBe('1 2 3');
    expect(await after(usual(), (doc) => insertBlankPages(doc, 1, 1, SIZE))).toBe('1 2 3 4 5');
    expect(await after(usual(), (doc) => importFilePages(doc, usual(), 4))).toBe('1 2 3 4 5 6 7 8');
    expect(await labels(await reorderPages(usual(), [3, 2, 1, 0]))).toBe('1 2 3 4');
    // beside other labels they are kept
    expect(await after(usual(), (doc) => importFilePages(doc, appendix(), 1))).toBe(
      '1 附9 附10 2 3 4',
    );
  });

  it('move with the pages, on the command line too', async () => {
    expect(await labels(await reorderPages(book(), [7, 0, 1, 2, 3, 4, 5, 6]))).toBe(
      'A-2 i ii iii 1 2 3 A-1',
    );
    const src = book();
    const ops = [{ op: 'pdf_pages_reverse' }, { op: 'pdf_pages_delete', pages: [1] }];
    const result = await applyPdfOps(src, ops, { readFile: () => src } as never);
    if (!result.ok) throw new Error(result.failure.error);
    expect(await labels(result.bytes!)).toBe('A-1 3 2 1 iii ii i');
  });

  it('are the numbers of an unlabelled document as it stands when labelled pages come in', async () => {
    const source = appendix();
    const ops = [
      { op: 'pdf_pages_delete', pages: [1] },
      { op: 'pdf_pages_insert_file', file: 'b.pdf', after: 1 },
      { op: 'pdf_pages_delete', pages: [1] },
    ];
    const result = await applyPdfOps(file(4), ops, { readFile: () => source } as never);
    if (!result.ok) throw new Error(result.failure.error);
    expect(await labels(result.bytes!)).toBe('附9 附10 2 3');
  });

  it('are encrypted in a protected file', async () => {
    const locked = await encryptFixture(book(), 'user', 'owner');
    expect(await after(locked, (doc) => deletePages(doc, [6]), 'user')).toBe('i ii iii 1 2 3 A-2');
  });

  it('are not written into a file whose pages never had any', async () => {
    const doc = await PdfDocument.open(file(3));
    deletePages(doc, [0]);
    expect(Buffer.from(doc.save()).toString('latin1')).not.toContain('/PageLabels');
    doc.dispose();
  });

  it('share a range while their numbers follow each other', () => {
    const text = (value: string) => ({ kind: 'atom', raw: `(${value})` }) as const;
    expect(labelTree(['1', '2', '3', 'A-09', 'A-10', 'iv', ''], text)).toBe(
      '<</Nums [0 <</S /D /St 1>> 3 <</P (A-0)/S /D /St 9>> 4 <</P (A-)/S /D /St 10>> 5 <</P (iv)>> 6 <<>>]>>',
    );
  });
});
