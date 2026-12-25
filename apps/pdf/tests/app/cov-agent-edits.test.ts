// SPDX-License-Identifier: Apache-2.0
// The results of the PDF agent's redaction, compression, background and picture tools
// (docs/spec/pdf-agent.md).
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { AgentHostPort } from '@gladoffice/platform';
import { makeFixture } from '../engine/helpers/fixtures';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { createImageObject, generateContent, insertObject } from '@/engine/pdfium/objects';
import { renderPage } from '@/engine/pdfium/render';
import { extractPageText } from '@/engine/pdfium/text';
import { call, openAgent, saved, send, textPdf } from './helpers/agent-ops';

// The browser decoder of the image picker; jsdom has no canvas.
vi.mock('@/engine/text/util/imagePicking', () => ({
  decodeImageForEmbed: vi.fn(async (file: File) => {
    const shade = new Uint8Array(await file.arrayBuffer())[0]!;
    const rgba = new Uint8Array(4 * 2 * 4).fill(shade);
    for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
    return { decoded: { rgba, width: 4, height: 2 } };
  }),
}));

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  documentStore.getState().close();
  vi.clearAllMocks();
});

/** Attachment `n` is an opaque grey picture whose colour channels all have the value `shades[n]`. */
const pictures = (...shades: number[]) =>
  vi.fn<NonNullable<AgentHostPort['readAttachment']>>(async (request) => {
    const shade = shades[Number(request.attachmentId)];
    return shade === undefined
      ? { ok: false, code: 'unsupported', message: 'not accepted' }
      : { ok: true, value: { name: 'picture.png', bytes: new Uint8Array(8).fill(shade) } };
  });

/** The RGBA of the saved page at a top-left pixel position, rendered at 1 pixel per point. */
const pixel = (page: number, x: number, y: number) =>
  saved((doc) => {
    const bitmap = renderPage(doc, page, { scale: 1 });
    const at = (Math.round(y) * bitmap.width + Math.round(x)) * 4;
    return Array.from(bitmap.data.slice(at, at + 4));
  });

it('PDF agent pdf_redact_text removes the text and undoing the run brings it back', async () => {
  agent = await openAgent(await makeFixture('text'));
  const [reply] = await send(agent, 'redact', [
    call('pdf_redact_text', { page: 1, find: 'One True' }),
  ]);
  expect(reply).toMatchObject({ ok: true, value: { mutated: true } });
  const redacted = await saved((doc) => extractPageText(doc, 0));
  expect(redacted).not.toContain('One True');
  expect(redacted).toContain('Hello');
  expect(historyStore.getState().past.map((entry) => entry.run)).toEqual(['redact']);
  expect(await agent.undoRun({ runId: 'redact' })).toEqual({ ok: true, value: 'undone' });
  expect(await saved((doc) => extractPageText(doc, 0))).toBe('Hello One True Doc');
  expect(historyStore.getState().past).toHaveLength(0);
});

it('PDF agent pdf_compress makes a PDF with an oversized picture smaller and undo restores it', async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  const size = 1200;
  const rgba = new Uint8Array(size * size * 4);
  // grain, as a photo has: an even pattern is stored in less than its JPEG takes
  for (let i = 0; i < size * size; i++)
    rgba.set([200, Math.imul(i, 0x9e3779b1) >>> 24, 50, 255], i * 4);
  // 1200 px drawn at 144 pt: 600 dpi, far above the medium preset's 150
  insertObject(
    doc,
    0,
    createImageObject(doc, 0, { rgba, width: size, height: size }, 100, 300, 144, 144),
  );
  generateContent(doc, 0);
  const original = doc.save();
  doc.dispose();
  agent = await openAgent(original);
  const before = documentStore.getState().file!.bytes;
  const [reply] = await send(agent, 'compress', [call('pdf_compress', { quality: 'medium' })]);
  expect(reply).toMatchObject({ ok: true, value: { mutated: true } });
  const after = documentStore.getState().file!.bytes;
  expect(after.length).toBeLessThan(before.length / 4);
  expect(reply!.ok && reply!.value.output).toBe(
    `Compressed the PDF from ${before.length} to ${after.length} bytes.`,
  );
  // the picture is still there, in its colours: red 200, blue 50
  const [r, , b, a] = await pixel(0, 172, 842 - 372);
  expect(r).toBeGreaterThan(150);
  expect(b).toBeLessThan(100);
  expect(a).toBe(255);
  expect(await agent.undoRun({ runId: 'compress' })).toEqual({ ok: true, value: 'undone' });
  expect(documentStore.getState().file!.bytes.length).toBe(before.length);
});

it('PDF agent pdf_background_add paints the colour beneath the content and undo clears it', async () => {
  agent = await openAgent(await textPdf());
  expect(await pixel(0, 300, 400)).toEqual([255, 255, 255, 255]);
  const [reply] = await send(agent, 'colour', [
    call('pdf_background_add', { pages: [1], color: '#2080c0' }),
  ]);
  expect(reply).toMatchObject({ ok: true, value: { mutated: true } });
  expect(await pixel(0, 300, 400)).toEqual([32, 128, 192, 255]);
  // only the listed page; the text stays above the fill
  expect(await pixel(1, 300, 300)).toEqual([255, 255, 255, 255]);
  expect(await saved((doc) => extractPageText(doc, 0))).toContain('Page one');
  expect(await agent.undoRun({ runId: 'colour' })).toEqual({ ok: true, value: 'undone' });
  expect(await pixel(0, 300, 400)).toEqual([255, 255, 255, 255]);
});

it('PDF agent pdf_background_add with an attached picture fills the page with its pixels', async () => {
  agent = await openAgent(await textPdf(), { readAttachment: pictures(90) });
  const [reply] = await send(
    agent,
    'picture',
    [call('pdf_background_add', { pages: [2], attachment: 0, fit: 'fill' })],
    { attachmentIds: ['0'] },
  );
  expect(reply).toMatchObject({ ok: true, value: { mutated: true } });
  const [r, g, b] = await pixel(1, 400, 300);
  for (const channel of [r, g, b]) expect(Math.abs(channel! - 90)).toBeLessThanOrEqual(2);
  expect(await pixel(0, 300, 400)).toEqual([255, 255, 255, 255]);
  expect(await agent.undoRun({ runId: 'picture' })).toEqual({ ok: true, value: 'undone' });
  expect(await pixel(1, 400, 300)).toEqual([255, 255, 255, 255]);
});

it('PDF agent pdf_image_replace swaps the pixels and keeps the placement', async () => {
  agent = await openAgent(await textPdf(), { readAttachment: pictures(10, 200) });
  const ids = { attachmentIds: ['0', '1'] };
  await send(
    agent,
    'insert',
    [
      call('pdf_image_insert', {
        attachment: 0,
        page: 1,
        rect: { left: 100, bottom: 100, right: 300, top: 300 },
      }),
    ],
    ids,
  );
  let reads = 0;
  const list = async () => {
    const [reply] = await send(agent!, `read-${++reads}`, [
      call('pdf_images_list', { pages: [1] }),
    ]);
    return reply!.ok ? JSON.parse(reply!.value.output).images : null;
  };
  const [placed] = await list();
  // the 2:1 picture sits at 100..300 x 150..250; its centre is pixel (200, 842 - 200)
  const centre = () => pixel(0, 200, 642);
  const [darkR] = await centre();
  expect(darkR).toBeLessThanOrEqual(12);
  const [replaced] = await send(
    agent,
    'replace',
    [call('pdf_image_replace', { attachment: 1, page: 1, imageIndex: 0 })],
    ids,
  );
  expect(replaced).toMatchObject({ ok: true, value: { mutated: true } });
  const [lightR, lightG, lightB] = await centre();
  for (const channel of [lightR, lightG, lightB])
    expect(Math.abs(channel! - 200)).toBeLessThanOrEqual(2);
  const [moved] = await list();
  expect(moved.matrix).toEqual(placed.matrix);
  expect(await agent.undoRun({ runId: 'replace' })).toEqual({ ok: true, value: 'undone' });
  expect((await centre())[0]).toBeLessThanOrEqual(12);
});
