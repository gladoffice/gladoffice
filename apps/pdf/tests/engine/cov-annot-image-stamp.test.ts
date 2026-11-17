// SPDX-License-Identifier: Apache-2.0
// Review › Stamp › Custom stamp from image… keeps the picked JPEG's own bytes in the stamp
// (ReviewTab pickStampImage sets `image.jpeg`); this checks the engine embeds them as a
// JPEG (DCTDecode) image that renders and survives a save. The app-side picker is covered
// in tests/app/cov-review-stamps.test.ts.
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { renderPage } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';

/** A real 16 × 8 baseline JPEG, solid rgb(20, 40, 200). */
const BLUE_JPEG = Uint8Array.from(
  atob(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRQBAwQEBQQFCQUFCRQNCw0UFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFP/AABEIAAgAEAMBEQACEQEDEQH/xAGiAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgsQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+gEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoLEQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/APjSv7dPggoA/wD/2Q==',
  ),
  (c) => c.charCodeAt(0),
);

describe('custom image stamp from a JPEG', () => {
  it('embeds the picked JPEG bytes as a DCTDecode image that renders after a save', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    // The decoded pixels are white: only the embedded JPEG can paint the stamp blue.
    const rgba = new Uint8Array(16 * 8 * 4).fill(255);
    createAnnotation(doc, 0, {
      subtype: ANNOT.STAMP,
      rect: { left: 100, bottom: 100, right: 300, top: 200 },
      image: { rgba, width: 16, height: 8, jpeg: BLUE_JPEG },
    });
    const bytes = doc.save();
    doc.dispose();

    expect(new TextDecoder('latin1').decode(bytes)).toContain('/DCTDecode');
    const reopened = await PdfDocument.open(bytes);
    const list = readAnnotations(reopened, 0);
    expect(list).toHaveLength(1);
    expect(list[0]!.subtype).toBe(ANNOT.STAMP);
    const bmp = renderPage(reopened, 0, { scale: 1 });
    const i = ((842 - 150) * bmp.width + 200) * 4;
    expect(bmp.data[i + 2]!).toBeGreaterThan(150);
    expect(bmp.data[i]!).toBeLessThan(100);
    reopened.dispose();
  });
});
