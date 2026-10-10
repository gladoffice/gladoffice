// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { create, type StoreApi } from 'zustand';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useViewStore } from '@/app/stores/viewStore';
import { pdfMutationGate, releasePdfOutputReservation } from '@/app/document/mutation-reservation';
import {
  prepareReservedDocumentOp,
  PreparedDocumentConflict,
} from '@/app/document/prepared-document-operation';
import { deferStagedPublications, publishStagedCommit } from '@/app/document/commit-publication';
import { currentDocumentBytes, enterEditMode } from '@/app/editor/editorSession';
import { pageActions } from '@/app/document/pageActions';
import { PdfDocument } from '@/engine/pdfium/document';
import { rotatePages } from '@/engine/pdfium/pages';
import { MutationReservedError } from '@/engine/mutation-reservation';

const subscriptions: (() => void)[] = [];
afterEach(() => {
  subscriptions.splice(0).forEach((stop) => stop());
  releasePdfOutputReservation();
  useViewStore.getState().setTool('hand');
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
async function open() {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('two-pages') });
}
async function rotate(before: Uint8Array) {
  const stage = await PdfDocument.open(before);
  try {
    rotatePages(stage, [0], 1);
    return stage.save();
  } finally {
    stage.dispose();
  }
}

it('publishes coherent source/history and durable decision before every observer, despite a throwing listener', async () => {
  await open();
  const before = useDocumentStore.getState();
  const oldHistory = useHistoryStore.getState();
  const operation = await prepareReservedDocumentOp('reserved undo', rotate, () => {});
  expect(operation.decision()).toBeNull();
  expect(pdfMutationGate.reserved).toBe(true);
  const calls: string[] = [];
  subscriptions.push(
    useHistoryStore.subscribe((next, previous) => {
      calls.push('history');
      expect(previous).toBe(oldHistory);
      expect(next.past.at(-1)?.bytes).toEqual(before.file!.bytes);
      expect(useDocumentStore.getState().doc).toBe(operation.decision()!.document);
      expect(useDocumentStore.getState().dirty).toBe(true);
      expect(() => useDocumentStore.getState().close()).toThrow(MutationReservedError);
      throw new Error('observer failed');
    }),
  );
  subscriptions.push(
    useDocumentStore.subscribe((next, previous) => {
      calls.push('document');
      expect(previous).toBe(before);
      expect(previous.doc!.isDisposed).toBe(false);
      expect(next.doc).toBe(operation.decision()!.document);
      expect(useHistoryStore.getState().past).toHaveLength(1);
      expect(pdfMutationGate.reserved).toBe(true);
      expect(() => next.setFormScripts(true)).toThrow(MutationReservedError);
    }),
  );
  const decision = operation.commit();
  expect(calls).toEqual(['history', 'document']);
  expect(decision.observerFailures).toBe(1);
  expect(before.doc!.isDisposed).toBe(true);
  expect(operation.commit()).toBe(decision);
  expect(calls).toEqual(['history', 'document']);
  operation.release();
  const reopened = await PdfDocument.open((await currentDocumentBytes())!);
  expect(reopened.pageInfo(0).rotation).toBe(1);
  reopened.dispose();
});

it('wraps the exact api captured by React hooks, preserving ordinary sync semantics outside the batch', () => {
  let captured!: StoreApi<{ count: number }>;
  const useTestStore = create<{ count: number }>((_, __, api) => {
    captured = api;
    deferStagedPublications(api);
    return { count: 0 };
  });
  expect(useTestStore.subscribe).toBe(captured.subscribe);
  const values: number[] = [];
  subscriptions.push(useTestStore.subscribe((s) => values.push(s.count)));
  const hook = renderHook(() => useTestStore((s) => s.count));
  act(() => {
    useTestStore.setState({ count: 1 });
    expect(values).toEqual([1]);
  });
  const token = pdfMutationGate.reserve()!;
  act(() => {
    publishStagedCommit(token, () => {
      useTestStore.setState({ count: 2 });
      expect(values).toEqual([1]);
    });
  });
  expect(values).toEqual([1, 2]);
  expect(hook.result.current).toBe(2);
  hook.unmount();
  token.release();
  expect(() =>
    publishStagedCommit({ release() {} }, () => useTestStore.setState({ count: 3 })),
  ).toThrow('Invalid');
  expect(useTestStore.getState().count).toBe(2);
});

it('rejects changed permission at commit and a revoked token without changing source/history', async () => {
  await open();
  const before = useDocumentStore.getState();
  const history = useHistoryStore.getState();
  let allowed = true;
  const operation = await prepareReservedDocumentOp('staged', rotate, () => {
    if (!allowed) throw new Error('permission revoked');
  });
  allowed = false;
  expect(() => operation.commit()).toThrow('permission revoked');
  expect(useDocumentStore.getState()).toBe(before);
  expect(useHistoryStore.getState()).toBe(history);
  expect(operation.decision()).toBeNull();
  operation.release();
  allowed = true;
  expect(() => operation.commit()).toThrow(PreparedDocumentConflict);
  expect(before.doc!.isDisposed).toBe(false);
});

it('rejects source drift during native staging and releases all resources before retry', async () => {
  await open();
  let resume!: () => void;
  const waiting = new Promise<void>((resolve) => {
    resume = resolve;
  });
  let entered!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const prepare = prepareReservedDocumentOp(
    'stale',
    async (bytes) => {
      entered();
      await waiting;
      return rotate(bytes);
    },
    () => {},
  );
  await started;
  const next = await makeFixture('blank');
  await useDocumentStore.getState().openBytes({ name: 'new.pdf', bytes: next });
  resume();
  await expect(prepare).rejects.toThrow(PreparedDocumentConflict);
  expect(useDocumentStore.getState().file!.bytes).toEqual(next);
  expect(useHistoryStore.getState().past).toHaveLength(0);
  const retry = await prepareReservedDocumentOp('fresh', rotate, () => {});
  retry.release();
});

it('keeps an exact adopted decision after a post-adoption disposal error and never reapplies on retry', async () => {
  await open();
  const previous = useDocumentStore.getState().doc!;
  const operation = await prepareReservedDocumentOp('commit', rotate, () => {});
  vi.spyOn(previous, 'dispose').mockImplementationOnce(() => {
    throw new Error('old disposal failed');
  });
  expect(() => operation.commit()).toThrow('old disposal failed');
  expect(operation.decision()).not.toBeNull();
  expect(operation.commit()).toBe(operation.decision());
  expect(previous.isDisposed).toBe(true);
  operation.release();
  await pageActions.rotate([1], 1);
  const manual = useDocumentStore.getState();
  expect(operation.commit()).toBe(operation.decision());
  expect(useDocumentStore.getState()).toBe(manual);
  const reopened = await PdfDocument.open(manual.file!.bytes);
  expect(reopened.pageInfo(0).rotation).toBe(1);
  expect(reopened.pageInfo(1).rotation).toBe(1);
  reopened.dispose();
});

it('aborts prepared work idempotently and safely stages an attached live editor', async () => {
  await open();
  const before = useDocumentStore.getState();
  const operation = await prepareReservedDocumentOp('abort', rotate, () => {});
  operation.release();
  operation.release();
  expect(() => operation.commit()).toThrow(PreparedDocumentConflict);
  expect(useDocumentStore.getState()).toBe(before);
  expect(pdfMutationGate.reserved).toBe(false);
  await enterEditMode();
  const attached = await prepareReservedDocumentOp('attached', rotate, () => {});
  attached.commit();
  attached.release();
  await attached.afterRelease();
  expect(pdfMutationGate.reserved).toBe(false);
});

it('a prepared cleanup failure releases the gate immediately and retries only the same doomed native document', async () => {
  await open();
  const before = useDocumentStore.getState();
  const opening = vi.spyOn(PdfDocument, 'open');
  const operation = await prepareReservedDocumentOp(
    'abort cleanup',
    async (bytes) => bytes,
    () => {},
  );
  const replacement = await opening.mock.results.at(-1)!.value;
  const cleanup = vi.spyOn(replacement, 'dispose').mockImplementationOnce(() => {
    throw new Error('temporary cleanup failure');
  });
  expect(() => operation.release()).toThrow('temporary cleanup failure');
  expect(pdfMutationGate.reserved).toBe(false);
  expect(useDocumentStore.getState()).toBe(before);
  expect(() => operation.commit()).toThrow(PreparedDocumentConflict);
  expect(replacement.isDisposed).toBe(false);
  operation.release();
  expect(cleanup).toHaveBeenCalledTimes(2);
  expect(replacement.isDisposed).toBe(true);
  operation.release();
  expect(cleanup).toHaveBeenCalledTimes(2);
  expect(before.doc!.isDisposed).toBe(false);
});

it.each(['commit', 'release'])(
  'a reentrant %s observer preserves live previous documents and the gate through publication drain',
  async (action) => {
    await open();
    const before = useDocumentStore.getState();
    const operation = await prepareReservedDocumentOp('reentrant observer', rotate, () => {});
    const observed: boolean[] = [];
    subscriptions.push(
      useHistoryStore.subscribe(() => {
        const decision = operation.decision();
        if (action === 'commit') expect(operation.commit()).toBe(decision);
        else operation.release();
        observed.push(!before.doc!.isDisposed && pdfMutationGate.reserved);
      }),
    );
    subscriptions.push(
      useDocumentStore.subscribe((_, previous) => {
        observed.push(
          previous.doc === before.doc && !previous.doc!.isDisposed && pdfMutationGate.reserved,
        );
      }),
    );
    const decision = operation.commit();
    expect(decision.observerFailures).toBe(0);
    expect(observed).toEqual([true, true]);
    expect(before.doc!.isDisposed).toBe(true);
    operation.release();
    expect(pdfMutationGate.reserved).toBe(false);
  },
);
