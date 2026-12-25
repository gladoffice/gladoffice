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
import { call, openAgent, saved, send, textPdf, toolNames } from './helpers/agent-ops';

// the picture and SVG libraries (their sites): one picture, its bytes 30, and one asset
vi.mock('@gladoffice/image-editor/picture-search-tool', async (original) => ({
  ...(await original<typeof import('@gladoffice/image-editor/picture-search-tool')>()),
  searchLibraryPictures: async () => ({ pictures: [{ name: 'lake.png' }] }),
  libraryPictureFile: async (name: unknown) =>
    name === 'lake.png'
      ? { bytes: new Uint8Array(8).fill(30), mimeType: 'image/png', title: 'lake' }
      : { error: `no library picture "${String(name)}": use a name from picture_search` },
}));
vi.mock('@gladoffice/svg/asset-tools', async (original) => ({
  ...(await original<typeof import('@gladoffice/svg/asset-tools')>()),
  searchSvgAssetHits: async () => ({ assets: [{ id: 'star' }] }),
  svgAssetById: async (id: unknown) =>
    id === 'star'
      ? { id: 'star', name: 'Star.svg', text: '<svg xmlns="http://www.w3.org/2000/svg"/>' }
      : { error: `no SVG asset "${String(id)}": use an id from svg_asset_search` },
}));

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
  await agent.inspect({});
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
  await agent.inspect({});
  await agent.beginRun({ runId: 'read', attachmentIds: [] });
  expect(await images(1)).toEqual([]);
});

it('the PDF agent offers the library searches and places a library picture or SVG asset', async () => {
  // agent-editors.md, Library pictures and SVG assets in Docs and PDF; no attachment reader
  agent = await openAgent(await textPdf());
  expect(await toolNames(agent)).toEqual(
    expect.arrayContaining(['picture_search', 'svg_asset_search', 'pdf_image_insert']),
  );
  const [pictures, assets, picture, asset, textures] = await send(agent, 'library', [
    call('picture_search', { query: 'lake' }),
    call('svg_asset_search', { query: 'star' }),
    call('pdf_image_insert', {
      name: 'lake.png',
      page: 1,
      rect: { left: 100, bottom: 100, right: 300, top: 300 },
    }),
    call('pdf_image_replace', { asset: 'star', page: 1, imageIndex: 0 }),
    // review r6 P2: the shared filters reach PDF too
    call('picture_search', { query: 'wood', kinds: ['texture'], type: 'photo', limit: 3 }),
  ]);
  expect(pictures).toMatchObject({ ok: true });
  expect(textures).toMatchObject({ ok: true });
  // review r8 P2: 512 characters, an emoji among them, is within the limit
  const [emoji] = await send(agent, 'emoji', [
    call('picture_search', { query: `${'a'.repeat(511)}🌊` }),
  ]);
  expect(emoji).toMatchObject({ ok: true });
  expect(JSON.parse((pictures as { value: { output: string } }).value.output)).toEqual({
    pictures: [{ name: 'lake.png' }],
  });
  expect(JSON.parse((assets as { value: { output: string } }).value.output)).toEqual({
    assets: [{ id: 'star' }],
  });
  expect(picture).toMatchObject({ ok: true, value: { mutated: true } });
  expect(asset).toMatchObject({ ok: true, value: { mutated: true } });
  // the library picture (its first byte 30), then the SVG asset ('<', 60) in its place
  expect((await savedImages()).map((image) => image.red)).toEqual([60]);
});

it('exactly one picture source is accepted', async () => {
  agent = await openAgent(await textPdf());
  const rect = { left: 100, bottom: 100, right: 300, top: 300 };
  const replies = await send(agent, 'none', [
    call('pdf_image_insert', { page: 1, rect }),
    call('pdf_image_insert', { name: 'lake.png', asset: 'star', page: 1, rect }),
    call('pdf_image_insert', { name: 'nope.webp', page: 1, rect }),
    call('pdf_image_insert', { asset: 'nope', page: 1, rect }),
    // review r7 P2: a pasted page is no search
    call('svg_asset_search', { query: 'word '.repeat(200) }),
  ]);
  for (const reply of replies) expect(reply).toMatchObject({ ok: false, code: 'invalid' });
  expect(JSON.stringify(replies[2])).toContain('picture_search');
  expect(JSON.stringify(replies[3])).toContain('svg_asset_search');
  expect(await savedImages()).toEqual([]);
});
