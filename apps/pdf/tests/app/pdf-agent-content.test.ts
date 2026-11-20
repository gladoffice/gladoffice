// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { AgentHostPort } from '@gladoffice/platform';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { extractPageText } from '@/engine/pdfium/text';
import { openForEditing, readPage } from '@/engine/text/session';
import { readImageObjectPixels } from '@/engine/text/util/imagePixels';
import { call, openAgent, saved, send, textPdf } from './helpers/agent-ops';

// The browser decoder of the image picker; jsdom has no canvas.
vi.mock('@/engine/text/util/imagePicking', () => ({
  decodeImageForEmbed: vi.fn(async (file: File) => {
    const shade = new Uint8Array(await file.arrayBuffer())[0]!;
    return { decoded: { rgba: new Uint8Array(4 * 2 * 4).fill(shade), width: 4, height: 2 } };
  }),
}));

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  documentStore.getState().close();
  vi.clearAllMocks();
});
/** Attachment `n` is a picture whose pixels all have the value `shades[n]`. */
const pictures = (...shades: number[]) =>
  vi.fn<NonNullable<AgentHostPort['readAttachment']>>(async (request) => {
    const shade = shades[Number(request.attachmentId)];
    return shade === undefined || !request.accept.includes('png')
      ? { ok: false, code: 'unsupported', message: 'not accepted' }
      : { ok: true, value: { name: 'picture.png', bytes: new Uint8Array(8).fill(shade) } };
  });
/** The pictures on page 1 of the saved bytes: rounded box and first pixel's red value. */
async function savedImages() {
  const view = await openForEditing(documentStore.getState().file!.bytes);
  try {
    readPage(view.store, 0);
    return view.doc.page(0).images.map((image) => ({
      box: Object.fromEntries(
        Object.entries(image.bounds).map(([k, v]) => [k, Math.round(v as number)]),
      ),
      red: readImageObjectPixels(view.doc, 0, image.pdfiumObjPtr, { pixelSpace: 'source' })!
        .rgba[0],
    }));
  } finally {
    view.store.clearDocument();
    view.pdf.dispose();
  }
}
const images = async (page: number) => {
  const reply = await agent!.execute({
    runId: 'read',
    call: call('pdf_images_list', { pages: [page] }),
  });
  return reply.ok ? JSON.parse(reply.value.output).images : null;
};

it('PDF agent adds page text with the edit-mode command and undoes it', async () => {
  agent = await openAgent(await textPdf());
  const [inserted, empty] = await send(agent, 'run', [
    call('pdf_text_insert', {
      page: 2,
      x: 72,
      y: 400,
      text: 'Added line',
      fontSize: 18,
      color: '#336699',
    }),
    call('pdf_text_insert', { page: 2, x: 72, y: 400, text: '' }),
  ]);
  expect(inserted).toMatchObject({ ok: true, value: { mutated: true } });
  expect(empty).toMatchObject({ ok: false, code: 'invalid' });
  expect(historyStore.getState().past.map((entry) => entry.run)).toEqual(['run']);
  expect(await saved((doc) => extractPageText(doc, 1))).toContain('Added line');
  expect(await saved((doc) => extractPageText(doc, 0))).not.toContain('Added line');
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect(await saved((doc) => extractPageText(doc, 1))).not.toContain('Added line');
});

it('PDF agent inserts and replaces pictures from attachments', async () => {
  agent = await openAgent(await textPdf(), { readAttachment: pictures(10, 200) });
  const [inserted] = await send(
    agent,
    'insert',
    [
      call('pdf_image_insert', {
        attachment: 0,
        page: 1,
        rect: { left: 100, bottom: 100, right: 300, top: 300 },
      }),
    ],
    { attachmentIds: ['0', '1'] },
  );
  expect(inserted).toMatchObject({ ok: true, value: { mutated: true } });
  await agent.beginRun({ runId: 'read', attachmentIds: [] });
  const [added] = await images(1);
  await agent.endRun({ runId: 'read' });
  // A 2:1 picture in a 200 x 200 box: 200 wide, 100 high, centred.
  expect(added.matrix).toMatchObject({ a: 200, d: 100, e: 100, f: 150 });
  // the saved PDF carries the picture with its pixels in the same box
  expect(await savedImages()).toEqual([
    { box: { x: 100, y: 150, width: 200, height: 100 }, red: 10 },
  ]);
  const [replaced, missing] = await send(
    agent,
    'replace',
    [
      call('pdf_image_replace', { attachment: 1, page: 1, imageIndex: 0 }),
      call('pdf_image_replace', { attachment: 1, page: 2, imageIndex: 0 }),
    ],
    { attachmentIds: ['0', '1'] },
  );
  expect(replaced).toMatchObject({ ok: true, value: { mutated: true } });
  expect(missing).toMatchObject({ ok: false, code: 'invalid' });
  expect((await savedImages()).map((image) => image.red)).toEqual([200]);
  expect(historyStore.getState().past.map((entry) => entry.run)).toEqual(['insert', 'replace']);
  expect(await agent.undoRun({ runId: 'replace' })).toEqual({ ok: true, value: 'undone' });
  expect((await savedImages()).map((image) => image.red)).toEqual([10]);
  expect(await agent.undoRun({ runId: 'insert' })).toEqual({ ok: true, value: 'undone' });
  expect(await savedImages()).toEqual([]);
  await agent.beginRun({ runId: 'read', attachmentIds: [] });
  expect(await images(1)).toEqual([]);
});
