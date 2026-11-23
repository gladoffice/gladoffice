// SPDX-License-Identifier: Apache-2.0
/**
 * Copy prompt (docs/spec/ai-copy-prompt.md): with the `prompt` provider every Send builds a
 * prompt for the user's own AI tool, connected to GladOffice through MCP, copies it and
 * shows it in the panel's dialog; nothing is sent and no agent starts. The tool reads and
 * edits the open tab through the live tools, so the prompt names the tab and the captured
 * selection by id and holds no document content.
 */
import type { AgentContext, AgentSurface, Reply } from '@gladoffice/platform'
import { copyText } from '@gladoffice/platform/error-report'
import type {
  AgentDisplayEntry,
  AgentSession,
  AgentSessionSendInput,
  AgentSessionSnapshot,
} from './agent-session-types'
import { agentStyleLine, type AgentStyleChoice } from './agent-review'
import { getAgentAccess, isDesktopAi, onAgentAccessChange } from './settings'
import { CONNECTOR_PAGE } from './acp-settings'

interface CopyPromptTab {
  id: string
  title: string
  kind: string
}
interface CopyPromptInput {
  /** What the user asked: their text, a preset's, or an annotated page's comment and marks. */
  text: string
  tab?: CopyPromptTab | undefined
  /** A selection the editor captured; the live tools take it as `selectionId`. */
  selectionId?: string | undefined
  /** Which app the live tools connect to. */
  app: 'web' | 'desktop'
  /** The user's standing instructions for this editor (`instructionsPrompt`), or ''. */
  instructions?: string | undefined
  style?: AgentStyleChoice | undefined
}

/** The prompt, in English for the model: the target, how to reach it, then the request. */
export function buildCopyPrompt(input: CopyPromptInput): string {
  const tab = input.tab
  const where = tab
    ? `The user's open tab is ${JSON.stringify(tab.title)} (a ${tab.kind} document, tab id ${JSON.stringify(tab.id)}).`
    : "The user means GladOffice's active tab (find its id with live_tabs_list)."
  const lines = [
    'The user works in GladOffice, an office suite, and asks you to do this in the document open there, through the `gladoffice` MCP server.',
    where,
    ...(input.selectionId
      ? [
          `The user selected part of it: pass selectionId ${JSON.stringify(input.selectionId)} to live_tab_inspect and live_tab_execute; live_tab_inspect shows what it covers.`,
        ]
      : []),
    `How: call live_status, then live_connect with app ${JSON.stringify(input.app)}, then live_tab_inspect on that tab to read the document, and live_tab_execute to change it. Each change is an edit in the open tab that the user can undo. Never read or write the document's file on disk.`,
    `If live_status lists no GladOffice app or live_connect fails, stop and tell the user to keep GladOffice open and set up the connector (npx gladoffice setup; ${CONNECTOR_PAGE}).`,
  ]
  const standing = input.instructions?.trim()
  return [
    lines.join('\n'),
    ...(standing ? [standing] : []),
    ...(input.style ? [agentStyleLine(input.style)] : []),
    `The user's request:\n${input.text.trim()}`,
  ].join('\n\n')
}

export const COUNTDOWN_SECONDS = 5

/** Ticks once a second from `seconds` down to 1, then calls `onDone`; `stop()` ends it for good. */
export function startCountdown(options: {
  seconds?: number
  onTick(left: number): void
  onDone(): void
}): { stop(): void } {
  let left = options.seconds ?? COUNTDOWN_SECONDS
  options.onTick(left)
  const timer = setInterval(() => {
    left -= 1
    if (left > 0) return options.onTick(left)
    clearInterval(timer)
    options.onDone()
  }, 1000)
  return { stop: () => clearInterval(timer) }
}

interface PromptSessionOptions {
  /** The editor, for `inspect` (the dock's context); the AI tool reads through MCP. */
  surface?: AgentSurface
  /** The dock's tab, named in the prompt. */
  tab?(): CopyPromptTab | undefined
  /** The user's standing instructions for this editor (`instructionsPrompt`); '' without any. */
  instructions?(): Promise<string>
  /** Puts text on the clipboard; the shared `copyText` by default. */
  copy?(text: string): Promise<boolean>
  app?(): 'web' | 'desktop'
}

const unsupported = <T>(message: string): Reply<T> => ({ ok: false, code: 'unsupported', message })

/** The `prompt` provider's `AgentSession`: every Send copies a prompt (docs/spec/ai-copy-prompt.md). */
export function createPromptSession(options: PromptSessionOptions): AgentSession {
  const listeners = new Set<(snapshot: AgentSessionSnapshot) => void>()
  const copy = options.copy ?? ((text: string) => copyText(text))
  let disposed = false
  let sequence = 0
  let transcript: AgentDisplayEntry[] = []
  // read ahead: the copy starts in the Send click's own user activation, before any await
  let standing = ''
  const readInstructions = () =>
    void options.instructions?.().then(
      (text) => (standing = text),
      () => (standing = ''),
    )
  readInstructions()
  let state: AgentSessionSnapshot = {
    status: 'idle',
    access: getAgentAccess(),
    context: null,
    messages: [],
    displayMessages: [],
    runs: [],
    runId: null,
    text: '',
    error: null,
    tools: [],
    prompt: null,
  }
  let published: AgentSessionSnapshot | null = null
  const publish = () => (published ??= Object.freeze({ ...state }))
  const notify = () => {
    published = null
    const snapshot = publish()
    for (const listener of [...listeners]) {
      try {
        listener(snapshot)
      } catch {
        /* presentation cannot interrupt the session */
      }
    }
  }
  const unsubscribe = onAgentAccessChange((access) => {
    state.access = { ...access }
    readInstructions()
    notify()
  })

  async function send(input: AgentSessionSendInput) {
    const id = ++sequence
    const runId = `prompt-${id}`
    const refused = (error: string) => ({
      runId,
      accepted: false,
      outcome: 'error' as const,
      text: '',
      changes: [],
      error,
    })
    if (disposed) return refused('This editor session is closed.')
    if (!getAgentAccess().available) return refused('Configure an AI provider before sending.')
    const text = buildCopyPrompt({
      text: input.text,
      tab: options.tab?.(),
      selectionId: input.selectionId,
      app: options.app?.() ?? (isDesktopAi() ? 'desktop' : 'web'),
      instructions: standing,
      style: input.style,
    })
    const copying = copy(text).catch(() => false)
    transcript = [...transcript, { role: 'user', text: input.displayText ?? input.text, runId }]
    state.displayMessages = transcript
    state.runId = runId
    const copied = await copying
    if (disposed) return refused('This editor session is closed.')
    state.prompt = { id, text, copied }
    notify()
    readInstructions()
    return {
      runId,
      accepted: true,
      outcome: 'finished' as const,
      text: '',
      changes: [],
      error: null,
    }
  }

  return {
    copiesPrompt: true,
    get snapshot() {
      return publish()
    },
    subscribe(listener) {
      listeners.add(listener)
      try {
        listener(publish())
      } catch {
        /* isolate UI errors */
      }
      return () => listeners.delete(listener)
    },
    async inspect(input = {}): Promise<Reply<AgentContext>> {
      if (disposed)
        return { ok: false, code: 'disposed', message: 'This editor session is closed.' }
      if (!options.surface) return unsupported('The editor has no context to show.')
      const reply = await options.surface.inspect(
        input.selectionId ? { selectionId: input.selectionId } : {},
      )
      if (reply.ok && !disposed) {
        state.context = structuredClone(reply.value)
        notify()
      }
      return reply
    },
    send,
    confirm() {},
    stop: async () => {},
    deactivate: async () => {},
    // the AI tool's edits are runs of its bridge session: the editor's Undo takes them back
    undo: async () => unsupported('Use the editor’s Undo for changes made by your AI tool.'),
    async readAttachmentFile() {
      return { ok: false, code: 'stale', message: 'The attachment is not part of an active run.' }
    },
    async clear() {
      if (disposed) return false
      transcript = []
      state = { ...state, context: null, displayMessages: [], runId: null, prompt: null }
      notify()
      return true
    },
    async dispose() {
      if (disposed) return
      disposed = true
      unsubscribe()
      state.status = 'disposed'
      notify()
      listeners.clear()
    },
  }
}
