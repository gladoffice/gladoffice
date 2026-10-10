// SPDX-License-Identifier: Apache-2.0
import { mount, tick } from 'svelte'
import type {
  AgentContext,
  AgentReceipt,
  AgentSurface,
  DocumentStamp,
  RunState,
} from '@gladoffice/platform'
import { createAgentSession } from '../../src/agent-session'
import { createAgentPanelModel } from '../../src/agent-panel'
import type {
  AgentPanelEditQueuePort,
  AgentPanelEditQueueSnapshot,
} from '../../src/agent-panel-queue'
import { agentPanelEnglish } from '../../src/agent-panel-strings'
import { agentPanelQueueEnglish } from '../../src/agent-panel-queue-strings'
import { loadAgentPanelStrings, loadAgentPanelQueueStrings } from '../../src/agent-panel-locale'
import { setConfiguration } from '../../src/settings'
import PanelHost from './PanelHost.svelte'
import '../../../ui/src/tokens.css'

let fetchCount = 0
let revision = 1
let currentRun: RunState | null = null
const stamp = (): DocumentStamp => ({
  sessionId: 'browser-panel',
  sourceGeneration: 1,
  revision: `r${revision}`,
})
const context = (selectionId?: string): AgentContext => ({
  contextId: 'context',
  stamp: stamp(),
  document: 'Local fixture',
  selection: selectionId ? { id: selectionId, summary: 'Frozen selection' } : null,
  manifest: {
    version: 1,
    domain: 'pdf',
    policyRevision: 1,
    catalogRevision: 'host',
    systemPrompt: 'Test host',
    tools: [
      {
        tool: {
          name: 'append',
          description: 'Append text',
          inputSchema: { type: 'object', properties: {} },
        },
        effect: 'source-edit',
        undo: 'tail-only',
      },
    ],
  },
})
const surface: AgentSurface = {
  async inspect(request) {
    return { ok: true, value: context(request.selectionId) }
  },
  async setAccess() {
    return { ok: true, value: currentRun ? [structuredClone(currentRun)] : [] }
  },
  async beginRun(request) {
    currentRun = { runId: request.runId, status: 'active', current: stamp(), receipts: [] }
    return { ok: true, value: structuredClone(currentRun) }
  },
  async execute(request) {
    const before = stamp()
    revision++
    const receipt: AgentReceipt = {
      id: `receipt-${revision}`,
      runId: request.runId,
      operationId: request.operationId,
      kind: 'source-edit',
      before,
      after: stamp(),
      summary: 'A confirmed local change with a long receipt description for narrow layouts',
      undo: 'tail-only',
    }
    currentRun!.receipts.push(receipt)
    currentRun!.current = stamp()
    return {
      ok: true,
      value: {
        current: stamp(),
        receipts: [receipt],
        execution: { output: 'Local test edit completed', summary: receipt.summary, mutated: true },
      },
    }
  },
  async endRun(request) {
    currentRun!.status = request.outcome
    return { ok: true, value: structuredClone(currentRun!) }
  },
  async queryRun() {
    return { ok: true, value: structuredClone(currentRun!) }
  },
  async undo(request) {
    revision++
    return {
      ok: true,
      value: {
        status: 'undone',
        current: stamp(),
        undoneReceiptIds:
          'receiptId' in request.target
            ? [request.target.receiptId]
            : currentRun!.receipts.map((receipt) => receipt.id),
      },
    }
  },
}
const fetchMock: typeof fetch = async () => {
  fetchCount++
  const tool = fetchCount === 1
  return new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: tool ? '' : 'Completed through the real runtime with a mocked provider.',
            ...(tool
              ? { tool_calls: [{ id: 'call-1', function: { name: 'append', arguments: '{}' } }] }
              : {}),
          },
          finish_reason: tool ? 'tool_calls' : 'stop',
        },
      ],
    }),
  )
}
await setConfiguration({
  provider: 'openai',
  apiKey: 'MOCK_PANEL_ONLY',
  model: 'test',
  remember: false,
})
const session = createAgentSession({ surface, sessionId: 'browser-panel', fetch: fetchMock })
let queueSnapshot: AgentPanelEditQueueSnapshot = {
  items: [
    {
      id: 'top',
      summary: 'Top queued passage with a long description',
      instruction: 'Keep the first instruction for the top paragraph',
      live: true,
    },
    {
      id: 'bottom',
      summary: 'Bottom queued passage',
      instruction: 'Keep the second instruction for the bottom paragraph',
      live: true,
    },
    {
      id: 'orphan',
      summary: 'Captured label for a missing paragraph',
      instruction: 'Do not apply this orphaned instruction',
      live: false,
    },
  ],
  maxItems: 20,
  maxInstructionLength: 500,
}
const queueListeners = new Set<(snapshot: AgentPanelEditQueueSnapshot) => void>()
const notifyQueue = () => {
  for (const listener of queueListeners) listener(queueSnapshot)
}
const queuePort: AgentPanelEditQueuePort = {
  get snapshot() {
    return queueSnapshot
  },
  subscribe(listener) {
    queueListeners.add(listener)
    listener(queueSnapshot)
    return () => {
      queueListeners.delete(listener)
    }
  },
  locate() {},
  editInstruction(id, instruction) {
    queueSnapshot = {
      ...queueSnapshot,
      items: queueSnapshot.items.map((item) => (item.id === id ? { ...item, instruction } : item)),
    }
    notifyQueue()
  },
  remove(id) {
    queueSnapshot = {
      ...queueSnapshot,
      items: queueSnapshot.items.filter((item) => item.id !== id),
    }
    notifyQueue()
  },
  clear() {
    queueSnapshot = { ...queueSnapshot, items: [] }
    notifyQueue()
  },
  async prepareBatch() {
    return {
      id: 'batch',
      selectionId: 'frozen-batch',
      instruction: 'BOTTOM FIRST, TOP SECOND',
      displayText: 'Ordered queue: top passage, bottom passage',
      itemIds: queueSnapshot.items.map((item) => item.id),
    }
  },
  consume() {
    queueSnapshot = { ...queueSnapshot, items: [] }
    notifyQueue()
  },
  releaseBatch() {},
}
const model = createAgentPanelModel(session, {
  editQueue: { port: queuePort, confirmClear: async () => false },
  prepareAttachments: async (files) => files.map((file) => ({ id: file.name, name: file.name })),
})
model.enqueue({
  id: 'scope',
  selectionId: 'saved-selection',
  summary:
    'A captured selection with a long unbroken identifier abcdefghijklmnopqrstuvwxyz0123456789',
  prompt: 'Describe a change to the captured selection',
})
model.selectQueued('scope')
model.addAttachments([
  { id: 'local-file', name: 'A-local-reference-with-a-long-attachment-filename.png' },
])
const component = mount(PanelHost, {
  target: document.getElementById('host')!,
  props: {
    initial: {
      model,
      lang: 'en',
      theme: 'light',
      strings: agentPanelEnglish,
      queueStrings: agentPanelQueueEnglish,
      presets: [
        {
          id: 'preset',
          label: 'Summarize the selected content in this document',
          prompt: 'Summarize the captured target',
        },
      ],
    },
  },
})
declare global {
  interface Window {
    agentPanelHost: {
      ready: boolean
      providerRequests(): number
      setView(lang: 'en' | 'ar' | 'he', theme: 'light' | 'dark'): Promise<void>
      status(): string
      focus(): void
    }
  }
}
let focusRequest = 0
window.agentPanelHost = {
  ready: true,
  providerRequests: () => fetchCount,
  async setView(lang, theme) {
    const strings = lang === 'en' ? agentPanelEnglish : await loadAgentPanelStrings(lang)
    const queueStrings =
      lang === 'en' ? agentPanelQueueEnglish : await loadAgentPanelQueueStrings(lang)
    component.update({ lang, theme, strings, queueStrings })
    await tick()
  },
  status: () => session.snapshot.status,
  focus() {
    component.update({ focusRequest: ++focusRequest })
  },
}
