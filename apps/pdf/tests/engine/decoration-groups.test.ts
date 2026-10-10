// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { beforeEach, expect, it } from 'vitest';
import './helpers/pdfium';
import { makeFixture } from './helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { addHeaderFooter, addWatermark } from '@/engine/pdfium/decorations';
import {
  readDecorationGroups,
  readPageDecorationRegions,
  removeDecorationGroup,
} from '@/engine/pdfium/decoration-groups';
import { createTextObjects, generateContent, insertObject } from '@/engine/pdfium/objects';
import { extractPageText } from '@/engine/pdfium/text';
import { setCjkFontSource, setCjkRegion, setFallbackFontSource } from '@/engine/text/config';

const style = { font: 'Helvetica' as const, size: 16, color: { r: 0, g: 0, b: 0, a: 255 } };
beforeEach(() => {
  setCjkRegion('SC');
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
  setCjkFontSource({
    bytes: new Uint8Array(readFileSync('tests/fixtures/fonts/NotoSansSC-Test.ttf')),
  });
});

it('PDF saved GladOffice decoration identity survives reopen and cannot match unmarked body text', async () => {
  const doc = await PdfDocument.open(await makeFixture('two-pages'));
  try {
    for (const object of createTextObjects(doc, 'DRAFT', style, { x: 40, y: 400, anchor: 'left' }))
      insertObject(doc, 0, object);
    generateContent(doc, 0);
    await addWatermark(doc, {
      kind: 'text',
      text: 'DRAFT',
      style,
      opacity: 0.3,
      rotation: 45,
      position: 'tile',
      pages: [0, 1],
    });
    await addHeaderFooter(doc, {
      header: { left: 'Header' },
      footer: { center: 'Page {page}' },
      margin: 30,
      style,
      pages: [0, 1],
    });
    const groups = readDecorationGroups(doc);
    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.kind)).toEqual(['watermark', 'header-footer']);
    const reopened = await PdfDocument.open(doc.save());
    try {
      expect(readDecorationGroups(reopened)).toEqual(groups);
      expect(removeDecorationGroup(reopened, groups[0]!.id)).toBe(24);
      const result = await PdfDocument.open(reopened.save());
      try {
        expect(readDecorationGroups(result)).toEqual([groups[1]]);
        expect(extractPageText(result, 0).match(/DRAFT/g)).toHaveLength(1);
        expect(extractPageText(result, 1)).not.toContain('DRAFT');
        expect(extractPageText(result, 0)).toContain('Header');
        const before = result.save();
        expect(removeDecorationGroup(result, 'unmarked-body')).toBe(0);
        expect(result.save()).toEqual(before);
      } finally {
        result.dispose();
      }
    } finally {
      reopened.dispose();
    }
  } finally {
    doc.dispose();
  }
});

it('PDF decoration marks preserve searchable CJK vector output and image watermarks', async () => {
  const doc = await PdfDocument.open(await makeFixture('text'));
  try {
    await addWatermark(doc, {
      kind: 'text',
      text: '中文',
      style,
      opacity: 0.4,
      rotation: 0,
      position: 'center',
      pages: [0],
    });
    await addWatermark(doc, {
      kind: 'image',
      image: { width: 1, height: 1, rgba: new Uint8ClampedArray([0, 0, 255, 255]) },
      opacity: 0.5,
      rotation: 0,
      position: 'bottom',
      pages: [0],
    });
    const output = await PdfDocument.open(doc.save());
    try {
      expect(extractPageText(output, 0)).toContain('中文');
      const groups = readDecorationGroups(output);
      expect(groups).toHaveLength(2);
      expect(output.m.FPDFPageObj_GetType(output.m.FPDFPage_GetObject(output.page(0), 1))).toBe(1);
      expect(removeDecorationGroup(output, groups[1]!.id)).toBe(1);
      expect(extractPageText(output, 0)).toContain('中文');
    } finally {
      output.dispose();
    }
  } finally {
    doc.dispose();
  }
});

it.each([0, 1, 2, 3])(
  'PDF decoration hit regions follow offset crop boxes, rotation and zoom (%i)',
  async (rotation) => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    try {
      await addWatermark(doc, {
        kind: 'text',
        text: 'DRAFT',
        style,
        opacity: 0.4,
        rotation: 20,
        position: 'center',
        pages: [0],
      });
      const page = doc.page(0);
      doc.m.FPDFPage_SetCropBox(page, 10, 20, 550, 800);
      doc.invalidatePageInfo();
      const upright = readPageDecorationRegions(doc, 0)[0]!;
      const original = doc.pageInfo(0);
      doc.m.FPDFPage_SetRotation(page, rotation);
      doc.invalidatePageInfo();
      const regions = readPageDecorationRegions(doc, 0);
      expect(regions).toHaveLength(1);
      const info = doc.pageInfo(0);
      expect(regions[0]).toMatchObject({
        groupId: readDecorationGroups(doc)[0]!.id,
        kind: 'watermark',
        pageIndex: 0,
      });
      expect(regions[0]!.left).toBeGreaterThan(0);
      expect(regions[0]!.top).toBeGreaterThan(0);
      expect(regions[0]!.left + regions[0]!.width).toBeLessThan(info.width);
      expect(regions[0]!.top + regions[0]!.height).toBeLessThan(info.height);
      expect(regions[0]!.width).toBeGreaterThan(0);
      expect(regions[0]!.height).toBeGreaterThan(0);
      const expected = [
        [upright.left, upright.top, upright.width, upright.height],
        [
          original.height - upright.top - upright.height,
          upright.left,
          upright.height,
          upright.width,
        ],
        [
          original.width - upright.left - upright.width,
          original.height - upright.top - upright.height,
          upright.width,
          upright.height,
        ],
        [upright.top, original.width - upright.left - upright.width, upright.height, upright.width],
      ][rotation]!;
      for (const [index, actual] of [
        regions[0]!.left,
        regions[0]!.top,
        regions[0]!.width,
        regions[0]!.height,
      ].entries())
        expect(actual).toBeCloseTo(expected[index]!, 5);
    } finally {
      doc.dispose();
    }
  },
);
