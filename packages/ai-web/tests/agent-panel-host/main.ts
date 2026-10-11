// SPDX-License-Identifier: Apache-2.0
import { mount, tick } from 'svelte'
import type { AgentContext, AgentSurface } from '@gladoffice/platform'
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
let undone = false
const context = (selectionId?: string): AgentContext => ({
  document: 'Local fixture',
  selection: selectionId ? { id: selectionId, summary: 'Frozen selection' } : null,
  manifest: {
    domain: 'pdf',
    systemPrompt: 'Test host',
    tools: [
      {
        name: 'append',
        description: 'Append text',
        inputSchema: { type: 'object', properties: {} },
      },
    ],
  },
})
const surface: AgentSurface = {
  async inspect(request) {
    return { ok: true, value: context(request.selectionId) }
  },
  async beginRun() {
    return { ok: true, value: null }
  },
  async execute() {
    return {
      ok: true,
      value: {
        output: 'Local test edit completed',
        summary: 'A confirmed local change with a long receipt description for narrow layouts',
        mutated: true,
      },
    }
  },
  async endRun() {
    return { ok: true, value: null }
  },
  async undoRun() {
    if (undone) return { ok: true, value: 'gone' }
    undone = true
    return { ok: true, value: 'undone' }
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
