// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { fitRows, layoutRows, stepRow } from '@/app/view/spread';

const pages = [
  { width: 200, height: 400 },
  { width: 400, height: 200 },
  { width: 200, height: 400 },
];

it('PDF facing view shares mixed-size row geometry with fit and page coordinates', () => {
  const zoom = fitRows(pages, true, 'fit-width', { width: 900, height: 600 }, 0);
  expect(zoom).toBeCloseTo((900 - 48 - 16) / 600);
  const layout = layoutRows(pages, true, zoom, 900);
  expect(layout.rows.map((row) => row.pages)).toEqual([[0, 1], [2]]);
  expect(layout.tops[0]).toBe(layout.tops[1]);
  expect(layout.lefts[1]! - layout.lefts[0]!).toBe(Math.round(200 * zoom) + 16);
  expect(layout.rows[0]!.height).toBe(Math.round(400 * zoom));
  expect(layout.rows[0]!.width).toBeLessThanOrEqual(853);
  expect(layout.tops[2]).toBe(layout.tops[0]! + layout.rows[0]!.height + 16);
  expect(fitRows(pages, true, 'fit-page', { width: 900, height: 600 }, 1)).toBeCloseTo(552 / 400);
  expect(stepRow(3, true, 1, 1)).toBe(2);
  expect(stepRow(3, true, 2, 1)).toBe(2);
  expect(stepRow(3, true, 2, -1)).toBe(0);
});

it('PDF single-page layout and empty documents retain bounded geometry', () => {
  const layout = layoutRows(pages, false, 1, 900);
  expect(layout.rows.map((row) => row.pages)).toEqual([[0], [1], [2]]);
  expect(layout.tops).toEqual([24, 440, 656]);
  expect(layout.lefts).toEqual([350, 250, 350]);
  expect(layoutRows([], true, 1, 900).total).toBe(48);
  expect(stepRow(0, true, 0, 1)).toBe(0);
});

it('PDF facing margins reserve outside slots and grow rows without changing local page coordinates', () => {
  const margins = [
    { side: 'left' as const, width: 304, height: 700 },
    { side: 'right' as const, width: 304 },
  ];
  const layout = layoutRows(pages, true, 1, 1500, margins);
  expect(layout.rows[0]?.width).toBe(1224);
  expect(layout.rows[0]?.height).toBe(700);
  expect(layout.lefts[0]).toBe(138 + 304);
  expect(layout.lefts[1]).toBe(layout.lefts[0]! + 200 + 16);
  expect(layout.tops[2]).toBe(740);
  expect(fitRows(pages, true, 'fit-width', { width: 1500, height: 900 }, 0, margins)).toBeCloseTo(
    (1500 - 48 - 16 - 608) / 600,
  );
});
