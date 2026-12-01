// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { AgentHostPort } from '@gladoffice/platform';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { openForEditing, readPage } from '@/engine/text/session';
import { call, openAgent, saved, send, textPdf } from './helpers/agent-ops';

// The browser decoder of the image picker; jsdom has no canvas.
vi.mock('@/engine/text/util/imagePicking', () => ({
  decodeImageForEmbed: vi.fn(async () => ({
    decoded: { rgba: new Uint8Array(4 * 2 * 4).fill(90), width: 4, height: 2 },
  })),
}));

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  documentStore.getState().close();
  vi.clearAllMocks();
});

const picture = vi.fn<NonNullable<AgentHostPort['readAttachment']>>(async () => ({
  ok: true,
  value: { name: 'picture.png', bytes: new Uint8Array(8).fill(1) },
}));
const rect = (left: number, bottom: number, right: number, top: number) => ({
  left,
  bottom,
  right,
  top,
});

/** A two-page text PDF (plus `extra` lines) with a 200 x 100 picture on page 1. */
async function withPicture(extra: [number, string][] = []) {
  agent = await openAgent(await textPdf(extra), { readAttachment: picture });
  const [inserted] = await send(
    agent,
    'setup',
    [call('pdf_image_insert', { attachment: 0, page: 1, rect: rect(100, 300, 300, 500) })],
    { attachmentIds: ['0'] },
  );
  expect(inserted).toMatchObject({ ok: true, value: { mutated: true } });
  return agent;
}

interface Listed {
  page: number;
  kind: 'text' | 'image';
  index: number;
  rect: { left: number; bottom: number; right: number; top: number };
  text?: string;
  font?: string;
  fontSize?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  outline?: { color: string; width: number } | null;
}
async function list(pages: number[]): Promise<Listed[]> {
  const [reply] = await send(agent!, 'list', [call('pdf_objects_list', { pages })]);
  if (!reply!.ok) throw new Error(reply!.message);
  return JSON.parse(reply!.value.output).objects;
}
/** The runs of the history entries after the picture was added. */
const runs = () =>
  historyStore
    .getState()
    .past.map((entry) => entry.run)
    .filter((run) => run !== 'setup');
const rounded = (box: Listed['rect']) =>
  Object.fromEntries(Object.entries(box).map(([key, value]) => [key, Math.round(value)]));

/** The saved page's objects in content-stream order: 'text' or 'image'. */
const stackOrder = () =>
  saved((doc) => {
    const page = doc.page(0);
    const types: string[] = [];
    for (let i = 0; i < doc.m.FPDFPage_CountObjects(page); i++) {
      const type = doc.m.FPDFPageObj_GetType(doc.m.FPDFPage_GetObject(page, i));
      if (type === 1) types.push('text');
      if (type === 3) types.push('image');
    }
    return types;
  });

it('PDF agent lists page objects with their indices, boxes and text style', async () => {
  await withPicture();
  const objects = await list([1, 2]);
  expect(objects.map(({ page, kind, index }) => [page, kind, index])).toEqual([
    [1, 'text', 0],
    [1, 'image', 0],
    [2, 'text', 0],
  ]);
  expect(objects[0]).toMatchObject({
    text: 'Page one',
    font: 'Helvetica',
    fontSize: 10,
    color: '#000000',
    bold: false,
    italic: false,
    outline: null,
  });
  expect(rounded(objects[1]!.rect)).toEqual({ left: 100, bottom: 350, right: 300, top: 450 });
  // the listed box is the engine's own
  const view = await openForEditing(documentStore.getState().file!.bytes);
  try {
    const run = readPage(view.store, 0).runs[0]!;
    expect(objects[0]!.rect.left).toBeCloseTo(run.bounds.x, 1);
    expect(objects[0]!.rect.top).toBeCloseTo(run.bounds.y + run.bounds.height, 1);
  } finally {
    view.store.clearDocument();
    view.pdf.dispose();
  }
  const [outside] = await send(agent!, 'bad', [call('pdf_objects_list', { pages: [3] })]);
  expect(outside).toMatchObject({ ok: false, code: 'invalid' });
});

it('PDF agent deletes text and images through the edit-mode Delete commands and undoes the run', async () => {
  await withPicture();
  const [deleted] = await send(agent!, 'delete', [
    call('pdf_objects_delete', {
      objects: [
        { page: 1, kind: 'text', index: 0 },
        { page: 1, kind: 'image', index: 0 },
      ],
    }),
  ]);
  expect(deleted).toMatchObject({ ok: true, value: { mutated: true } });
  expect(runs()).toEqual(['delete']);
  expect(await list([1])).toEqual([]);
  expect(await stackOrder()).toEqual([]);
  expect((await list([2])).map((item) => item.text)).toEqual(['Page two']);
  expect(await agent!.undoRun({ runId: 'delete' })).toEqual({ ok: true, value: 'undone' });
  expect((await list([1])).map((item) => item.kind)).toEqual(['text', 'image']);
});

it('PDF agent moves, resizes, rotates and flips an image and moves text', async () => {
  await withPicture();
  const image = { page: 1, kind: 'image', index: 0 };
  const replies = await send(agent!, 'move', [
    call('pdf_object_transform', { object: image, dx: 10, dy: -20 }),
    call('pdf_object_transform', { object: { page: 1, kind: 'text', index: 0 }, dx: 5 }),
  ]);
  expect(replies.map((reply) => reply.ok)).toEqual([true, true]);
  const [text, moved] = await list([1]);
  expect(rounded(moved!.rect)).toEqual({ left: 110, bottom: 330, right: 310, top: 430 });
  const before = (await list([2]))[0]!.rect.left;
  expect(text!.rect.left).toBeGreaterThan(before + 4);
  const [resized] = await send(agent!, 'resize', [
    call('pdf_object_transform', { object: image, rect: rect(50, 50, 150, 100) }),
  ]);
  expect(resized).toMatchObject({ ok: true, value: { mutated: true } });
  const [, picture] = await list([1]);
  expect(rounded(picture!.rect)).toEqual({ left: 50, bottom: 50, right: 150, top: 100 });
  const matrix = async () => {
    const [reply] = await send(agent!, 'read', [call('pdf_images_list', { pages: [1] })]);
    return reply!.ok ? JSON.parse(reply!.value.output).images[0].matrix : null;
  };
  await send(agent!, 'flip', [call('pdf_object_transform', { object: image, flip: 'horizontal' })]);
  expect((await matrix()).a).toBeLessThan(0);
  await send(agent!, 'rotate', [call('pdf_object_transform', { object: image, rotate: 'cw' })]);
  const turned = await matrix();
  expect(Math.abs(turned.a)).toBeLessThan(0.01);
  expect(Math.abs(turned.b)).toBeGreaterThan(1);
  expect(runs()).toEqual(['move', 'move', 'resize', 'flip', 'rotate']);
  expect(await agent!.undoRun({ runId: 'rotate' })).toEqual({ ok: true, value: 'undone' });
  expect((await matrix()).a).toBeLessThan(0);
});

it('PDF agent refuses resizing, rotating or flipping text and missing objects without a change', async () => {
  await withPicture();
  const before = documentStore.getState().file!.bytes;
  const text = { page: 1, kind: 'text', index: 0 };
  const replies = await send(agent!, 'run', [
    call('pdf_object_transform', { object: text, rect: rect(0, 0, 10, 10) }),
    call('pdf_object_transform', { object: text, rotate: 'cw' }),
    call('pdf_object_transform', { object: text, flip: 'vertical' }),
    call('pdf_object_transform', { object: text }),
    call('pdf_object_transform', { object: { page: 1, kind: 'image', index: 4 }, dx: 1 }),
    call('pdf_objects_delete', { objects: [{ page: 2, kind: 'image', index: 0 }] }),
    call('pdf_objects_delete', { objects: [{ page: 1, kind: 'shape', index: 0 }] }),
    call('pdf_text_style', { objects: [{ page: 1, kind: 'image', index: 0 }], fontSize: 12 }),
  ]);
  expect(replies.map((reply) => !reply.ok && reply.code)).toEqual(Array(8).fill('invalid'));
  expect(documentStore.getState().file!.bytes).toBe(before);
  expect(runs()).toEqual([]);
});

it('PDF agent layers, aligns and distributes objects through the Arrange handlers', async () => {
  await withPicture([[0, 'Second line']]);
  expect(await stackOrder()).toEqual(['text', 'text', 'image']);
  const image = { page: 1, kind: 'image', index: 0 };
  const first = { page: 1, kind: 'text', index: 0 };
  const second = { page: 1, kind: 'text', index: 1 };
  const [back] = await send(agent!, 'back', [
    call('pdf_objects_arrange', { objects: [image], zOrder: 'back' }),
  ]);
  expect(back).toMatchObject({ ok: true, value: { mutated: true } });
  expect(await stackOrder()).toEqual(['image', 'text', 'text']);
  const [aligned] = await send(agent!, 'align', [
    call('pdf_objects_arrange', { objects: [first, image], align: 'left' }),
  ]);
  expect(aligned).toMatchObject({ ok: true, value: { mutated: true } });
  const objects = await list([1]);
  const textLeft = objects.find((item) => item.kind === 'text' && item.index === 0)!.rect.left;
  expect(objects.find((item) => item.kind === 'image')!.rect.left).toBeCloseTo(textLeft, 1);
  const refused = await send(agent!, 'refused', [
    call('pdf_objects_arrange', { objects: [first, image], distribute: 'vertical' }),
    call('pdf_objects_arrange', { objects: [first], align: 'top' }),
    call('pdf_objects_arrange', { objects: [first, image], align: 'left', zOrder: 'front' }),
  ]);
  expect(refused.map((reply) => !reply.ok && reply.code)).toEqual(Array(3).fill('invalid'));
  const [spread] = await send(agent!, 'spread', [
    call('pdf_objects_arrange', { objects: [first, second, image], distribute: 'vertical' }),
  ]);
  expect(spread).toMatchObject({ ok: true, value: { mutated: true } });
  expect(runs()).toEqual(['back', 'align', 'spread']);
});

it('PDF agent restyles existing text: family, size, colour, bold, italic and outline', async () => {
  await withPicture();
  const [styled] = await send(agent!, 'style', [
    call('pdf_text_style', {
      objects: [{ page: 1, kind: 'text', index: 0 }],
      fontSize: 18,
      color: '#336699',
      bold: true,
      italic: true,
      outlineColor: '#ff0000',
      outlineWidth: 1,
    }),
    call('pdf_text_style', {
      objects: [{ page: 2, kind: 'text', index: 0 }],
      fontFamily: 'Times-Roman',
    }),
  ]);
  expect(styled).toMatchObject({ ok: true, value: { mutated: true } });
  const [first] = await list([1]);
  expect(first).toMatchObject({
    text: 'Page one',
    font: 'Helvetica-BoldOblique',
    fontSize: 18,
    color: '#336699',
    bold: true,
    italic: true,
    outline: { color: '#ff0000', width: 1 },
  });
  expect((await list([2]))[0]).toMatchObject({ text: 'Page two', font: 'Times-Roman' });
  expect(runs()).toEqual(['style', 'style']);
  const [plain] = await send(agent!, 'plain', [
    call('pdf_text_style', {
      objects: [{ page: 1, kind: 'text', index: 0 }],
      bold: false,
      outlineWidth: 0,
    }),
  ]);
  expect(plain).toMatchObject({ ok: true, value: { mutated: true } });
  expect((await list([1]))[0]).toMatchObject({
    font: 'Helvetica-Oblique',
    bold: false,
    outline: null,
  });
  expect(await agent!.undoRun({ runId: 'plain' })).toEqual({ ok: true, value: 'undone' });
  expect((await list([1]))[0]).toMatchObject({ font: 'Helvetica-BoldOblique' });
});
