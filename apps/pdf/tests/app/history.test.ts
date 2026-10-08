import { describe, expect, it } from 'vitest';
import { useHistoryStore } from '@/app/stores/historyStore';

const b = (n: number) => new Uint8Array([n]);

describe('historyStore', () => {
  it('pushes, undoes and redoes snapshots', () => {
    const h = useHistoryStore.getState();
    h.clear();
    h.push('a', b(1));
    h.push('b', b(2));
    expect(useHistoryStore.getState().past.map((s) => s.label)).toEqual(['a', 'b']);
    const undo = useHistoryStore.getState().popUndo(b(3));
    expect(undo?.bytes).toEqual(b(2));
    expect(useHistoryStore.getState().future[0]?.bytes).toEqual(b(3));
    const redo = useHistoryStore.getState().popRedo(b(2));
    expect(redo?.bytes).toEqual(b(3));
    expect(useHistoryStore.getState().past).toHaveLength(2);
    expect(useHistoryStore.getState().popRedo(b(0))).toBeNull();
    h.push('c', b(4));
    expect(useHistoryStore.getState().future).toEqual([]);
  });
});
