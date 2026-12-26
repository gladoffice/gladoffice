// SPDX-License-Identifier: Apache-2.0
// The PDF Edit tab's object and picture buttons on a real document: each click is checked
// on the editor model, on the saved file (re-opened and read back) and through undo.
// Delete, Lock/Unlock, Bring forward / Send backward, Rotate / flip, Align and Distribute,
// Insert and Replace picture, and the Properties panel's picture X/Y/W/H fields.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { makeFixture } from '../engine/helpers/fixtures';
import {
  bytesWith,
  close,
  open,
  pixel,
  round,
  textPage,
  type Picture,
} from '../engine/text/cov-obj-helpers';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { command } from './helpers/commands';
import EditTab from '@/app/components/ribbon/tabs/EditTab.svelte';
import { editActions } from '@/app/editor/edit-actions';
import { linkHost } from '@/app/editor/link-host';
import { deliverLibraryItem } from '@gladoffice/platform/library-insert';
import { exitEditMode } from '@/app/editor/editorSession';
import * as security from '@/engine/pdfium/security';
import PropertiesPanel from '@/app/components/panels/PropertiesPanel.svelte';
import { initI18n } from '@/app/i18n.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import {
  attachToCurrentDocument,
  currentDocumentBytes,
  editorStore,
} from '@/app/editor/editorSession';
import { readPage, type EditSession } from '@/engine/text/session';
import type { PageRect } from '@/engine/text/types';

const picking = vi.hoisted(() => ({ pickImageFile: vi.fn(), decodeImageForEmbed: vi.fn() }));
vi.mock('@/engine/text/util/imagePicking', async (original) => ({
  ...(await original<typeof import('@/engine/text/util/imagePicking')>()),
  ...picking,
}));

const RED = [255, 0, 0] as [number, number, number];
const GREEN = [0, 255, 0] as [number, number, number];
const BLUE = [0, 0, 255] as [number, number, number];
const YELLOW = [255, 255, 0] as [number, number, number];

const saved: EditSession[] = [];
beforeAll(() => initI18n());
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(async () => {
  await cleanupSvelte();
  for (const s of saved.splice(0)) close(s);
  documentStore.getState().close();
  viewStore.getState().setCurrentPage(0);
  vi.restoreAllMocks();
  picking.pickImageFile.mockReset();
  picking.decodeImageForEmbed.mockReset();
});

async function openDoc(bytes: Uint8Array) {
  await documentStore.getState().openBytes({ name: 'objects.pdf', bytes });
  await attachToCurrentDocument();
  readPage(editorStore, 0);
  viewStore.getState().setTool('edit');
  renderSvelte(EditTab, {});
}
const page = () => editorStore.document!.page(0);
const images = () => page().images;
const runs = () => page().runs;
const steps = () => editorStore.history.size().undo;
/** a library picture prepared and placed through the shell's one write gate */
const libraryInsert = (file: File, writable = () => true) =>
  deliverLibraryItem(
    { insertLibraryItem: () => editActions().insertLibraryImage(file) },
    {
      library: 'pictures',
      file: {
        id: 'p',
        name: file.name,
        bytes: new Uint8Array(),
        mimeType: file.type,
        lastModified: 1,
      },
    },
    writable,
  );
const select = (runIds: string[], imageIds: string[]) => {
  editorStore.selection.set({ runIds, imageIds, caret: null });
  flushSync();
};
/** The current document saved and opened again in its own session. */
async function savedCopy(): Promise<EditSession> {
  const bytes = await currentDocumentBytes();
  const s = await open(bytes!);
  saved.push(s);
  return s;
}
/** Controls by their data-command: the Edit tab's coverage ids are `ribbon.` + the label key
 * (Lock and Unlock are one button), its menu entries `ribbon-menu.` + the label key. */
const button = (key: string) =>
  command(key === 'edit.object.unlock' ? 'ribbon.edit.object.lock' : `ribbon.${key}`);
function click(key: string) {
  fireEvent.click(button(key));
  flushSync();
}
async function menu(menuKey: string, itemKey: string) {
  click(menuKey);
  fireEvent.click(command(`ribbon-menu.${itemKey}`));
  flushSync();
}

/** 2x2 picture: top-left red, top-right blue, bottom-left green, bottom-right yellow. */
const QUAD: Picture = {
  rgb: RED,
  px: [2, 2],
  pixels: [RED, BLUE, GREEN, YELLOW],
  box: { x: 100, y: 100, width: 100, height: 100 },
};
const quarters = (s: EditSession) => [
  pixel(s, 125, 175),
  pixel(s, 175, 175),
  pixel(s, 125, 125),
  pixel(s, 175, 125),
];

describe('PDF Edit tab › Delete', () => {
  it('deletes the selected run and picture in one undo step, from the page and the saved file', async () => {
    await openDoc(
      await bytesWith(
        [{ rgb: RED, box: { x: 100, y: 100, width: 50, height: 50 } }],
        await textPage([
          { text: 'Alpha', x: 72, y: 700 },
          { text: 'Omega', x: 300, y: 400 },
        ]),
      ),
    );
    const alpha = runs().find((r) => r.text === 'Alpha')!;
    select([alpha.id], [images()[0]!.id]);
    const before = steps();
    click('edit.object.delete');
    expect(runs().map((r) => r.text)).toEqual(['Omega']);
    expect(images()).toHaveLength(0);
    expect(steps()).toBe(before + 1);
    expect(editorStore.selection.value).toMatchObject({ runIds: [], imageIds: [] });
    const after = await savedCopy();
    expect(after.doc.page(0).runs.map((r) => r.text)).toEqual(['Omega']);
    expect(after.doc.page(0).images).toHaveLength(0);

    editorStore.undo();
    expect(
      runs()
        .map((r) => r.text)
        .sort(),
    ).toEqual(['Alpha', 'Omega']);
    expect(images()).toHaveLength(1);
    const restored = await savedCopy();
    expect(
      restored.doc
        .page(0)
        .runs.map((r) => r.text)
        .sort(),
    ).toEqual(['Alpha', 'Omega']);
    expect(pixel(restored, 120, 120)).toEqual(RED);
  });
});

describe('PDF Edit tab › Lock', () => {
  it('locks the selection in one undo step, then Delete leaves it alone, and Unlock frees it', async () => {
    await openDoc(
      await bytesWith(
        [{ rgb: RED, box: { x: 100, y: 100, width: 50, height: 50 } }],
        await textPage([{ text: 'Alpha', x: 72, y: 700 }]),
      ),
    );
    const run = runs()[0]!;
    const img = images()[0]!;
    select([run.id], [img.id]);
    const before = steps();
    click('edit.object.lock');
    expect(run.locked).toBe(true);
    expect(img.locked).toBe(true);
    expect(steps()).toBe(before + 1);
    // the button now offers Unlock
    expect(button('edit.object.unlock')).toBeEnabled();
    // a locked object is neither deleted nor rotated
    click('edit.object.delete');
    expect(runs()).toHaveLength(1);
    expect(images()).toHaveLength(1);
    select([], [img.id]);
    const matrix = { ...img.matrix };
    await menu('edit.image.transform', 'edit.image.rotateCw');
    expect(img.matrix).toEqual(matrix);
    // the lock is not written into the file
    expect((await savedCopy()).doc.page(0).images[0]!.locked).toBe(false);

    select([run.id], [img.id]);
    click('edit.object.unlock');
    expect(run.locked).toBe(false);
    expect(img.locked).toBe(false);
    editorStore.undo();
    expect(run.locked).toBe(true);
    expect(img.locked).toBe(true);
    editorStore.undo();
    expect(run.locked).toBe(false);
    expect(img.locked).toBe(false);
  });
});

describe('PDF Edit tab › Arrange order', () => {
  const ROW: Picture[] = [
    { rgb: RED, box: { x: 100, y: 100, width: 100, height: 100 } },
    { rgb: GREEN, box: { x: 150, y: 100, width: 100, height: 100 } },
    { rgb: BLUE, box: { x: 200, y: 100, width: 100, height: 100 } },
  ];
  const overlaps = (s: EditSession) => [pixel(s, 175, 150), pixel(s, 225, 150)];

  it.each([
    ['edit.arrange.forward', 0, [RED, BLUE]],
    ['edit.arrange.backward', 2, [GREEN, GREEN]],
    ['edit.arrange.front', 0, [RED, BLUE]],
    ['edit.arrange.back', 2, [GREEN, GREEN]],
  ] as const)(
    '%s restacks the selected picture in the saved file, undo restores it',
    async (key, index, expected) => {
      await openDoc(await bytesWith(ROW, await makeFixture('blank')));
      select([], [images()[index]!.id]);
      const before = steps();
      click(key);
      expect(steps()).toBe(before + 1);
      expect(overlaps(await savedCopy())).toEqual(expected);
      editorStore.undo();
      expect(overlaps(await savedCopy())).toEqual([GREEN, BLUE]);
    },
  );

  it('brings two selected pictures forward as one undo step', async () => {
    await openDoc(await bytesWith(ROW, await makeFixture('blank')));
    select([], [images()[0]!.id, images()[1]!.id]);
    const before = steps();
    click('edit.arrange.front');
    expect(steps()).toBe(before + 1);
    // red and green are now both over blue; red stays under green
    expect(overlaps(await savedCopy())).toEqual([GREEN, GREEN]);
    editorStore.undo();
    expect(overlaps(await savedCopy())).toEqual([GREEN, BLUE]);
  });
});

describe('PDF Edit tab › Rotate / flip', () => {
  it.each([
    ['edit.image.rotateCw', [GREEN, RED, YELLOW, BLUE]],
    ['edit.image.rotateCcw', [BLUE, YELLOW, RED, GREEN]],
    ['edit.image.flipH', [BLUE, RED, YELLOW, GREEN]],
    ['edit.image.flipV', [GREEN, YELLOW, RED, BLUE]],
  ] as const)(
    '%s turns the selected picture in the saved file, undo restores it',
    async (key, expected) => {
      await openDoc(await bytesWith([QUAD], await makeFixture('blank')));
      select([], [images()[0]!.id]);
      const before = steps();
      await menu('edit.image.transform', key);
      expect(steps()).toBe(before + 1);
      expect(quarters(await savedCopy())).toEqual(expected);
      editorStore.undo();
      expect(quarters(await savedCopy())).toEqual([RED, BLUE, GREEN, YELLOW]);
    },
  );
});

describe('PDF Edit tab › Align and distribute', () => {
  /** A text run and two pictures, none sharing an edge or a centre. */
  async function openThree() {
    await openDoc(
      await bytesWith(
        [
          { rgb: RED, box: { x: 200, y: 500, width: 100, height: 50 } },
          { rgb: BLUE, box: { x: 450, y: 100, width: 60, height: 120 } },
        ],
        await textPage([{ text: 'Alpha', x: 72, y: 700 }]),
      ),
    );
    const ids = { run: runs()[0]!.id, a: images()[0]!.id, b: images()[1]!.id };
    select([ids.run], [ids.a, ids.b]);
    return ids;
  }
  const boxes = (p: { runs: { bounds: PageRect }[]; images: { bounds: PageRect }[] }) => [
    p.runs[0]!.bounds,
    p.images[0]!.bounds,
    p.images[1]!.bounds,
  ];
  type Edge = (b: PageRect) => number;
  const left: Edge = (b) => b.x;
  const right: Edge = (b) => b.x + b.width;
  const centreX: Edge = (b) => b.x + b.width / 2;
  const bottom: Edge = (b) => b.y;
  const top: Edge = (b) => b.y + b.height;
  const middleY: Edge = (b) => b.y + b.height / 2;

  it.each([
    ['edit.arrange.alignLeft', left, (v: number[]) => Math.min(...v)],
    ['edit.arrange.alignRight', right, (v: number[]) => Math.max(...v)],
    ['edit.arrange.alignCenter', centreX, null],
    ['edit.arrange.alignBottom', bottom, (v: number[]) => Math.min(...v)],
    ['edit.arrange.alignTop', top, (v: number[]) => Math.max(...v)],
    ['edit.arrange.alignMiddle', middleY, null],
  ] as const)(
    '%s lines up a run and two pictures in one undo step, saved and undone',
    async (key, edge, pick) => {
      await openThree();
      const before = boxes(page()).map((b) => ({ ...b }));
      const horizontal = edge === left || edge === right || edge === centreX;
      const target = pick
        ? pick(before.map(edge))
        : horizontal
          ? (Math.min(...before.map(left)) + Math.max(...before.map(right))) / 2
          : (Math.min(...before.map(bottom)) + Math.max(...before.map(top))) / 2;
      const steps0 = steps();
      await menu('edit.arrange.align', key);
      expect(steps()).toBe(steps0 + 1);
      const after = boxes(page());
      after.forEach((b, i) => {
        expect(edge(b)).toBeCloseTo(target, 1);
        // the other axis and the size stay
        expect(b.width).toBeCloseTo(before[i]!.width, 1);
        expect(b.height).toBeCloseTo(before[i]!.height, 1);
        if (horizontal) expect(b.y).toBeCloseTo(before[i]!.y, 1);
        else expect(b.x).toBeCloseTo(before[i]!.x, 1);
      });
      for (const b of boxes((await savedCopy()).doc.page(0)))
        expect(Math.abs(edge(b) - target)).toBeLessThan(1);

      editorStore.undo();
      boxes(page()).forEach((b, i) => expect(round(b)).toEqual(round(before[i]!)));
      const restored = boxes((await savedCopy()).doc.page(0));
      restored.forEach((b, i) => expect(Math.abs(edge(b) - edge(before[i]!))).toBeLessThan(1));
    },
  );

  it.each([
    ['edit.arrange.distributeH', 'x', 'width'],
    ['edit.arrange.distributeV', 'y', 'height'],
  ] as const)(
    '%s spaces three objects evenly, keeps the outer two, saved and undone',
    async (key, pos, size) => {
      await openThree();
      const before = boxes(page()).map((b) => ({ ...b }));
      const gaps = (bs: PageRect[]) => {
        const s = [...bs].sort((p, q) => p[pos] - q[pos]);
        return [s[1]![pos] - (s[0]![pos] + s[0]![size]), s[2]![pos] - (s[1]![pos] + s[1]![size])];
      };
      const [g1, g2] = gaps(before);
      expect(Math.abs(g1! - g2!)).toBeGreaterThan(10);
      const steps0 = steps();
      await menu('edit.arrange.align', key);
      expect(steps()).toBe(steps0 + 1);
      const [h1, h2] = gaps(boxes(page()));
      expect(h1).toBeCloseTo(h2!, 1);
      // the outer objects do not move
      const outer = (bs: PageRect[]) => {
        const s = [...bs].sort((p, q) => p[pos] - q[pos]);
        return [round(s[0]!), round(s[2]!)];
      };
      expect(outer(boxes(page()))).toEqual(outer(before));
      const [s1, s2] = gaps(boxes((await savedCopy()).doc.page(0)));
      expect(Math.abs(s1! - s2!)).toBeLessThan(1);

      editorStore.undo();
      boxes(page()).forEach((b, i) => expect(round(b)).toEqual(round(before[i]!)));
    },
  );
});

describe('PDF Edit tab › Insert and Replace picture', () => {
  const green = { decoded: { width: 1, height: 1, rgba: new Uint8Array([...GREEN, 255]) } };

  it('Upload keeps its page while the picture decodes', async () => {
    await openDoc(await makeFixture('two-pages'));
    readPage(editorStore, 1);
    picking.pickImageFile.mockResolvedValue(new File([], 'p.png'));
    picking.decodeImageForEmbed.mockImplementation(async () => {
      viewStore.getState().setCurrentPage(1);
      return green;
    });
    await editActions().insertImage();
    expect(images()).toHaveLength(1);
    expect(editorStore.selection.value.imageIds).toEqual([]);
  });

  it('a library picture keeps its page until the write step', async () => {
    await openDoc(await makeFixture('two-pages'));
    readPage(editorStore, 1);
    picking.decodeImageForEmbed.mockResolvedValue(green);
    const apply = await editActions().insertLibraryImage(new File([], 'p.png'));
    viewStore.getState().setCurrentPage(1);
    expect(apply && apply()).toBe(true);
    expect(images()).toHaveLength(1);
  });

  it('a prepared picture cannot land in a reopened PDF', async () => {
    await openDoc(await makeFixture('blank'));
    picking.decodeImageForEmbed.mockResolvedValue(green);
    const apply = await editActions().insertLibraryImage(new File([], 'p.png'));
    await openDoc(await makeFixture('blank'));
    expect(apply && apply()).toBe(false);
    expect(images()).toHaveLength(0);
  });

  it('Replace keeps the picture chosen before decoding', async () => {
    await openDoc(
      await bytesWith(
        [QUAD, { rgb: RED, box: { x: 300, y: 100, width: 100, height: 100 } }],
        await makeFixture('blank'),
      ),
    );
    select([], [images()[0]!.id]);
    picking.pickImageFile.mockResolvedValue(new File([], 'p.png'));
    picking.decodeImageForEmbed.mockImplementation(async () => {
      select([], [images()[1]!.id]);
      return green;
    });
    click('edit.image.replace');
    await vi.waitFor(() => expect(steps()).toBe(1));
    const after = await savedCopy();
    expect(pixel(after, 125, 175)).toEqual(GREEN);
    expect(pixel(after, 325, 175)).toEqual(RED);
  });

  it('Image inserts the picked file centred on the current page, selected, saved and undoable', async () => {
    await openDoc(await makeFixture('blank'));
    picking.pickImageFile.mockResolvedValue(new File([new Uint8Array([1])], 'p.png'));
    picking.decodeImageForEmbed.mockResolvedValue({
      decoded: { width: 2, height: 1, rgba: new Uint8Array([0, 0, 255, 255, 0, 0, 255, 255]) },
    });
    const before = steps();
    // Insert image › Upload image (docs/spec/pdf-image-tools.md, Insert image)
    await menu('edit.image.insert', 'edit.image.upload');
    await vi.waitFor(() => expect(images()).toHaveLength(1));
    // 40 % of the page width, centred
    const box = { x: 178.5, y: 361.5, width: 238, height: 119 };
    expect(round(images()[0]!.bounds)).toEqual(box);
    expect(editorStore.selection.value.imageIds).toEqual([images()[0]!.id]);
    expect(steps()).toBe(before + 1);
    const after = await savedCopy();
    expect(round(after.doc.page(0).images[0]!.bounds)).toEqual(box);
    expect(pixel(after, 297, 421)).toEqual(BLUE);

    editorStore.undo();
    expect(images()).toHaveLength(0);
    expect((await savedCopy()).doc.page(0).images).toHaveLength(0);
  });

  it('Image does nothing when the picker is closed', async () => {
    await openDoc(await makeFixture('blank'));
    picking.pickImageFile.mockResolvedValue(null);
    await menu('edit.image.insert', 'edit.image.upload');
    await vi.waitFor(() => expect(picking.pickImageFile).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(images()).toHaveLength(0);
    expect(picking.decodeImageForEmbed).not.toHaveBeenCalled();
  });

  it("Insert image's Image library and SVG library open the shell's libraries to insert here", async () => {
    const openLibrary = vi.fn();
    linkHost.openLibrary = openLibrary;
    try {
      await openDoc(await makeFixture('blank'));
      await menu('edit.image.insert', 'edit.image.imageLibrary');
      expect(openLibrary).toHaveBeenLastCalledWith('pictures', { insert: true });
      await menu('edit.image.insert', 'edit.image.svgLibrary');
      expect(openLibrary).toHaveBeenLastCalledWith('svg-assets', { insert: true });
      expect(picking.pickImageFile).not.toHaveBeenCalled();
    } finally {
      linkHost.openLibrary = undefined;
    }
  });

  it('a library picture sent to the PDF is placed on the current page as Upload image places it', async () => {
    await openDoc(await makeFixture('blank'));
    picking.decodeImageForEmbed.mockResolvedValue({
      decoded: { width: 2, height: 1, rgba: new Uint8Array([0, 0, 255, 255, 0, 0, 255, 255]) },
    });
    const before = steps();
    await libraryInsert(new File(['<svg/>'], 'Star.svg', { type: 'image/svg+xml' }));
    expect(images()).toHaveLength(1);
    expect(round(images()[0]!.bounds)).toEqual({ x: 178.5, y: 361.5, width: 238, height: 119 });
    expect(steps()).toBe(before + 1);
    expect(picking.pickImageFile).not.toHaveBeenCalled();
  });

  it('a protection installed while the picture decodes: nothing placed, refused', async () => {
    // review r3 P1: the permission check is on the document that receives the command
    await openDoc(await makeFixture('blank'));
    picking.decodeImageForEmbed.mockImplementation(async () => {
      vi.spyOn(security, 'readPermissions').mockReturnValue({
        ...security.readPermissions(documentStore.getState().doc!),
        modify: false,
      });
      vi.spyOn(security, 'isOwnerUnlocked').mockReturnValue(false);
      return { decoded: { width: 2, height: 1, rgba: new Uint8Array(8) } };
    });
    const before = steps();
    expect(await libraryInsert(new File(['<svg/>'], 'Star.svg'))).toBe(false);
    expect(images()).toHaveLength(0);
    expect(steps()).toBe(before);
  });

  it('a picture that cannot be decoded is refused, nothing placed', async () => {
    await openDoc(await makeFixture('blank'));
    picking.decodeImageForEmbed.mockRejectedValue(new Error('Could not decode'));
    expect(await libraryInsert(new File(['x'], 'x.png'))).toBe(false);
    expect(images()).toHaveLength(0);
  });

  it('an undecodable picture leaves a PDF on its Home ribbon as it was', async () => {
    // review r4 P2: no edit session, no tool change before the picture is decoded
    await documentStore
      .getState()
      .openBytes({ name: 'objects.pdf', bytes: await makeFixture('blank') });
    const tool = viewStore.getState().tool;
    picking.decodeImageForEmbed.mockRejectedValue(new Error('Could not decode'));
    expect(await libraryInsert(new File(['x'], 'x.png'))).toBe(false);
    expect(editorStore.document).toBeNull();
    expect(viewStore.getState().tool).toBe(tool);
  });

  it('a file taken by another window while the item was prepared gets nothing', async () => {
    // review r4 P1: the shell's file lock, checked right before the step
    await openDoc(await makeFixture('blank'));
    picking.decodeImageForEmbed.mockResolvedValue({
      decoded: { width: 2, height: 1, rgba: new Uint8Array(8) },
    });
    const before = steps();
    let writable = true;
    const taken = libraryInsert(new File(['<svg/>'], 'Star.svg'), () => writable);
    writable = false;
    expect(await taken).toBe(false);
    expect(images()).toHaveLength(0);
    expect(steps()).toBe(before);
  });

  it('a refused library picture leaves a PDF on its Home ribbon with its tool and tab', async () => {
    // review r5 P2: the edit session entered for the picture is left again
    await documentStore
      .getState()
      .openBytes({ name: 'objects.pdf', bytes: await makeFixture('blank') });
    const { tool, tab } = viewStore.getState();
    picking.decodeImageForEmbed.mockResolvedValue({
      decoded: { width: 2, height: 1, rgba: new Uint8Array(8) },
    });
    let writable = true;
    const taken = libraryInsert(new File(['<svg/>'], 'Star.svg'), () => writable);
    writable = false;
    expect(await taken).toBe(false);
    expect(viewStore.getState().tool).toBe(tool);
    expect(viewStore.getState().tab).toBe(tab);
    expect(images()).toHaveLength(0);
  });

  it('a library picture for a PDF outside edit mode enters the edit session first', async () => {
    // a PDF left on its Home ribbon: no edit session yet (pdf-image-tools.md, Insert image)
    await documentStore
      .getState()
      .openBytes({ name: 'objects.pdf', bytes: await makeFixture('blank') });
    expect(editorStore.document).toBeNull();
    picking.decodeImageForEmbed.mockResolvedValue({
      decoded: { width: 2, height: 1, rgba: new Uint8Array([0, 0, 255, 255, 0, 0, 255, 255]) },
    });
    const placed = await libraryInsert(new File(['<svg/>'], 'Star.svg', { type: 'image/svg+xml' }));
    expect(placed).toBe(true);
    expect(viewStore.getState().tool).toBe('edit');
    expect(images()).toHaveLength(1);
    // no document at all: nothing placed, and the caller says so
    documentStore.getState().close();
    expect(await libraryInsert(new File([''], 'x.png'))).toBe(false);
  });

  it('a library picture for a PDF left in the Hand tool goes back to editing first', async () => {
    // review r2 P2-10: Edit, then Escape leaves the session attached with the Hand tool
    await openDoc(await makeFixture('blank'));
    exitEditMode();
    expect(viewStore.getState().tool).toBe('hand');
    picking.decodeImageForEmbed.mockResolvedValue({
      decoded: { width: 2, height: 1, rgba: new Uint8Array([0, 0, 255, 255, 0, 0, 255, 255]) },
    });
    expect(await libraryInsert(new File(['<svg/>'], 'Star.svg'))).toBe(true);
    expect(viewStore.getState().tool).toBe('edit');
    expect(images()).toHaveLength(1);
  });

  it('a PDF whose permissions forbid changes takes no library picture', async () => {
    // review r2 P2-9: as its image tools (the caller opens the item as a new file)
    await openDoc(await makeFixture('blank'));
    vi.spyOn(security, 'readPermissions').mockReturnValue({
      ...security.readPermissions(documentStore.getState().doc!),
      modify: false,
    });
    vi.spyOn(security, 'isOwnerUnlocked').mockReturnValue(false);
    expect(await libraryInsert(new File(['<svg/>'], 'Star.svg'))).toBe(false);
    expect(images()).toHaveLength(0);
  });

  it('Replace swaps the selected picture in place, saved and undoable', async () => {
    await openDoc(
      await bytesWith(
        [{ rgb: RED, box: { x: 100, y: 100, width: 80, height: 40 } }],
        await makeFixture('blank'),
      ),
    );
    select([], [images()[0]!.id]);
    picking.pickImageFile.mockResolvedValue(new File([new Uint8Array([1])], 'p.png'));
    picking.decodeImageForEmbed.mockResolvedValue({
      decoded: { width: 1, height: 1, rgba: new Uint8Array([0, 255, 0, 255]) },
    });
    const before = steps();
    click('edit.image.replace');
    await vi.waitFor(() => expect(steps()).toBe(before + 1));
    const after = await savedCopy();
    expect(pixel(after, 140, 120)).toEqual(GREEN);
    expect(round(after.doc.page(0).images[0]!.bounds)).toEqual({
      x: 100,
      y: 100,
      width: 80,
      height: 40,
    });
    editorStore.undo();
    expect(pixel(await savedCopy(), 140, 120)).toEqual(RED);
  });
});

describe('PDF Properties panel › picture geometry', () => {
  it('editing X, Y, width and height moves and sizes the picture, each one undo step', async () => {
    await openDoc(
      await bytesWith(
        [{ rgb: RED, box: { x: 100, y: 100, width: 80, height: 40 } }],
        await makeFixture('blank'),
      ),
    );
    await cleanupSvelte();
    renderSvelte(PropertiesPanel, {});
    select([], [images()[0]!.id]);
    const set = (k: string, value: string, viaEnter = false) => {
      const input = command<HTMLInputElement>(`properties-panel.image-geometry.${k}`);
      flushSync(() => fireEvent.input(input, { target: { value } }));
      if (viaEnter) {
        input.focus();
        fireEvent.keyDown(input, { key: 'Enter' });
      } else fireEvent.blur(input);
      flushSync();
    };
    // every geometry field shows its unit, pt (docs/spec/shell.md, Units inside number fields)
    for (const k of ['x', 'y', 'width', 'height']) {
      const field = command<HTMLInputElement>(`properties-panel.image-geometry.${k}`);
      expect(document.getElementById(field.getAttribute('aria-describedby')!)).toHaveTextContent(
        'pt',
      );
    }
    const before = steps();
    set('x', '250');
    set('y', '300', true);
    set('width', '120');
    set('height', '60');
    expect(steps()).toBe(before + 4);
    const box = { x: 250, y: 300, width: 120, height: 60 };
    expect(round(images()[0]!.bounds)).toEqual(box);
    // the fields show the new values
    expect(command<HTMLInputElement>('properties-panel.image-geometry.x').value).toBe('250');
    const after = await savedCopy();
    expect(round(after.doc.page(0).images[0]!.bounds)).toEqual(box);
    expect(pixel(after, 300, 330)).toEqual(RED);
    // an unchanged or non-numeric value dispatches nothing
    set('x', '250');
    set('y', 'abc');
    set('y', '');
    set('width', '0');
    set('height', '-5');
    expect(steps()).toBe(before + 4);
    expect(round(images()[0]!.bounds)).toEqual(box);
    // a refused entry shows the picture's value again
    expect(command<HTMLInputElement>('properties-panel.image-geometry.width').value).toBe('120');
    expect(command<HTMLInputElement>('properties-panel.image-geometry.y').value).toBe('300');

    editorStore.undo();
    expect(round(images()[0]!.bounds)).toEqual({ ...box, height: 40 });
    for (let i = 0; i < 3; i++) editorStore.undo();
    expect(round(images()[0]!.bounds)).toEqual({ x: 100, y: 100, width: 80, height: 40 });
    expect(round((await savedCopy()).doc.page(0).images[0]!.bounds)).toEqual({
      x: 100,
      y: 100,
      width: 80,
      height: 40,
    });
  });
});
