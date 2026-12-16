// SPDX-License-Identifier: Apache-2.0
// Redaction is true content removal (docs/spec/parity/pdf.md, Redaction): a picture under a
// plain (not rasterised) mark must not survive in the saved bytes, neither drawn on the page
// nor as a leftover stream object.
import { unzlibSync } from 'fflate';
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { readBytes, withAlloc } from '@/engine/pdfium/memory';
import { applyRedactions, markAreaRedaction } from '@/engine/pdfium/redact';
import { renderPage } from '@/engine/pdfium/render';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';

const FULL = 'SECRET_PICTURE_PIXELS_A';
const PART = 'PARTLY_SECRET_PIXELS_BB';
const IMAGE = 3;

// One row of grey pixels whose values spell the marker, so its bytes are findable.
const image = (data: string) =>
  streamBody(
    `/Type /XObject /Subtype /Image /Width ${data.length} /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8`,
    data,
  );

/** Two 160 x 40 pt pictures: one at y 300, one at y 100. */
function twoPictures(): Uint8Array {
  return buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
      {
        num: 3,
        body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R /Im2 6 0 R >> >> >>',
      },
      {
        num: 4,
        body: streamBody('', 'q 160 0 0 40 20 300 cm /Im1 Do Q q 160 0 0 40 20 100 cm /Im2 Do Q'),
      },
      { num: 5, body: image(FULL) },
      { num: 6, body: image(PART) },
    ],
    1,
  );
}

/** The decoded sample bytes of every picture on the page, in drawing order. */
function pictureSamples(doc: PdfDocument, pageIndex: number): string[] {
  const m = doc.m;
  const page = doc.page(pageIndex);
  const out: string[] = [];
  for (let i = 0; i < m.FPDFPage_CountObjects(page); i++) {
    const obj = m.FPDFPage_GetObject(page, i);
    if (m.FPDFPageObj_GetType(obj) !== IMAGE) continue;
    const len = m.FPDFImageObj_GetImageDataDecoded(obj, 0, 0);
    out.push(
      toLatin1(
        withAlloc(m, len, (p) => {
          m.FPDFImageObj_GetImageDataDecoded(obj, p, len);
          return readBytes(m, p, len);
        }),
      ),
    );
  }
  return out;
}

/** Every stream of the file, raw and (where it inflates) decoded, as one string. */
function allStreamData(bytes: Uint8Array): string {
  const text = toLatin1(bytes);
  const parts: string[] = [];
  const start = /stream\r?\n/g;
  for (let found = start.exec(text); found; found = start.exec(text)) {
    const from = found.index + found[0].length;
    const to = text.indexOf('endstream', from);
    if (to < 0) break;
    const raw = bytes.subarray(from, to);
    parts.push(toLatin1(raw));
    try {
      parts.push(toLatin1(unzlibSync(raw)));
    } catch {
      // not Flate: the raw bytes are already in the list
    }
  }
  return parts.join('\n');
}

/** Grey letters of a marker as PDFium may widen them: each byte once, or three times (RGB). */
const holds = (samples: string, marker: string) =>
  samples.includes(marker) || samples.includes([...marker].map((c) => c.repeat(3)).join(''));

async function redacted(): Promise<Uint8Array> {
  const doc = await PdfDocument.open(twoPictures());
  try {
    // The whole first picture, and the left half of the second (x 20..100 of 20..180).
    markAreaRedaction(doc, 0, { left: 10, bottom: 290, right: 190, top: 350 });
    markAreaRedaction(doc, 0, { left: 10, bottom: 90, right: 100, top: 150 });
    expect(applyRedactions(doc)).toBe(1);
    return doc.save();
  } finally {
    doc.dispose();
  }
}

it('redaction applies true content removal: a picture under the mark keeps no recoverable pixels in the saved file', async () => {
  expect(holds(allStreamData(twoPictures()), FULL)).toBe(true);
  const bytes = await redacted();
  const streams = allStreamData(bytes);
  expect(holds(streams, FULL)).toBe(false);
  expect(streams).not.toContain('SECRET_PICTURE');
  const doc = await PdfDocument.open(bytes);
  try {
    const [first] = pictureSamples(doc, 0);
    for (const ch of new Set(FULL)) expect(first).not.toContain(ch.repeat(3));
  } finally {
    doc.dispose();
  }
});

it('redaction of part of a picture removes only the pixels under the mark', async () => {
  const bytes = await redacted();
  const streams = allStreamData(bytes);
  expect(holds(streams, PART)).toBe(false);
  const doc = await PdfDocument.open(bytes);
  try {
    const second = pictureSamples(doc, 0)[1]!;
    // Columns 0..10 lie under the mark (80 of 160 pt over 23 pixels); the rest stay.
    expect(holds(second, PART.slice(0, 11))).toBe(false);
    expect(holds(second, PART.slice(13))).toBe(true);
    const bitmap = renderPage(doc, 0, { scale: 1 });
    const pixel = (x: number, y: number) => {
      const i = ((400 - y) * bitmap.width + x) * 4;
      return [...bitmap.data.slice(i, i + 3)];
    };
    expect(pixel(50, 120)).toEqual([0, 0, 0]);
    expect(pixel(50, 320)).toEqual([0, 0, 0]);
    expect(pixel(150, 120)).not.toEqual([0, 0, 0]);
  } finally {
    doc.dispose();
  }
});
