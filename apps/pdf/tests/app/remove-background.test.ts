// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { openForEditing, readPage, serialize } from '@/engine/text/session';
import { InsertImageCommand } from '@/engine/text/commands/InsertImageCommand';
import { readImageObjectPixels } from '@/engine/text/util/imagePixels';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import {
  editorStore,
  enterEditMode,
  exitEditMode,
  ensurePageRead,
} from '@/app/editor/editorSession';
import EditTab from '@/app/components/ribbon/tabs/EditTab.svelte';
import EditOverlay from '@/app/editor/components/EditOverlay.svelte';
import Dialogs from '@/app/components/dialogs/Dialogs.svelte';
import { initI18n } from '@/app/i18n';
import { installCutoutCanvas } from '../../../../packages/cutout/tests/canvas';

const mounted: ReturnType<typeof mount>[] = [];
afterEach(async () => {
  for (const app of mounted.splice(0).reverse()) await unmount(app);
  uiStore.getState().closeDialog();
  exitEditMode();
  documentStore.getState().close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

async function setup() {
  await initI18n();
  const { source, paints } = installCutoutCanvas();
  const original = await openForEditing(await makeFixture('blank'));
  readPage(original.store, 0);
  original.store.dispatch(
    new InsertImageCommand({
      pageIndex: 0,
      rgba: source,
      pixelWidth: 4,
      pixelHeight: 4,
      x: 100,
      y: 100,
      width: 80,
      height: 80,
    }),
  );
  const bytes = await serialize(original.doc);
  original.store.clearDocument();
  original.pdf.dispose();
  await documentStore.getState().openBytes({ name: 'picture.pdf', bytes });
  await enterEditMode();
  await ensurePageRead(0);
  const image = editorStore.document!.page(0).images[0]!;
  editorStore.selection.selectImage(image.id);
  mounted.push(mount(EditTab, { target: document.body }));
  mounted.push(
    mount(EditOverlay, {
      target: document.body,
      props: {
        pageIndex: 0,
        cssScale: 1,
        paintedRevision: 0,
      },
    }),
  );
  mounted.push(mount(Dialogs, { target: document.body }));
  flushSync();
  return { image, source, paints };
}
function pixels() {
  const doc = editorStore.document!;
  const image = doc.page(0).images[0]!;
  return readImageObjectPixels(doc, 0, image.pdfiumObjPtr, { pixelSpace: 'source' })!;
}
function click(selector: string) {
  const button = document.querySelector<HTMLButtonElement>(selector);
  expect(button, selector).not.toBeNull();
  flushSync(() => button!.click());
}
it.each(['toolbar', 'right-click'] as const)(
  'PDF picture %s removes the background through the shared dialog and undo restores the picture',
  async (entry) => {
    const { image, source, paints } = await setup();
    const matrix = { ...image.matrix };
    const history = editorStore.history.size().undo;
    if (entry === 'toolbar') click('[data-testid="edit-image-cutout"]');
    else {
      flushSync(() =>
        document
          .querySelector('[data-testid^="pdf-editor-image-"]')!
          .dispatchEvent(
            new MouseEvent('contextmenu', {
              bubbles: true,
              cancelable: true,
              clientX: 100,
              clientY: 100,
            }),
          ),
      );
      click('[role="menuitem"]');
    }
    await vi.waitFor(() =>
      expect(document.querySelector('[data-cutout-method="colour"]')).not.toBeNull(),
    );
    click('[data-cutout-method="colour"]');
    expect(paints.at(-1)!.data[3]).toBe(0);
    click('[data-cutout-apply]');
    await vi.waitFor(() => expect(editorStore.history.size().undo).toBe(history + 1));
    expect(pixels().rgba[3]).toBe(0);
    expect(pixels().rgba[23]).toBe(255);
    expect(image.matrix).toEqual(matrix);
    editorStore.undo();
    expect(pixels().rgba).toEqual(new Uint8Array(source));
    editorStore.redo();
    expect(pixels().rgba[3]).toBe(0);
  },
);
it('PDF cancels background removal without changing the picture', async () => {
  await setup();
  const before = pixels();
  const history = editorStore.history.size();
  click('[data-testid="edit-image-cutout"]');
  await vi.waitFor(() => expect(document.querySelector('.cutout-secondary')).not.toBeNull());
  click('.cutout-secondary');
  await vi.waitFor(() => expect(uiStore.getState().dialog).toBeNull());
  expect(pixels()).toEqual(before);
  expect(editorStore.history.size()).toEqual(history);
});
