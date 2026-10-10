// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type {
  AgentHostPort,
  AgentOutputRequest,
  AgentOutputReceipt,
  CallRequest,
  Reply,
} from '@gladoffice/platform';
import { numberedPages } from '../engine/helpers/page-tools';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { pdfMutationGate, releasePdfOutputReservation } from '@/app/document/mutation-reservation';
import { MutationReservedError } from '@/engine/mutation-reservation';
import { pageActions } from '@/app/document/pageActions';
let surface: ReturnType<typeof createPdfAgentSurface>;
afterEach(() => {
  surface?.dispose();
  releasePdfOutputReservation();
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
function receipt(request: AgentOutputRequest): AgentOutputReceipt {
  return {
    id: `receipt:${request.operationId}`,
    runId: request.runId,
    operationId: request.operationId,
    summary: 'Created unsaved PDF',
    undo: 'selective',
    kind: 'new-document',
    source: request.expected,
    output: {
      sessionId: `output:${request.operationId}`,
      sourceGeneration: 0,
      revision: 'adoption:1',
    },
  };
}
async function setup(
  publish = vi.fn<AgentHostPort['publishOutput']>(async (request) => ({
    ok: true,
    value: receipt(request),
  })),
  permissions?: () => { modify: boolean; copy: boolean },
) {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await numberedPages(4) });
  const host: AgentHostPort = {
    requestAgent: vi.fn(),
    publishOutput: publish,
    prepareOutputUndo: vi.fn<AgentHostPort['prepareOutputUndo']>(async (request) => ({
      ok: true,
      value: { reservationId: 'reservation', receiptIds: request.receiptIds },
    })),
    undoOutputs: vi.fn<AgentHostPort['undoOutputs']>(async () => ({
      ok: true,
      value: { status: 'undone', undoneReceiptIds: ['receipt:output'] },
    })),
  };
  surface = createPdfAgentSurface({ sessionId: 'pdf-output', host, permissions });
  await surface.setAccess({ generation: 1, available: true });
  const inspected = await surface.inspect({ sessionId: 'pdf-output', requestId: 'inspect' });
  if (!inspected.ok) throw new Error(inspected.message);
  const context = inspected.value;
  await surface.beginRun({
    sessionId: 'pdf-output',
    requestId: 'begin',
    runId: 'run',
    contextId: context.contextId,
    expected: context.stamp,
    policyRevision: context.manifest.policyRevision,
    accessGeneration: 1,
    attachmentIds: [],
  });
  const request: CallRequest = {
    sessionId: 'pdf-output',
    requestId: 'output',
    runId: 'run',
    operationId: 'output',
    expected: context.stamp,
    call: {
      id: 'tool',
      name: 'pdf_pages_nup',
      input: { perSheet: 2, direction: 'horizontal', separator: false },
    },
  };
  return { host, request, context };
}
it.each(['pdf_pages_nup', 'pdf_pages_split_grid'])(
  'PDF output %s publishes actual derived bytes only after acknowledgement',
  async (name) => {
    let acknowledge!: (value: Reply<AgentOutputReceipt>) => void;
    const publish = vi.fn<AgentHostPort['publishOutput']>(
      async () =>
        new Promise((resolve) => {
          acknowledge = resolve;
        }),
    );
    const { request, context } = await setup(publish);
    expect(context.manifest.tools.find((entry) => entry.tool.name === name)?.effect).toBe(
      'new-document',
    );
    request.call = {
      id: 'tool',
      name,
      input: name === 'pdf_pages_nup' ? request.call.input : { count: 2 },
    };
    const before = useDocumentStore.getState().file!.bytes.slice();
    const result = surface.execute(request);
    await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(
      await surface.queryRun({ sessionId: 'pdf-output', requestId: 'query', runId: 'run' }),
    ).toMatchObject({ ok: true, value: { receipts: [] } });
    const outputRequest = publish.mock.calls[0]![0];
    const reopened = await PdfDocument.open(outputRequest.file.bytes);
    try {
      expect(reopened.pageCount).toBe(name === 'pdf_pages_nup' ? 2 : 8);
      if (name === 'pdf_pages_nup') {
        expect(extractPageText(reopened, 0)).toContain('P01');
        expect(extractPageText(reopened, 0)).toContain('P02');
      }
    } finally {
      reopened.dispose();
    }
    acknowledge({ ok: true, value: receipt(outputRequest) });
    expect(await result).toMatchObject({ ok: true, value: { receipts: [receipt(outputRequest)] } });
    expect(useDocumentStore.getState().file!.bytes).toEqual(before);
    expect(useDocumentStore.getState().dirty).toBe(false);
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(await surface.execute({ ...request, requestId: 'retry' })).toMatchObject({ ok: true });
    expect(publish).toHaveBeenCalledTimes(1);
  },
);
it('PDF output retains cancellation-after-adoption receipts and supports provider-free output undo', async () => {
  let acknowledge!: (value: Reply<AgentOutputReceipt>) => void;
  const publish = vi.fn<AgentHostPort['publishOutput']>(
    async () =>
      new Promise((resolve) => {
        acknowledge = resolve;
      }),
  );
  const { host, request } = await setup(publish);
  const result = surface.execute(request);
  await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
  const canceled = surface.endRun({
    sessionId: 'pdf-output',
    requestId: 'stop',
    runId: 'run',
    outcome: 'canceled',
  });
  acknowledge({ ok: true, value: receipt(publish.mock.calls[0]![0]) });
  expect(await result).toMatchObject({ ok: true });
  expect(await canceled).toMatchObject({
    ok: true,
    value: { status: 'canceled', receipts: [expect.any(Object)] },
  });
  await surface.setAccess({ generation: 2, available: false });
  expect(
    await surface.undo({
      sessionId: 'pdf-output',
      requestId: 'undo',
      target: { runId: 'run' },
      expected: request.expected,
    }),
  ).toMatchObject({ ok: true, value: { status: 'undone' } });
  expect(host.undoOutputs).toHaveBeenCalledTimes(1);
  expect(
    await surface.undo({
      sessionId: 'pdf-output',
      requestId: 'undo-again',
      target: { runId: 'run' },
      expected: request.expected,
    }),
  ).toMatchObject({ ok: true, value: { status: 'already-undone' } });
});
it('PDF output reconciles a lost acknowledgement with the identical operation and preserves mixed undo atomically', async () => {
  const publish = vi.fn<AgentHostPort['publishOutput']>();
  publish.mockImplementationOnce(async () => {
    throw new Error('Lost acknowledgement');
  });
  publish.mockImplementation(async (request) => ({ ok: true, value: receipt(request) }));
  const { host, request } = await setup(publish);
  expect(await surface.execute(request)).toMatchObject({ ok: false, code: 'indeterminate' });
  expect(await surface.execute({ ...request, requestId: 'reconcile' })).toMatchObject({ ok: true });
  expect(publish.mock.calls[0]![0]).toEqual(publish.mock.calls[1]![0]);
  expect(
    await surface.execute({
      ...request,
      requestId: 'rotate',
      operationId: 'rotate',
      call: { id: 'rotate', name: 'pdf_pages_rotate', input: { pages: [1], quarterTurns: 1 } },
    }),
  ).toMatchObject({ ok: true });
  await surface.endRun({
    sessionId: 'pdf-output',
    requestId: 'end',
    runId: 'run',
    outcome: 'finished',
  });
  const state = await surface.inspect({ sessionId: 'pdf-output', requestId: 'after' });
  if (!state.ok) throw new Error(state.message);
  const before = useDocumentStore.getState().file!.bytes.slice();
  expect(
    await surface.undo({
      sessionId: 'pdf-output',
      requestId: 'undo',
      target: { runId: 'run' },
      expected: state.value.stamp,
    }),
  ).toMatchObject({ ok: true, value: { status: 'conflict' } });
  expect(host.prepareOutputUndo).not.toHaveBeenCalled();
  expect(useDocumentStore.getState().file!.bytes).toEqual(before);
});
it('PDF output undo rechecks source changes after host preparation without committing outputs', async () => {
  const { host, request } = await setup();
  await surface.execute(request);
  await surface.endRun({
    sessionId: 'pdf-output',
    requestId: 'end',
    runId: 'run',
    outcome: 'finished',
  });
  vi.mocked(host.prepareOutputUndo).mockImplementationOnce(async (request) => {
    await pageActions.rotate([1], 1);
    return { ok: true, value: { reservationId: 'reservation', receiptIds: request.receiptIds } };
  });
  expect(
    await surface.undo({
      sessionId: 'pdf-output',
      requestId: 'undo',
      target: { runId: 'run' },
      expected: request.expected,
    }),
  ).toMatchObject({ ok: false, code: 'stale' });
  expect(host.undoOutputs).not.toHaveBeenCalled();
});

it('PDF output marks malformed acknowledgements indeterminate and blocks later edits', async () => {
  const publish = vi.fn<AgentHostPort['publishOutput']>(async (request) => ({
    ok: true,
    value: { ...receipt(request), operationId: 'foreign' },
  }));
  const { request } = await setup(publish);
  const before = useDocumentStore.getState().file;
  expect(await surface.execute(request)).toMatchObject({ ok: false, code: 'indeterminate' });
  expect(
    await surface.execute({
      ...request,
      operationId: 'rotate',
      requestId: 'rotate',
      call: { id: 'rotate', name: 'pdf_pages_rotate', input: { pages: [1], quarterTurns: 1 } },
    }),
  ).toMatchObject({ ok: false, code: 'indeterminate' });
  expect(
    await surface.endRun({
      sessionId: 'pdf-output',
      requestId: 'end',
      runId: 'run',
      outcome: 'finished',
    }),
  ).toMatchObject({ ok: false, code: 'indeterminate' });
  expect(useDocumentStore.getState().file).toBe(before);
  expect(useHistoryStore.getState().past).toHaveLength(0);
});
it('PDF output endRun reconciles lost acknowledgements without blocking raw host ledger reads', async () => {
  const publish = vi.fn<AgentHostPort['publishOutput']>();
  publish.mockImplementationOnce(async () => {
    throw new Error('Lost reply');
  });
  publish.mockImplementation(async (request) => ({ ok: true, value: receipt(request) }));
  const { request } = await setup(publish);
  expect(await surface.execute(request)).toMatchObject({ ok: false, code: 'indeterminate' });
  expect(
    await surface.queryRun({ sessionId: 'pdf-output', requestId: 'query', runId: 'run' }),
  ).toMatchObject({ ok: false, code: 'indeterminate' });
  expect(
    await surface.endRun({
      sessionId: 'pdf-output',
      requestId: 'end',
      runId: 'run',
      outcome: 'canceled',
    }),
  ).toMatchObject({
    ok: true,
    value: { status: 'canceled', receipts: [expect.objectContaining({ kind: 'new-document' })] },
  });
  expect(publish.mock.calls[0]![0]).toEqual(publish.mock.calls[1]![0]);
});
it('PDF output propagates host conflicts without inventing a receipt or source change', async () => {
  const publish = vi.fn<AgentHostPort['publishOutput']>(async () => ({
    ok: false,
    code: 'stale',
    message: 'Source changed before adoption',
  }));
  const { request } = await setup(publish);
  const before = useDocumentStore.getState().file;
  expect(await surface.execute(request)).toMatchObject({ ok: false, code: 'stale' });
  expect(
    await surface.queryRun({ sessionId: 'pdf-output', requestId: 'query', runId: 'run' }),
  ).toMatchObject({ ok: true, value: { receipts: [] } });
  expect(useDocumentStore.getState().file).toBe(before);
});

it('PDF output integrates with the real guarded host and atomically undoes two unchanged outputs', async () => {
  const { createAgentOutputHost } = await import('../../../web/src/agent-output-host');
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await numberedPages(4) });
  const host: AgentHostPort = {
    requestAgent: (request) => binding.host.requestAgent(request),
    publishOutput: (request) => binding.host.publishOutput(request),
    prepareOutputUndo: (request) => binding.host.prepareOutputUndo(request),
    undoOutputs: (request) => binding.host.undoOutputs(request),
  };
  surface = createPdfAgentSurface({ sessionId: 'real-host', host });
  const targets: {
    file: import('@gladoffice/platform').OfficeFile;
    closed: boolean;
    edited: boolean;
  }[] = [];
  const binding = createAgentOutputHost({
    sessionId: 'real-host',
    surface,
    access: () => ({ generation: 1, available: true }),
    sourceEpoch: () => useDocumentStore.getState().revision,
    alive: () => true,
    launch: vi.fn(),
    commitOutputs: (outputs) => {
      outputs.forEach((output) => output.discard());
      return true;
    },
    adopt: (file) => {
      const target = { file, closed: false, edited: false };
      targets.push(target);
      return {
        stamp: {
          sessionId: `host-output-${targets.length}`,
          sourceGeneration: 0,
          revision: 'adoption',
        },
        unchanged: () => !target.closed && !target.edited,
        discard: () => {
          target.closed = true;
        },
      };
    },
  });
  const source = binding.surface;
  await source.setAccess({ generation: 1, available: true });
  const context = await source.inspect({ requestId: 'inspect', sessionId: 'real-host' });
  if (!context.ok) throw new Error(context.message);
  await source.beginRun({
    requestId: 'begin',
    sessionId: 'real-host',
    runId: 'run',
    contextId: context.value.contextId,
    expected: context.value.stamp,
    policyRevision: context.value.manifest.policyRevision,
    accessGeneration: 1,
    attachmentIds: [],
  });
  const request: CallRequest = {
    requestId: 'out1',
    sessionId: 'real-host',
    runId: 'run',
    operationId: 'out1',
    expected: context.value.stamp,
    call: {
      id: 'out1',
      name: 'pdf_pages_nup',
      input: { perSheet: 2, direction: 'horizontal', separator: false },
    },
  };
  const actual = await source.execute(request);
  expect(actual, JSON.stringify(actual)).toMatchObject({
    ok: true,
    value: { receipts: [expect.objectContaining({ kind: 'new-document' })] },
  });
  expect(await source.execute({ ...request, requestId: 'retry' })).toMatchObject({ ok: true });
  expect(targets).toHaveLength(1);
  expect(
    await source.execute({ ...request, requestId: 'out2', operationId: 'out2' }),
  ).toMatchObject({ ok: true });
  await source.endRun({
    requestId: 'end',
    sessionId: 'real-host',
    runId: 'run',
    outcome: 'finished',
  });
  expect(targets).toHaveLength(2);
  for (const target of targets) {
    const doc = await PdfDocument.open(target.file.bytes);
    try {
      expect(doc.pageCount).toBe(2);
      expect(extractPageText(doc, 0)).toContain('P01');
    } finally {
      doc.dispose();
    }
  }
  targets[1]!.edited = true;
  const undo = {
    requestId: 'undo',
    sessionId: 'real-host',
    target: { runId: 'run' },
    expected: context.value.stamp,
  };
  expect(await source.undo(undo)).toMatchObject({ ok: false, code: 'conflict' });
  expect(targets.map((target) => target.closed)).toEqual([false, false]);
  targets[1]!.edited = false;
  expect(await source.undo({ ...undo, requestId: 'undo2' })).toMatchObject({
    ok: true,
    value: { status: 'undone', undoneReceiptIds: expect.any(Array) },
  });
  expect(targets.map((target) => target.closed)).toEqual([true, true]);
  binding.dispose();
});

it('PDF output undo retains the exact reservation and commit after an inner lost acknowledgement', async () => {
  const { host, request } = await setup();
  await surface.execute(request);
  await surface.endRun({
    sessionId: 'pdf-output',
    requestId: 'end',
    runId: 'run',
    outcome: 'finished',
  });
  const discard = vi.mocked(host.undoOutputs);
  discard.mockImplementationOnce(async () => {
    throw new Error('Discard committed, response lost');
  });
  const undo = {
    sessionId: 'pdf-output',
    requestId: 'undo-lost',
    target: { runId: 'run' },
    expected: request.expected,
  };
  expect(await surface.undo(undo)).toMatchObject({ ok: false, code: 'indeterminate' });
  expect(await surface.reconcileUndo({ ...undo, requestId: 'unknown' })).toMatchObject({
    ok: false,
    code: 'invalid',
  });
  expect(await surface.reconcileUndo({ ...undo, target: { receiptId: 'foreign' } })).toMatchObject({
    ok: false,
    code: 'invalid',
  });
  expect(await surface.reconcileUndo(undo)).toMatchObject({
    ok: true,
    value: { status: 'undone' },
  });
  expect(host.prepareOutputUndo).toHaveBeenCalledTimes(1);
  expect(discard).toHaveBeenCalledTimes(2);
  expect(discard.mock.calls[0]![0]).toEqual(discard.mock.calls[1]![0]);
});

it('PDF real host refuses copy-permission drift after its asynchronous run query', async () => {
  const { createAgentOutputHost } = await import('../../../web/src/agent-output-host');
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await numberedPages(2) });
  const permission = { modify: true, copy: true };
  const host: AgentHostPort = {
    requestAgent: (request) => binding.host.requestAgent(request),
    publishOutput: (request) => binding.host.publishOutput(request),
    prepareOutputUndo: (request) => binding.host.prepareOutputUndo(request),
    undoOutputs: (request) => binding.host.undoOutputs(request),
  };
  surface = createPdfAgentSurface({
    sessionId: 'permission-host',
    host,
    permissions: () => permission,
  });
  const adopt = vi.fn(() => {
    throw new Error('Revoked copy permission cannot publish');
  });
  const binding = createAgentOutputHost({
    sessionId: 'permission-host',
    surface,
    access: () => ({ generation: 1, available: true }),
    sourceEpoch: () => useDocumentStore.getState().revision,
    alive: () => true,
    launch: vi.fn(),
    adopt,
  });
  await binding.surface.setAccess({ generation: 1, available: true });
  const context = await binding.surface.inspect({
    sessionId: 'permission-host',
    requestId: 'inspect',
  });
  if (!context.ok) throw new Error(context.message);
  await binding.surface.beginRun({
    sessionId: 'permission-host',
    requestId: 'begin',
    runId: 'run',
    contextId: context.value.contextId,
    expected: context.value.stamp,
    policyRevision: context.value.manifest.policyRevision,
    accessGeneration: 1,
    attachmentIds: [],
  });
  const query = surface.queryRun;
  vi.spyOn(surface, 'queryRun').mockImplementationOnce(async (request) => {
    const reply = await query(request);
    permission.copy = false;
    return reply;
  });
  const before = useDocumentStore.getState().file;
  expect(
    await binding.surface.execute({
      sessionId: 'permission-host',
      requestId: 'nup',
      runId: 'run',
      operationId: 'nup',
      expected: context.value.stamp,
      call: {
        id: 'nup',
        name: 'pdf_pages_nup',
        input: { perSheet: 2, direction: 'horizontal', separator: false },
      },
    }),
  ).toMatchObject({ ok: false, code: 'forbidden' });
  expect(adopt).not.toHaveBeenCalled();
  expect(useDocumentStore.getState().file).toBe(before);
  expect(useDocumentStore.getState().dirty).toBe(false);
  binding.dispose();
});

async function mixedRun(permissions?: () => { modify: boolean; copy: boolean }) {
  const context = await setup(undefined, permissions);
  const rotated = await surface.execute({
    ...context.request,
    requestId: 'rotate',
    operationId: 'rotation',
    call: { id: 'rotate-tool', name: 'pdf_pages_rotate', input: { pages: [1], quarterTurns: 1 } },
  });
  if (!rotated.ok) throw new Error(rotated.message);
  context.request.expected = rotated.value.current;
  expect((await surface.execute(context.request)).ok).toBe(true);
  await surface.endRun({
    sessionId: 'pdf-output',
    requestId: 'end',
    runId: 'run',
    outcome: 'finished',
  });
  await pageActions.rotate([1], 1);
  const inspected = await surface.inspect({ sessionId: 'pdf-output', requestId: 'undo-inspect' });
  if (!inspected.ok) throw new Error(inspected.message);
  const undo = {
    sessionId: 'pdf-output',
    requestId: 'mixed-undo',
    target: { runId: 'run' },
    expected: inspected.value.stamp,
  };
  return { ...context, undo };
}

it.each(['prepare', 'commit', 'finalize'])(
  'mixed PDF undo retains exact strong identities after a lost %s acknowledgement',
  async (lost) => {
    const { host, undo } = await mixedRun();
    let lostOnce = false;
    let removed = false;
    host.reserveOutputUndo = vi.fn<NonNullable<AgentHostPort['reserveOutputUndo']>>(
      async (request) => {
        expect(pdfMutationGate.reserved).toBe(true);
        if (lost === 'prepare' && !lostOnce) {
          lostOnce = true;
          throw new Error('lost preparation reply');
        }
        return {
          ok: true,
          value: {
            reservationId: 'strong-reservation',
            receiptIds: request.receiptIds,
            locked: true,
          },
        };
      },
    );
    host.undoOutputs = vi.fn<AgentHostPort['undoOutputs']>(async () => {
      expect(useDocumentStore.getState().doc!.pageInfo(0).rotation).toBe(0);
      removed = true;
      if (lost === 'commit' && !lostOnce) {
        lostOnce = true;
        throw new Error('lost commit reply');
      }
      return { ok: true, value: { status: 'undone', undoneReceiptIds: ['receipt:output'] } };
    });
    host.releaseOutputUndo = vi.fn<NonNullable<AgentHostPort['releaseOutputUndo']>>(async () => {
      expect(pdfMutationGate.reserved).toBe(false);
      if (lost === 'finalize' && !lostOnce) {
        lostOnce = true;
        throw new Error('lost finalize reply');
      }
      return { ok: true, value: false };
    });
    expect(await surface.undo(undo)).toMatchObject({ ok: false, code: 'indeterminate' });
    if (lost !== 'finalize')
      await expect(pageActions.rotate([0], 1)).rejects.toThrow(MutationReservedError);
    expect(await surface.reconcileUndo(undo)).toMatchObject({
      ok: true,
      value: { status: 'undone' },
    });
    expect(removed).toBe(true);
    expect(pdfMutationGate.reserved).toBe(false);
    const prepares = vi.mocked(host.reserveOutputUndo!).mock.calls;
    if (prepares.length > 1) expect(prepares[1]).toEqual(prepares[0]);
    const commits = vi.mocked(host.undoOutputs).mock.calls;
    if (commits.length > 1) expect(commits[1]).toEqual(commits[0]);
    const finalizes = vi.mocked(host.releaseOutputUndo!).mock.calls;
    if (finalizes.length > 1) expect(finalizes[1]).toEqual(finalizes[0]);
    const reopened = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
    expect(reopened.pageInfo(0).rotation).toBe(0);
    expect(reopened.pageInfo(1).rotation).toBe(1);
    expect(extractPageText(reopened, 0)).toContain('P01');
    reopened.dispose();
    const after = useDocumentStore.getState();
    expect(await surface.undo(undo)).toMatchObject({ ok: true });
    expect(useDocumentStore.getState()).toBe(after);
  },
);

it('mixed PDF undo aborts on disposal and retries failed native cleanup without stranding the source gate', async () => {
  const { host, undo } = await mixedRun();
  const before = useDocumentStore.getState();
  let respond!: (
    reply: Awaited<ReturnType<NonNullable<AgentHostPort['reserveOutputUndo']>>>,
  ) => void;
  host.reserveOutputUndo = vi.fn<NonNullable<AgentHostPort['reserveOutputUndo']>>(
    () =>
      new Promise((resolve) => {
        respond = resolve;
      }),
  );
  host.releaseOutputUndo = vi.fn<NonNullable<AgentHostPort['releaseOutputUndo']>>(async () => ({
    ok: true,
    value: true,
  }));
  const opening = vi.spyOn(PdfDocument, 'open');
  const pending = surface.undo(undo);
  await vi.waitFor(() => expect(host.reserveOutputUndo).toHaveBeenCalledOnce());
  const replacement = await opening.mock.results.at(-1)!.value;
  const cleanup = vi.spyOn(replacement, 'dispose').mockImplementationOnce(() => {
    throw new Error('cleanup interrupted');
  });
  // Authoritative disposal cancels without requiring a gated source close first.
  expect(() => surface.dispose()).not.toThrow();
  expect(pdfMutationGate.reserved).toBe(false);
  useDocumentStore.getState().close();
  respond({
    ok: true,
    value: { reservationId: 'abort-reservation', receiptIds: ['receipt:output'], locked: true },
  });
  expect(await pending).toMatchObject({ ok: false, code: 'aborted' });
  expect(host.undoOutputs).not.toHaveBeenCalled();
  expect(host.releaseOutputUndo).toHaveBeenCalledOnce();
  expect(cleanup).toHaveBeenCalledTimes(2);
  expect(replacement.isDisposed).toBe(true);
  expect(before.doc!.isDisposed).toBe(true);
  expect(useDocumentStore.getState().doc).toBeNull();
});

it('mixed undo checks permission again after strong host acquisition and aborts without source adoption', async () => {
  let allowed = true;
  const { host, undo } = await mixedRun(() => ({ modify: allowed, copy: true }));
  const before = useDocumentStore.getState();
  const history = useHistoryStore.getState();
  host.reserveOutputUndo = vi.fn<NonNullable<AgentHostPort['reserveOutputUndo']>>(
    async (request) => {
      allowed = false;
      return {
        ok: true,
        value: {
          reservationId: 'permission-reservation',
          receiptIds: request.receiptIds,
          locked: true,
        },
      };
    },
  );
  host.releaseOutputUndo = vi.fn<NonNullable<AgentHostPort['releaseOutputUndo']>>(async () => {
    expect(pdfMutationGate.reserved).toBe(false);
    return { ok: true, value: true };
  });
  expect(await surface.undo(undo)).toMatchObject({ ok: false, code: 'forbidden' });
  expect(useDocumentStore.getState()).toBe(before);
  expect(useHistoryStore.getState()).toBe(history);
  expect(host.undoOutputs).not.toHaveBeenCalled();
  expect(host.releaseOutputUndo).toHaveBeenCalledOnce();
});

it('a definite strong reservation conflict changes nothing and a new intentional request stages a fresh inverse', async () => {
  const { host, undo } = await mixedRun();
  const before = useDocumentStore.getState();
  let conflict = true;
  host.reserveOutputUndo = vi.fn<NonNullable<AgentHostPort['reserveOutputUndo']>>(
    async (request) =>
      conflict
        ? { ok: false, code: 'conflict', message: 'Output changed' }
        : {
            ok: true,
            value: {
              reservationId: 'retry-reservation',
              receiptIds: request.receiptIds,
              locked: true,
            },
          },
  );
  host.releaseOutputUndo = vi.fn<NonNullable<AgentHostPort['releaseOutputUndo']>>(async () => ({
    ok: true,
    value: false,
  }));
  expect(await surface.undo(undo)).toMatchObject({ ok: false, code: 'conflict' });
  expect(useDocumentStore.getState()).toBe(before);
  expect(pdfMutationGate.reserved).toBe(false);
  conflict = false;
  expect(await surface.undo({ ...undo, requestId: 'new-intent' })).toMatchObject({
    ok: true,
    value: { status: 'undone' },
  });
  expect(vi.mocked(host.reserveOutputUndo!).mock.calls[1]![0].requestId).not.toBe(
    vi.mocked(host.reserveOutputUndo!).mock.calls[0]![0].requestId,
  );
  expect(useDocumentStore.getState().doc!.pageInfo(0).rotation).toBe(0);
});
