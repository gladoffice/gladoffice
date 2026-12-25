// SPDX-License-Identifier: Apache-2.0
// Shared fixtures for the object-editing coverage tests (cov-obj-*.test.ts): a page with
// separate text runs and solid-colour pictures, saving and re-opening, and pixel reads.
import '../helpers/pdfium';
import { saveDocumentBytes } from '../helpers/fixtures';
import { getPdfium } from '@/engine/pdfium/module';
import { readF32, withAlloc, withUtf16 } from '@/engine/pdfium/memory';
import { openForEditing, readPage, serialize, type EditSession } from '@/engine/text/session';
import { InsertImageCommand } from '@/engine/text/commands/InsertImageCommand';
import { renderPage } from '@/engine/pdfium/render';
import type { PageRect } from '@/engine/text/types';

const PAGE_H = 842;

export interface Picture {
  rgb: [number, number, number];
  box: PageRect;
  /** pixel size; 2x1 by default so rotation and flips are visible in the pixels */
  px?: [number, number];
  /** per-pixel colours (row-major, top row first) instead of one solid colour */
  pixels?: Array<[number, number, number]>;
}

/** A 595x842 page holding one Helvetica text object per entry, far apart. */
export async function textPage(texts: Array<{ text: string; x: number; y: number }>) {
  const m = await getPdfium();
  const doc = m.FPDF_CreateNewDocument();
  const page = m.FPDFPage_New(doc, 0, 595, PAGE_H);
  const font = m.FPDFText_LoadStandardFont(doc, 'Helvetica');
  for (const t of texts) {
    const obj = m.FPDFPageObj_CreateTextObj(doc, font, 24);
    withUtf16(m, t.text, (ptr) => m.FPDFText_SetText(obj, ptr));
    m.FPDFPageObj_Transform(obj, 1, 0, 0, 1, t.x, t.y);
    m.FPDFPage_InsertObject(page, obj);
  }
  m.FPDFPage_GenerateContent(page);
  m.FPDF_ClosePage(page);
  const bytes = saveDocumentBytes(m, doc);
  m.FPDF_CloseDocument(doc);
  return bytes;
}

function rgbaOf(p: Picture): { rgba: Uint8ClampedArray; w: number; h: number } {
  const [w, h] = p.px ?? [1, 1];
  const colours = p.pixels ?? Array.from({ length: w * h }, () => p.rgb);
  return { rgba: new Uint8ClampedArray(colours.flatMap((c) => [...c, 255])), w, h };
}

/** Insert the pictures, save and re-open, so they are ordinary objects of the file. */
export async function pageWith(pictures: Picture[], base: Uint8Array): Promise<EditSession> {
  const first = await openForEditing(base);
  readPage(first.store, 0);
  for (const p of pictures) {
    const { rgba, w, h } = rgbaOf(p);
    first.store.dispatch(
      new InsertImageCommand({
        pageIndex: 0,
        rgba,
        pixelWidth: w,
        pixelHeight: h,
        ...p.box,
      }),
    );
  }
  const bytes = await serialize(first.doc);
  close(first);
  return open(bytes);
}

/** The saved bytes of `base` with the pictures added. */
export async function bytesWith(pictures: Picture[], base: Uint8Array): Promise<Uint8Array> {
  const session = await pageWith(pictures, base);
  try {
    return await serialize(session.doc);
  } finally {
    close(session);
  }
}

export async function open(bytes: Uint8Array): Promise<EditSession> {
  const session = await openForEditing(bytes);
  readPage(session.store, 0);
  return session;
}

/** Save the session and open the saved bytes in a fresh session (caller closes both). */
export async function reopen(session: EditSession): Promise<EditSession> {
  return open(await serialize(session.doc));
}

export function close(session: EditSession) {
  session.store.clearDocument();
  session.pdf.dispose();
}

/** RGB of the rendered page at PDF point (x, y). */
export function pixel(session: EditSession, x: number, y: number): number[] {
  session.doc.page(0).flushGenerate(session.doc.module);
  const bitmap = renderPage(session.pdf, 0, { scale: 1 });
  const index = (Math.floor(PAGE_H - y) * bitmap.width + Math.floor(x)) * 4;
  return [...bitmap.data.slice(index, index + 3)];
}

/** Bounds rounded to 0.01 pt, for comparisons across a save. */
export function round(b: PageRect): PageRect {
  const r = (n: number) => Math.round(n * 100) / 100;
  return { x: r(b.x), y: r(b.y), width: r(b.width), height: r(b.height) };
}

export const images = (session: EditSession) => session.doc.page(0).images;
export const runs = (session: EditSession) => session.doc.page(0).runs;

/** The page-level object types in stacking order (bottom first): 1 text, 3 image, … */
export function objectOrder(session: EditSession): number[] {
  const m = session.doc.module;
  const page = session.doc.page(0).pagePtr;
  const out: number[] = [];
  for (let i = 0; i < m.FPDFPage_CountObjects(page); i++)
    out.push(m.FPDFPageObj_GetType(m.FPDFPage_GetObject(page, i)));
  return out;
}

export type Line = { text: string; x?: number; centre?: number; size?: number; row?: number };

/** Lines of 12 pt Helvetica, 15 pt apart, at a left edge or around a centre. */
export async function linesPage(lines: Line[]) {
  const m = await getPdfium();
  const doc = m.FPDF_CreateNewDocument();
  const sheet = m.FPDFPage_New(doc, 0, 595, 842);
  const font = m.FPDFText_LoadStandardFont(doc, 'Helvetica');
  lines.forEach(({ text, x, centre, size = 12, row }, i) => {
    const object = m.FPDFPageObj_CreateTextObj(doc, font, size);
    withUtf16(m, text, (ptr) => m.FPDFText_SetText(object, ptr));
    const width = withAlloc(m, 16, (p) => {
      m.FPDFPageObj_GetBounds(object, p, p + 4, p + 8, p + 12);
      return readF32(m, p + 8);
    });
    m.FPDFPageObj_Transform(object, 1, 0, 0, 1, x ?? centre! - width / 2, 700 - (row ?? i) * 15);
    m.FPDFPage_InsertObject(sheet, object);
  });
  m.FPDFPage_GenerateContent(sheet);
  m.FPDF_ClosePage(sheet);
  const bytes = saveDocumentBytes(m, doc);
  m.FPDF_CloseDocument(doc);
  return bytes;
}
