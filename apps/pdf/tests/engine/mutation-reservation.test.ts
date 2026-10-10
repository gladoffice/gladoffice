// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
import { MutationGate, MutationReservedError } from '@/engine/mutation-reservation';
import { HistoryStack } from '@/engine/text/store/HistoryStack';
import type { EditorDocument } from '@/engine/text/model/EditorDocument';

describe('native mutation reservations', () => {
  it('requires every nested active operation to settle and releases idempotently', () => {
    const gate = new MutationGate();
    const a = gate.enter();
    const b = gate.enter();
    expect(gate.reserve()).toBeNull();
    a.release();
    a.release();
    expect(gate.reserve()).toBeNull();
    b.release();
    const held = gate.reserve()!;
    expect(gate.reserved).toBe(true);
    expect(gate.reserve()).toBeNull();
    expect(() => gate.enter()).toThrow(MutationReservedError);
    held.release();
    held.release();
    expect(gate.reserved).toBe(false);
    gate.enter().release();
  });

  it('blocks public native history before apply, pop, clear, or undo recovery', () => {
    const gate = new MutationGate();
    const history = new HistoryStack(10, gate);
    const apply = vi.fn();
    const revert = vi.fn();
    const command = { type: 'test', apply, revert };
    const doc = {} as EditorDocument;
    history.execute(command, doc);
    const held = gate.reserve()!;
    for (const change of [
      () => history.execute(command, doc),
      () => history.undo(doc),
      () => history.redo(doc),
      () => history.undoAll(doc),
      () => history.clear(),
      () => history.breakCoalescing(),
    ])
      expect(change).toThrow(MutationReservedError);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(revert).not.toHaveBeenCalled();
    expect(history.size()).toEqual({ undo: 1, redo: 0 });
    held.release();
    history.undo(doc);
    expect(revert).toHaveBeenCalledTimes(1);
  });

  it('does not gate isolated staging histories or permit reservation during a callback', () => {
    const gate = new MutationGate();
    const live = new HistoryStack(10, gate);
    const stage = new HistoryStack();
    const doc = {} as EditorDocument;
    const during = vi.fn(() => expect(gate.reserve()).toBeNull());
    live.execute({ type: 'test', apply: during, revert() {} }, doc);
    const held = gate.reserve()!;
    stage.execute({ type: 'stage', apply: vi.fn(), revert() {} }, doc);
    expect(stage.canUndo).toBe(true);
    held.release();
  });
});
