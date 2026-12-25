// SPDX-License-Identifier: Apache-2.0
// Object and picture commands of the PDF Edit tab, applied to a real PDFium document: each
// checks the model, the rendered page, the saved and re-opened file, and that undo restores
// it (DeleteObject, DeleteImage, TransformImageObject, SetImageTransform, SetLock,
// ChangeZOrder forward/backward).
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { makeFixture } from '../helpers/fixtures';
import { getPdfium } from '@/engine/pdfium/module';
import { readMatrix } from '@/engine/text/pdfium/PdfiumTextReader';
import { DeleteObjectCommand } from '@/engine/text/commands/DeleteObjectCommand';
import { DeleteImageCommand } from '@/engine/text/commands/DeleteImageCommand';
import { InsertImageCommand } from '@/engine/text/commands/InsertImageCommand';
import { TransformImageObjectCommand } from '@/engine/text/commands/TransformImageObjectCommand';
import { SetImageTransformCommand } from '@/engine/text/commands/SetImageTransformCommand';
import { SetLockCommand } from '@/engine/text/commands/SetLockCommand';
import { ChangeZOrderCommand } from '@/engine/text/commands/ChangeZOrderCommand';
import { CompositeCommand } from '@/engine/text/commands/CompositeCommand';
import { MergeRunsCommand } from '@/engine/text/commands/MergeRunsCommand';
import type { EditSession } from '@/engine/text/session';
import {
  close,
  images,
  objectOrder,
  open,
  pageWith,
  pixel,
  reopen,
  round,
  runs,
  textPage,
  type Picture,
} from './cov-obj-helpers';

const sessions: EditSession[] = [];
afterEach(() => {
  for (const s of sessions.splice(0)) close(s);
});
const track = (s: EditSession) => (sessions.push(s), s);

const RED = [255, 0, 0] as [number, number, number];
const GREEN = [0, 255, 0] as [number, number, number];
const BLUE = [0, 0, 255] as [number, number, number];
const YELLOW = [255, 255, 0] as [number, number, number];
const WHITE = [255, 255, 255];

/** 2x2 picture: top-left red, top-right blue, bottom-left green, bottom-right yellow. */
const QUAD: Picture = {
  rgb: RED,
  px: [2, 2],
  pixels: [RED, BLUE, GREEN, YELLOW],
  box: { x: 100, y: 100, width: 100, height: 100 },
};
/** The colours at the centres of the picture's quarters: TL, TR, BL, BR. */
const quarters = (s: EditSession) => [
  pixel(s, 125, 175),
  pixel(s, 175, 175),
  pixel(s, 125, 125),
  pixel(s, 175, 125),
];
const ORIGINAL = [RED, BLUE, GREEN, YELLOW];

it('reads the identity matrix when PDFium has no page object', async () => {
  expect(readMatrix(await getPdfium(), 0)).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
});

it('keeps an inserted picture upright on a rotated page before and after reopening', async () => {
  const s = track(await open(readFileSync('tests/fixtures/stirling/cropbox-rotate90.pdf')));
  s.store.dispatch(
    new InsertImageCommand({
      pageIndex: 0,
      rgba: new Uint8ClampedArray([...RED, 255]),
      pixelWidth: 1,
      pixelHeight: 1,
      x: 100,
      y: 120,
      width: 80,
      height: 40,
    }),
  );
  const placement = {
    matrix: { a: 0, b: 80, c: -40, d: 0, e: 160, f: 100 },
    bounds: { x: 120, y: 100, width: 40, height: 80 },
  };
  expect(images(s)[0]).toMatchObject(placement);
  expect(images(track(await reopen(s)))[0]).toMatchObject(placement);
});

describe('PDF picture rotate and flip (TransformImageObjectCommand)', () => {
  it.each([
    ['rotate-cw', [GREEN, RED, YELLOW, BLUE]],
    ['rotate-ccw', [BLUE, YELLOW, RED, GREEN]],
    ['flip-h', [BLUE, RED, YELLOW, GREEN]],
    ['flip-v', [GREEN, YELLOW, RED, BLUE]],
  ] as const)(
    '%s turns the picture about its centre, saves it and undoes exactly',
    async (mode, expected) => {
      const s = track(await pageWith([QUAD], await makeFixture('blank')));
      const img = images(s)[0]!;
      const matrix = { ...img.matrix };
      expect(quarters(s)).toEqual(ORIGINAL);

      s.store.dispatch(new TransformImageObjectCommand({ pageIndex: 0, imageId: img.id, mode }));
      expect(quarters(s)).toEqual(expected);
      // a square about its centre keeps its box
      expect(round(img.bounds)).toEqual(QUAD.box);
      expect(img.matrix).not.toEqual(matrix);
      const saved = track(await reopen(s));
      expect(quarters(saved)).toEqual(expected);
      const m = images(saved)[0]!.matrix;
      for (const k of ['a', 'b', 'c', 'd', 'e', 'f'] as const)
        expect(m[k]).toBeCloseTo(img.matrix[k], 3);

      s.store.undo();
      expect(img.matrix).toEqual(matrix);
      expect(quarters(s)).toEqual(ORIGINAL);
      expect(quarters(track(await reopen(s)))).toEqual(ORIGINAL);
    },
  );

  it('rotating a wide picture swaps its box about the same centre', async () => {
    const s = track(
      await pageWith(
        [{ ...QUAD, box: { x: 100, y: 100, width: 200, height: 100 } }],
        await makeFixture('blank'),
      ),
    );
    const img = images(s)[0]!;
    s.store.dispatch(
      new TransformImageObjectCommand({ pageIndex: 0, imageId: img.id, mode: 'rotate-cw' }),
    );
    expect(round(img.bounds)).toEqual({ x: 150, y: 50, width: 100, height: 200 });
    expect(round(images(track(await reopen(s)))[0]!.bounds)).toEqual(round(img.bounds));
  });
});

describe('PDF delete object (DeleteImageCommand, DeleteObjectCommand)', () => {
  it('deleting a picture removes it from the page and the saved file, undo puts it back in place', async () => {
    const s = track(
      await pageWith(
        [
          { rgb: RED, box: { x: 100, y: 100, width: 100, height: 100 } },
          { rgb: BLUE, box: { x: 150, y: 150, width: 100, height: 100 } },
        ],
        await makeFixture('blank'),
      ),
    );
    const [red, blue] = images(s);
    expect(pixel(s, 175, 175)).toEqual(BLUE);
    s.store.dispatch(new DeleteImageCommand({ pageIndex: 0, imageId: red!.id }));
    expect(images(s).map((i) => i.id)).toEqual([blue!.id]);
    expect(pixel(s, 120, 120)).toEqual(WHITE);
    const saved = track(await reopen(s));
    expect(images(saved)).toHaveLength(1);
    expect(round(images(saved)[0]!.bounds)).toEqual({ x: 150, y: 150, width: 100, height: 100 });
    expect(pixel(saved, 120, 120)).toEqual(WHITE);

    s.store.undo();
    expect(images(s).map((i) => i.id)).toEqual([red!.id, blue!.id]);
    expect(pixel(s, 120, 120)).toEqual(RED);
    // back BELOW the blue one, as it was
    expect(pixel(s, 175, 175)).toEqual(BLUE);
    const restored = track(await reopen(s));
    expect(images(restored)).toHaveLength(2);
    expect(pixel(restored, 120, 120)).toEqual(RED);
    expect(pixel(restored, 175, 175)).toEqual(BLUE);
  });

  it('deleting a text run removes its text from the page and the saved file, undo restores it', async () => {
    const s = track(
      await pageWith(
        [],
        await textPage([
          { text: 'Alpha', x: 72, y: 700 },
          { text: 'Omega', x: 300, y: 400 },
        ]),
      ),
    );
    expect(runs(s).map((r) => r.text)).toEqual(['Alpha', 'Omega']);
    const alpha = runs(s)[0]!;
    s.store.dispatch(new DeleteObjectCommand({ pageIndex: 0, runId: alpha.id }));
    expect(runs(s).map((r) => r.text)).toEqual(['Omega']);
    const saved = track(await reopen(s));
    expect(runs(saved).map((r) => r.text)).toEqual(['Omega']);
    expect(objectOrder(saved)).toEqual([1]);

    s.store.undo();
    expect(
      runs(s)
        .map((r) => r.text)
        .sort(),
    ).toEqual(['Alpha', 'Omega']);
    const restored = track(await reopen(s));
    expect(
      runs(restored)
        .map((r) => r.text)
        .sort(),
    ).toEqual(['Alpha', 'Omega']);
    expect(round(runs(restored).find((r) => r.text === 'Alpha')!.bounds)).toEqual(
      round(alpha.bounds),
    );
  });

  it('undo of a deletion or a merge leaves every object of the saved file in its place', async () => {
    // text, picture over it, text
    const covered = { ...QUAD, box: { x: 60, y: 690, width: 120, height: 40 } };
    const s = track(
      await pageWith(
        [covered, { ...QUAD, box: { x: 300, y: 100, width: 50, height: 50 } }],
        await textPage([
          { text: 'Alpha', x: 72, y: 700 },
          { text: 'Omega', x: 300, y: 400 },
        ]),
      ),
    );
    const [alpha, omega] = runs(s);
    s.store.dispatch(new ChangeZOrderCommand({ pageIndex: 0, runId: omega!.id, mode: 'forward' }));
    const before = objectOrder(s);
    expect(before).toEqual([1, 3, 1, 3]);
    const looks = pixel(s, 120, 712);
    const order = runs(s).map((run) => run.text);

    s.store.dispatch(
      new CompositeCommand([
        new DeleteObjectCommand({ pageIndex: 0, runId: alpha!.id }),
        new DeleteImageCommand({ pageIndex: 0, imageId: images(s)[0]!.id }),
      ]),
    );
    expect(objectOrder(s)).toEqual([1, 3]);
    s.store.undo();
    expect(runs(s).map((run) => run.text)).toEqual(order);
    expect(objectOrder(track(await reopen(s)))).toEqual(before);
    expect(pixel(s, 120, 712)).toEqual(looks);

    s.store.dispatch(new MergeRunsCommand({ pageIndex: 0, runIds: runs(s).map((run) => run.id) }));
    expect(objectOrder(track(await reopen(s)))).toEqual(before);
    s.store.undo();
    expect(objectOrder(track(await reopen(s)))).toEqual(before);
  });
});

describe('PDF picture geometry (SetImageTransformCommand)', () => {
  it('moves and resizes a picture to the given box, saves it, and undo restores the matrix', async () => {
    const s = track(
      await pageWith(
        [{ rgb: RED, box: { x: 100, y: 100, width: 100, height: 50 } }],
        await makeFixture('blank'),
      ),
    );
    const img = images(s)[0]!;
    const matrix = { ...img.matrix };
    const next = { x: 300, y: 400, width: 60, height: 120 };
    s.store.dispatch(
      new SetImageTransformCommand({ pageIndex: 0, imageId: img.id, nextBounds: next }),
    );
    expect(round(img.bounds)).toEqual(next);
    expect(pixel(s, 120, 120)).toEqual(WHITE);
    expect(pixel(s, 330, 460)).toEqual(RED);
    const saved = track(await reopen(s));
    expect(round(images(saved)[0]!.bounds)).toEqual(next);
    expect(pixel(saved, 330, 460)).toEqual(RED);

    s.store.undo();
    expect(img.matrix).toEqual(matrix);
    expect(round(img.bounds)).toEqual({ x: 100, y: 100, width: 100, height: 50 });
    expect(pixel(s, 120, 120)).toEqual(RED);
    expect(round(images(track(await reopen(s)))[0]!.bounds)).toEqual({
      x: 100,
      y: 100,
      width: 100,
      height: 50,
    });
  });

  it('keeps a rotated picture rotated when it is resized', async () => {
    const s = track(await pageWith([QUAD], await makeFixture('blank')));
    const img = images(s)[0]!;
    s.store.dispatch(
      new TransformImageObjectCommand({ pageIndex: 0, imageId: img.id, mode: 'rotate-cw' }),
    );
    s.store.dispatch(
      new SetImageTransformCommand({
        pageIndex: 0,
        imageId: img.id,
        nextBounds: { x: 300, y: 300, width: 200, height: 200 },
      }),
    );
    // rotate-cw put green top-left; the quarters of the moved box keep that order
    expect([
      pixel(s, 350, 450),
      pixel(s, 450, 450),
      pixel(s, 350, 350),
      pixel(s, 450, 350),
    ]).toEqual([GREEN, RED, YELLOW, BLUE]);
  });
});

describe('PDF lock (SetLockCommand)', () => {
  it('locks and unlocks a picture and a run for the session only: no dirty page, not saved, undoable', async () => {
    const s = track(
      await pageWith(
        [{ rgb: RED, box: { x: 100, y: 100, width: 50, height: 50 } }],
        await textPage([{ text: 'Alpha', x: 72, y: 700 }]),
      ),
    );
    const img = images(s)[0]!;
    const run = runs(s)[0]!;
    const page = s.doc.page(0);
    const revision = page.revision;
    s.store.dispatch(new SetLockCommand({ pageIndex: 0, imageId: img.id, locked: true }));
    s.store.dispatch(new SetLockCommand({ pageIndex: 0, runId: run.id, locked: true }));
    expect(img.locked).toBe(true);
    expect(run.locked).toBe(true);
    expect(page.revision).toBeGreaterThan(revision);
    expect(page.dirty).toBe(false);
    expect(page.needsGenerateContent).toBe(false);
    // published to the overlay snapshot
    const snap = s.store.getState().pages[0]!;
    expect(snap.images[0]!.locked).toBe(true);
    expect(snap.runs[0]!.locked).toBe(true);
    // session-only: a saved file carries no lock
    const saved = track(await reopen(s));
    expect(images(saved)[0]!.locked).toBe(false);
    expect(runs(saved)[0]!.locked).toBe(false);

    s.store.undo();
    expect(run.locked).toBe(false);
    expect(img.locked).toBe(true);
    s.store.undo();
    expect(img.locked).toBe(false);
    s.store.redo();
    expect(img.locked).toBe(true);
  });
});

describe('PDF bring forward and send backward (ChangeZOrderCommand)', () => {
  const ROW: Picture[] = [
    { rgb: RED, box: { x: 100, y: 100, width: 100, height: 100 } },
    { rgb: GREEN, box: { x: 150, y: 100, width: 100, height: 100 } },
    { rgb: BLUE, box: { x: 200, y: 100, width: 100, height: 100 } },
  ];
  /** Overlaps red/green and green/blue. */
  const overlaps = (s: EditSession) => [pixel(s, 175, 150), pixel(s, 225, 150)];
  const stackX = (s: EditSession) => images(s).map((i) => Math.round(i.bounds.x));

  it('forward lifts the picture one step, above the next one only, and is saved and undone', async () => {
    const s = track(await pageWith(ROW, await makeFixture('blank')));
    expect(overlaps(s)).toEqual([GREEN, BLUE]);
    s.store.dispatch(
      new ChangeZOrderCommand({ pageIndex: 0, imageId: images(s)[0]!.id, mode: 'forward' }),
    );
    // red now over green, still under blue (which it does not touch)
    expect(overlaps(s)).toEqual([RED, BLUE]);
    const saved = track(await reopen(s));
    expect(stackX(saved)).toEqual([150, 100, 200]);
    expect(overlaps(saved)).toEqual([RED, BLUE]);

    s.store.undo();
    expect(overlaps(s)).toEqual([GREEN, BLUE]);
    expect(stackX(track(await reopen(s)))).toEqual([100, 150, 200]);
  });

  it('backward lowers the picture one step, below the previous one only, and is saved and undone', async () => {
    const s = track(await pageWith(ROW, await makeFixture('blank')));
    s.store.dispatch(
      new ChangeZOrderCommand({ pageIndex: 0, imageId: images(s)[2]!.id, mode: 'backward' }),
    );
    expect(overlaps(s)).toEqual([GREEN, GREEN]);
    const saved = track(await reopen(s));
    expect(stackX(saved)).toEqual([100, 200, 150]);
    expect(overlaps(saved)).toEqual([GREEN, GREEN]);

    s.store.undo();
    expect(overlaps(s)).toEqual([GREEN, BLUE]);
    expect(stackX(track(await reopen(s)))).toEqual([100, 150, 200]);
  });

  it('forward on the top object and backward on the bottom one change nothing', async () => {
    const s = track(await pageWith(ROW, await makeFixture('blank')));
    const steps = s.store.history.size().undo;
    s.store.dispatch(
      new ChangeZOrderCommand({ pageIndex: 0, imageId: images(s)[2]!.id, mode: 'forward' }),
    );
    s.store.dispatch(
      new ChangeZOrderCommand({ pageIndex: 0, imageId: images(s)[0]!.id, mode: 'backward' }),
    );
    expect(overlaps(s)).toEqual([GREEN, BLUE]);
    expect(stackX(track(await reopen(s)))).toEqual([100, 150, 200]);
    expect(s.store.history.size().undo).toBeGreaterThanOrEqual(steps);
  });

  it('a text run moves forward past a picture in the saved content stream', async () => {
    const s = track(
      await pageWith(
        [{ rgb: RED, box: { x: 60, y: 690, width: 100, height: 40 } }],
        await textPage([{ text: 'Alpha', x: 72, y: 700 }]),
      ),
    );
    expect(objectOrder(s)).toEqual([1, 3]);
    s.store.dispatch(
      new ChangeZOrderCommand({ pageIndex: 0, runId: runs(s)[0]!.id, mode: 'forward' }),
    );
    expect(objectOrder(s)).toEqual([3, 1]);
    expect(objectOrder(track(await reopen(s)))).toEqual([3, 1]);
    s.store.undo();
    expect(objectOrder(s)).toEqual([1, 3]);
    expect(objectOrder(track(await reopen(s)))).toEqual([1, 3]);
  });
});
