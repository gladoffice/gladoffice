// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { historyStore } from '@/app/stores/historyStore';

const b = (n: number) => new Uint8Array([n]);

describe('historyStore', () => {
  it('pushes, undoes and redoes snapshots', () => {
    const h = historyStore.getState();
    h.clear();
    h.push('a', b(1));
    h.push('b', b(2));
    expect(historyStore.getState().past.map((s) => s.label)).toEqual(['a', 'b']);
    const undo = historyStore.getState().popUndo(b(3));
    expect(undo?.bytes).toEqual(b(2));
    expect(historyStore.getState().future[0]?.bytes).toEqual(b(3));
    const redo = historyStore.getState().popRedo(b(2));
    expect(redo?.bytes).toEqual(b(3));
    expect(historyStore.getState().past).toHaveLength(2);
    expect(historyStore.getState().popRedo(b(0))).toBeNull();
    h.push('c', b(4));
    expect(historyStore.getState().future).toEqual([]);
  });
});
