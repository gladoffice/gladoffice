// SPDX-License-Identifier: Apache-2.0
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { convertPdfToDocx, convertPdfToPptx, type PdfiumModule } from '@gladoffice/pdf2docx';
import { PdfDocument } from '@/engine/pdfium/document';
import { getPdfium } from '@/engine/pdfium/module';
import { rasterizePage } from '@/engine/pdfium/redact';
import { extractPageText } from '@/engine/pdfium/text';
import { prepareOfficePdf } from '@/engine/convert/officeOcr';
import './helpers/pdfium';

it('scanned copy rebuilds as editable Word and PowerPoint', async () => {
  const source = await PdfDocument.open(readFileSync('tests/fixtures/libreoffice-paragraphs.pdf'));
  try {
    const originalText = extractPageText(source, 0);
    expect(originalText).toContain('Annual Meeting Minutes');
    await rasterizePage(source, 0, 150);
    const pdf = await prepareOfficePdf(source.saveWithoutSecurity(), {
      assets: { langPath: join(process.cwd(), 'assets', 'tessdata'), cacheMethod: 'none' },
    });
    const pdfium = (await getPdfium()).pdfium as unknown as PdfiumModule;
    const word = unzipSync((await convertPdfToDocx(pdf, { pdfium })).docx);
    const document = strFromU8(word['word/document.xml']!);
    expect(document.replace(/<[^>]+>/g, '')).toContain('Annual Meeting Minutes');
    expect(document.replace(/<[^>]+>/g, '')).toContain('The board met on Tuesday');
    expect(document).not.toContain('<w:vanish');
    expect(document).not.toContain('<w:drawing');
    const slides = unzipSync((await convertPdfToPptx(pdf, { pdfium })).pptx);
    const slide = strFromU8(slides['ppt/slides/slide1.xml']!);
    expect(slide.replace(/<[^>]+>/g, '')).toContain('Annual Meeting Minutes');
    expect(slide).not.toContain('<p:pic');
    expect(extractPageText(source, 0).trim()).toBe('');
  } finally {
    source.dispose();
  }
}, 120_000);
