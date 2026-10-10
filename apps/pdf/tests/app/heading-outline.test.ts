// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { outlineFromLines, scanHeadingOutline } from '@/app/navigation/heading-outline';
import type { HeadingLine } from '@/engine/pdfium/heading-lines';
const line = (text: string, size: number, pageIndex = 0, y = 700): HeadingLine => ({
  text,
  size,
  pageIndex,
  y,
  x: 50,
  top: 800 - y,
  pageHeight: 800,
});
const body = (page = 0) =>
  Array.from({ length: 8 }, (_, i) =>
    line(
      'Body text has enough characters to establish the dominant text size.',
      12,
      page,
      600 - 20 * i,
    ),
  );
it('PDF generated outline groups wrapped headings into nested size tiers', () => {
  const outline = outlineFromLines([
    line('Opening chapter', 24),
    line('and its continuation', 24, 0, 670),
    ...body(),
    line('A smaller section', 18, 0, 350),
    ...body(1),
  ]);
  expect(outline).toHaveLength(1);
  expect(outline[0]?.title).toBe('Opening chapter and its continuation');
  expect(outline[0]?.children[0]?.title).toBe('A smaller section');
  expect(outline[0]?.fraction).toBeCloseTo(100 / 800);
});
it('PDF heading outline ignores repeated headers and ambiguous size distributions', () => {
  const lines = [0, 1, 2].flatMap((page) => [
    line('Repeated publication', 26, page, 790),
    line(`Chapter ${page + 1}`, 24, page),
    ...body(page),
  ]);
  expect(outlineFromLines(lines).map((n) => n.title)).toEqual([
    'Chapter 1',
    'Chapter 2',
    'Chapter 3',
  ]);
  expect(
    outlineFromLines([
      line('One small', 12),
      line('First callout', 18),
      line('Second callout', 18),
      line('Third callout', 24),
    ]),
  ).toEqual([]);
  expect(outlineFromLines([line('900 units', 30), ...body()])).toEqual([]);
});
it('PDF stale heading scans stop before reading or publishing a replaced document', async () => {
  let current = true;
  let reads = 0;
  const result = await scanHeadingOutline({
    pageCount: 50,
    readPage: (page) => {
      reads++;
      return { lines: [line(`Chapter ${page}`, 24, page), ...body(page)], characters: 500 };
    },
    isCurrent: () => current,
    yieldPage: async () => {
      current = false;
    },
  });
  expect(result).toBeNull();
  expect(reads).toBe(1);
});
it('PDF heading scans bound pages and characters while yielding between pages', async () => {
  let reads = 0;
  let yields = 0;
  await scanHeadingOutline({
    pageCount: 1000,
    readPage: (page, limit) => {
      reads++;
      expect(limit).toBeLessThanOrEqual(20000);
      return { lines: [line(`Chapter ${page}`, 24, page)], characters: limit };
    },
    isCurrent: () => true,
    yieldPage: async () => {
      yields++;
    },
  });
  expect(reads).toBe(50);
  expect(yields).toBe(50);
});
