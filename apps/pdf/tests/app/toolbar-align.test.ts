// SPDX-License-Identifier: Apache-2.0
// Align and Distribute on the contextual toolbar (toolbar-controller.ts): one undo step per
// gesture, locked objects stay put, text runs move by an offset and pictures to new bounds.
import { expect, it, vi } from 'vitest';
import { toolbarController } from '@/app/editor/toolbar-controller';
import type { EditorStore } from '@/engine/text/store/EditorStore';

type Box = { x: number; y: number; width: number; height: number };
type Item = { id: string; bounds: Box; locked?: boolean };

function controller(runs: Item[], images: Item[], selected: string[]) {
  const dispatch = vi.fn();
  const page = { index: 0, runs, images };
  const store = {
    document: { loadedPages: () => [page] },
    selection: {
      value: {
        runIds: selected.filter((id) => runs.some((r) => r.id === id)),
        imageIds: selected.filter((id) => images.some((im) => im.id === id)),
      },
    },
    dispatch,
    getState: () => ({ pages: [], hasDocument: true }),
    history: { canUndo: false, canRedo: false },
  } as unknown as EditorStore;
  return { toolbar: toolbarController(store), dispatch };
}

/** the moves a dispatched command makes, read from its fields */
function moves(command: unknown): unknown[] {
  const fields = command as { commands?: unknown[] };
  const list = fields.commands ?? [command];
  return list.map((cmd) => {
    const c = cmd as Record<string, unknown>;
    return c.type === 'move-text-run'
      ? { run: c.runId, dx: c.dx, dy: c.dy }
      : { image: c.imageId, to: c.nextBounds };
  });
}

const box = (x: number, y: number, width = 10, height = 10): Box => ({ x, y, width, height });

it('aligns left in one undo step, moving runs by an offset and pictures to new bounds', () => {
  const { toolbar, dispatch } = controller(
    [
      { id: 'r1', bounds: box(20, 0) },
      { id: 'r2', bounds: box(5, 30) },
    ],
    [{ id: 'i1', bounds: box(40, 60, 20, 20) }],
    ['r1', 'r2', 'i1'],
  );
  toolbar.onAlign('left');
  expect(dispatch).toHaveBeenCalledOnce();
  expect(moves(dispatch.mock.calls[0]![0])).toEqual([
    { run: 'r1', dx: -15, dy: 0 },
    { image: 'i1', to: box(5, 60, 20, 20) },
  ]);
});

it('aligns to the top edge (PDF y runs up), keeps locked objects in place and dispatches a single move alone', () => {
  const { toolbar, dispatch } = controller(
    [
      { id: 'r1', bounds: box(0, 0) },
      { id: 'r2', bounds: box(0, 50), locked: true },
    ],
    [{ id: 'i1', bounds: box(0, 20) }],
    ['r1', 'r2', 'i1'],
  );
  toolbar.onAlign('top');
  expect(dispatch).toHaveBeenCalledOnce();
  expect(moves(dispatch.mock.calls[0]![0])).toEqual([{ run: 'r1', dx: 0, dy: 20 }]);
  expect((dispatch.mock.calls[0]![0] as { type: string }).type).toBe('move-text-run');
});

it('distributes the middle objects evenly between the outer two, in one undo step', () => {
  const { toolbar, dispatch } = controller(
    [
      { id: 'a', bounds: box(0, 0) },
      { id: 'b', bounds: box(12, 0) },
      { id: 'c', bounds: box(90, 0) },
    ],
    [{ id: 'i', bounds: box(50, 0, 20, 10) }],
    ['a', 'b', 'c', 'i'],
  );
  toolbar.onDistribute('horizontal');
  expect(dispatch).toHaveBeenCalledOnce();
  // span 0..100 holds 50 of objects: three gaps of 50/3
  const gap = 50 / 3;
  expect(moves(dispatch.mock.calls[0]![0])).toEqual([
    { run: 'b', dx: 10 + gap - 12, dy: 0 },
    { image: 'i', to: box(10 + gap + (10 + gap), 0, 20, 10) },
  ]);
});

it('needs two objects to align and three to distribute', () => {
  const two = controller(
    [
      { id: 'a', bounds: box(0, 0) },
      { id: 'b', bounds: box(30, 9) },
    ],
    [],
    ['a', 'b'],
  );
  two.toolbar.onDistribute('vertical');
  expect(two.dispatch).not.toHaveBeenCalled();
  two.toolbar.onAlign('bottom');
  expect(moves(two.dispatch.mock.calls[0]![0])).toEqual([{ run: 'b', dx: 0, dy: -9 }]);
});
