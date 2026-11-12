// SPDX-License-Identifier: Apache-2.0
// Linked tab (docs/spec/picture-editor.md, Linked tab): a picture of the PDF edited in its
// own tab comes back as one undoable change.
import { afterEach, expect, it } from 'vitest';
import './helpers/pdfium';
import { makeFixture } from './helpers/fixtures';
import { openForEditing, readPage, type EditSession } from '@/engine/text/session';
import { InsertImageCommand } from '@/engine/text/commands/InsertImageCommand';
import { DeleteImageCommand } from '@/engine/text/commands/DeleteImageCommand';
import { renderPage } from '@/engine/pdfium/render';
import { captureImageToolsSession } from '@/app/editor/image-tools-session';
import { openLinkedPicture } from '@/app/editor/linked-picture';
import type { EditorLink, OfficeFile } from '@gladoffice/platform';

const sessions: EditSession[] = [];
afterEach(() => {
  for (const session of sessions.splice(0)) {
    session.store.clearDocument();
    session.pdf.dispose();
  }
});

const solid = (rgba: number[]) => ({
  width: 4,
  height: 4,
  rgba: new Uint8Array(Array.from({ length: 16 }, () => rgba).flat()),
});

function pixel(session: EditSession, x: number, y: number) {
  session.doc.page(0).flushGenerate(session.doc.module);
  const bitmap = renderPage(session.pdf, 0, { scale: 1 });
  const index = (Math.floor(842 - y) * bitmap.width + Math.floor(x)) * 4;
  return [...bitmap.data.slice(index, index + 3)];
}

it('PDF replaces the linked picture as one undoable change', async () => {
  const session = await openForEditing(await makeFixture('blank'));
  sessions.push(session);
  readPage(session.store, 0);
  const insert = new InsertImageCommand({
    pageIndex: 0,
    rgba: new Uint8ClampedArray(solid([255, 0, 0, 255]).rgba),
    pixelWidth: 4,
    pixelHeight: 4,
    x: 100,
    y: 100,
    width: 80,
    height: 80,
  });
  session.store.dispatch(insert);
  session.store.selection.selectImage(insert.insertedImageId!);
  const target = captureImageToolsSession(session.store, { canEdit: () => true })!.target;
  const links: { file: OfficeFile; link: EditorLink }[] = [];
  openLinkedPicture({
    openLinked: (file, link) => void links.push({ file, link }),
    store: session.store,
    target,
    blob: new Blob([new Uint8Array([1])], { type: 'image/png' }),
    bytes: new Uint8Array([1]),
    name: 'Picture',
    canEdit: () => true,
    decode: async () => solid([0, 0, 255, 255]),
  });
  const [{ file, link }] = links as [(typeof links)[0]];
  expect(file).toMatchObject({ name: 'Picture.png', mimeType: 'image/png' });
  expect(link.label).toBe('Picture.png');
  expect(pixel(session, 140, 140)).toEqual([255, 0, 0]);

  // the selection moved on meanwhile: Save still replaces that picture, by its id
  session.store.selection.clear();
  const steps = session.store.history.size().undo;
  expect(await link.save(file)).toBe('saved');
  expect(session.store.history.size().undo).toBe(steps + 1);
  expect(pixel(session, 140, 140)).toEqual([0, 0, 255]);
  session.store.undo();
  expect(pixel(session, 140, 140)).toEqual([255, 0, 0]);

  // the picture is gone; undoing the deletion makes Save work again
  session.store.dispatch(new DeleteImageCommand(target));
  expect(await link.save(file)).toBe('gone');
  session.store.undo();
  expect(await link.save(file)).toBe('saved');
  expect(pixel(session, 140, 140)).toEqual([0, 0, 255]);
});
