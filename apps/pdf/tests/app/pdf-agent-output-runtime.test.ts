// SPDX-License-Identifier: Apache-2.0
import { MessageChannel } from 'node:worker_threads';
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { AgentHostPort } from '@gladoffice/platform';
import { numberedPages } from '../engine/helpers/page-tools';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { pdfMutationGate, releasePdfOutputReservation } from '@/app/document/mutation-reservation';
import {
  currentDocumentBytes,
  editorStore,
  enterEditMode,
  isEditorAttached,
} from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { pageActions } from '@/app/document/pageActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { createAgentOutputHost } from '../../../web/src/agent-output-host';
import {
  createAgentRpcClient,
  createAgentRpcServer,
} from '../../../../packages/platform/src/agent-rpc';
import { createAgentSession } from '../../../../packages/ai-web/src/agent-session';
import {
  forgetConfiguration,
  getAgentAccess,
  setConfiguration,
} from '../../../../packages/ai-web/src/settings';
vi.mock('@gladoffice/agent-core', () => import('../../../../packages/agent-core/src/index'));
const store = vi.hoisted(() => ({
  get: vi.fn(async () => null),
  set: vi.fn(async () => undefined),
}));
vi.mock('@gladoffice/platform', async () => ({
  copyOfficeFile: (await import('../../../../packages/platform/src/platform')).copyOfficeFile,
  platform: { settings: store },
}));
vi.mock('@/platform', () => ({
  PDF_FILTER: { name: 'PDF', extensions: ['pdf'] },
  getPlatform: vi.fn(() => {
    throw new Error('Unexpected file lifecycle');
  }),
}));
afterEach(async () => {
  releasePdfOutputReservation();
  useDocumentStore.getState().close();
  await forgetConfiguration();
  vi.clearAllMocks();
});
it('PDF shared runtime reconciles a lost inner host undo acknowledgement over a real MessageChannel', async () => {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await numberedPages(2) });
  const before = useDocumentStore.getState().file!.bytes.slice();
  let loseReply = true;
  const commitRequests: unknown[] = [];
  const host: AgentHostPort = {
    requestAgent: (request) => binding.host.requestAgent(request),
    publishOutput: (request) => binding.host.publishOutput(request),
    prepareOutputUndo: (request) => binding.host.prepareOutputUndo(request),
    undoOutputs: async (request) => {
      commitRequests.push(structuredClone(request));
      const result = await binding.host.undoOutputs(request);
      if (result.ok && result.value.status === 'undone' && loseReply) {
        loseReply = false;
        throw new Error('Inner host reply was lost after actual discard');
      }
      return result;
    },
  };
  const raw = createPdfAgentSurface({ sessionId: 'runtime-output', host });
  const targets: { bytes: Uint8Array; closed: boolean }[] = [];
  const binding = createAgentOutputHost({
    sessionId: 'runtime-output',
    surface: raw,
    access: getAgentAccess,
    alive: () => true,
    sourceEpoch: () => useDocumentStore.getState().revision,
    launch: vi.fn(),
    adopt: (file) => {
      const target = { bytes: file.bytes, closed: false };
      targets.push(target);
      return {
        stamp: { sessionId: `output-${targets.length}`, sourceGeneration: 0, revision: 'adopted' },
        unchanged: () => !target.closed,
        discard: () => {
          target.closed = true;
        },
      };
    },
  });
  const { port1, port2 } = new MessageChannel();
  const server = createAgentRpcServer({
    sessionId: 'runtime-output',
    surface: () => binding.surface,
    send: (message) => port2.postMessage(message),
  });
  const client = createAgentRpcClient({
    sessionId: 'runtime-output',
    send: (message) => port1.postMessage(message),
    timeoutMs: 2000,
  });
  port1.on('message', (message) => client.receive(message));
  port2.on('message', (message) => server.receive(message));
  let calls = 0;
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    calls++;
    return new Response(
      JSON.stringify({
        choices: [
          {
            message:
              calls === 1
                ? {
                    content: '',
                    tool_calls: [
                      {
                        id: 'nup',
                        function: {
                          name: 'pdf_pages_nup',
                          arguments: JSON.stringify({
                            perSheet: 2,
                            direction: 'horizontal',
                            separator: false,
                          }),
                        },
                      },
                    ],
                  }
                : { content: 'Created an unsaved PDF.' },
            finish_reason: calls === 1 ? 'tool_calls' : 'stop',
          },
        ],
      }),
    );
  });
  const agent = createAgentSession({ sessionId: 'runtime-output', surface: client.surface, fetch });
  try {
    await setConfiguration({
      provider: 'openai',
      model: 'mock',
      apiKey: 'KEY_SENTINEL',
      remember: false,
    });
    const result = await agent.send({ text: 'Create a two-up unsaved PDF.' });
    expect(result.outcome, JSON.stringify(result)).toBe('finished');
    expect(result.receipts).toHaveLength(1);
    expect(targets).toHaveLength(1);
    const saved = await PdfDocument.open(targets[0]!.bytes);
    try {
      expect(saved.pageCount).toBe(1);
      expect(extractPageText(saved, 0)).toContain('P01');
      expect(extractPageText(saved, 0)).toContain('P02');
    } finally {
      saved.dispose();
    }
    expect(await agent.undo({ runId: result.runId })).toMatchObject({
      ok: false,
      code: 'indeterminate',
    });
    expect(agent.snapshot.status).toBe('indeterminate');
    expect(targets[0]!.closed).toBe(true);
    await agent.reconcile();
    expect(agent.snapshot.status).toBe('idle');
    expect(agent.snapshot.undoneReceiptIds).toEqual([result.receipts[0]!.id]);
    expect(commitRequests).toHaveLength(2);
    expect(commitRequests[0]).toEqual(commitRequests[1]);
    expect(useDocumentStore.getState().file!.bytes).toEqual(before);
    expect(useDocumentStore.getState().dirty).toBe(false);
    expect(JSON.stringify(agent.snapshot)).not.toContain('KEY_SENTINEL');
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    await agent.dispose();
    server.dispose();
    client.dispose();
    port1.close();
    port2.close();
    binding.dispose();
    raw.dispose();
  }
});

it('PDF shared runtime atomically undoes a mixed source/output run and reconciles lost host commit acknowledgement', async () => {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await numberedPages(2) });
  let sourceBarrier = false;
  let loseReply = true;
  const commitRequests: unknown[] = [];
  const host: AgentHostPort = {
    requestAgent: (request) => binding.host.requestAgent(request),
    publishOutput: (request) => binding.host.publishOutput(request),
    prepareOutputUndo: (request) => binding.host.prepareOutputUndo(request),
    reserveOutputUndo: (request) => binding.host.reserveOutputUndo!(request),
    releaseOutputUndo: (request) => binding.host.releaseOutputUndo!(request),
    undoOutputs: async (request) => {
      commitRequests.push(structuredClone(request));
      const result = await binding.host.undoOutputs(request);
      if (result.ok && result.value.status === 'undone' && loseReply) {
        loseReply = false;
        throw new Error('Inner host reply was lost after actual discard');
      }
      return result;
    },
  };
  const raw = createPdfAgentSurface({ sessionId: 'runtime-output', host });
  const targets: { bytes: Uint8Array; closed: boolean }[] = [];
  const binding = createAgentOutputHost({
    sessionId: 'runtime-output',
    surface: raw,
    access: getAgentAccess,
    alive: () => true,
    sourceEpoch: () => useDocumentStore.getState().revision,
    launch: vi.fn(),
    reserveSource: () => {
      sourceBarrier = true;
      return {
        ok: true,
        value: {
          release() {
            sourceBarrier = false;
          },
        },
      };
    },
    commitOutputs: (outputs) => {
      outputs.forEach((output) => output.discard());
      return true;
    },
    adopt: (file) => {
      const target = { bytes: file.bytes, closed: false };
      targets.push(target);
      return {
        stamp: { sessionId: `output-${targets.length}`, sourceGeneration: 0, revision: 'adopted' },
        unchanged: () => !target.closed,
        reserve: async () => ({ ok: true, value: { release() {} } }),
        discard: () => {
          target.closed = true;
        },
      };
    },
  });
  const { port1, port2 } = new MessageChannel();
  const server = createAgentRpcServer({
    sessionId: 'runtime-output',
    surface: () => binding.surface,
    send: (message) => port2.postMessage(message),
  });
  const client = createAgentRpcClient({
    sessionId: 'runtime-output',
    send: (message) => port1.postMessage(message),
    timeoutMs: 2000,
  });
  port1.on('message', (message) => client.receive(message));
  port2.on('message', (message) => server.receive(message));
  let calls = 0;
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    calls++;
    return new Response(
      JSON.stringify({
        choices: [
          {
            message:
              calls === 1
                ? {
                    content: '',
                    tool_calls: [
                      {
                        id: 'rotate',
                        function: {
                          name: 'pdf_pages_rotate',
                          arguments: JSON.stringify({ pages: [1], quarterTurns: 1 }),
                        },
                      },
                      {
                        id: 'nup',
                        function: {
                          name: 'pdf_pages_nup',
                          arguments: JSON.stringify({
                            perSheet: 2,
                            direction: 'horizontal',
                            separator: false,
                          }),
                        },
                      },
                    ],
                  }
                : { content: 'Created an unsaved PDF.' },
            finish_reason: calls === 1 ? 'tool_calls' : 'stop',
          },
        ],
      }),
    );
  });
  const agent = createAgentSession({ sessionId: 'runtime-output', surface: client.surface, fetch });
  try {
    await setConfiguration({
      provider: 'openai',
      model: 'mock',
      apiKey: 'KEY_SENTINEL',
      remember: false,
    });
    const result = await agent.send({ text: 'Create a two-up unsaved PDF.' });
    expect(result.outcome, JSON.stringify(result)).toBe('finished');
    expect(result.receipts).toHaveLength(2);
    expect(targets).toHaveLength(1);
    const saved = await PdfDocument.open(targets[0]!.bytes);
    try {
      expect(saved.pageCount).toBe(1);
      expect(extractPageText(saved, 0)).toContain('P01');
      expect(extractPageText(saved, 0)).toContain('P02');
    } finally {
      saved.dispose();
    }
    await pageActions.rotate([1], 1);
    await enterEditMode();
    const text = readPage(editorStore, 0).runs.find((run) => run.text.includes('P01'))!;
    editorStore.dispatch(
      new EditTextCommand({ pageIndex: 0, runId: text.id, nextText: 'Manual P01' }),
    );
    expect(await agent.undo({ runId: result.runId })).toMatchObject({
      ok: false,
      code: 'indeterminate',
    });
    expect(agent.snapshot.status).toBe('indeterminate');
    expect(sourceBarrier).toBe(true);
    expect(pdfMutationGate.reserved).toBe(true);
    expect(targets[0]!.closed).toBe(true);
    await agent.reconcile();
    expect(agent.snapshot.status).toBe('idle');
    expect(agent.snapshot.undoneReceiptIds).toEqual(result.receipts.map((receipt) => receipt.id));
    expect(sourceBarrier).toBe(false);
    expect(pdfMutationGate.reserved).toBe(false);
    expect(commitRequests).toHaveLength(2);
    expect(commitRequests[0]).toEqual(commitRequests[1]);
    expect(isEditorAttached()).toBe(true);
    const reopened = await PdfDocument.open((await currentDocumentBytes())!);
    expect(extractPageText(reopened, 0)).toContain('Manual P01');
    expect(reopened.pageInfo(0).rotation).toBe(0);
    expect(reopened.pageInfo(1).rotation).toBe(1);
    reopened.dispose();
    expect(useDocumentStore.getState().dirty).toBe(true);
    expect(JSON.stringify(agent.snapshot)).not.toContain('KEY_SENTINEL');
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    await agent.dispose();
    server.dispose();
    client.dispose();
    port1.close();
    port2.close();
    binding.dispose();
    raw.dispose();
  }
});
