// SPDX-License-Identifier: Apache-2.0
import './helpers/pdfium';
import { expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { headingFixture } from './helpers/headingFixture';
import { readHeadingLines } from '@/engine/pdfium/heading-lines';
import { outlineFromLines } from '@/app/navigation/heading-outline';

it('PDFium heading lines preserve text size and displayed baseline without changing saved content', async () => {
  const bytes = await headingFixture();
  const doc = await PdfDocument.open(bytes);
  try {
    const before = doc.save();
    const lines = [0, 1, 2].flatMap((page) => readHeadingLines(doc, page).lines);
    expect(lines.find((l) => l.text === 'Chapter 1')).toMatchObject({
      size: 24,
      pageIndex: 0,
      y: 700,
    });
    const outline = outlineFromLines(lines);
    expect(outline.map((n) => n.title)).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 3']);
    expect(outline[0]?.children[0]?.title).toBe('Section 1');
    expect(doc.save()).toEqual(before);
    const reopened = await PdfDocument.open(doc.save());
    try {
      expect(readHeadingLines(reopened, 0).lines.map((l) => l.text)).toEqual(
        readHeadingLines(doc, 0).lines.map((l) => l.text),
      );
    } finally {
      reopened.dispose();
    }
  } finally {
    doc.dispose();
  }
});
it('PDFium heading extraction bounds character work and releases the text page', async () => {
  const doc = await PdfDocument.open(await headingFixture());
  try {
    expect(readHeadingLines(doc, 0, 8).characters).toBe(8);
    expect(readHeadingLines(doc, 0).lines.length).toBeGreaterThan(8);
  } finally {
    doc.dispose();
  }
});
