// SPDX-License-Identifier: Apache-2.0
import { createAgentRpcServer } from '@gladoffice/platform/agent-rpc'
import {
  type AgentErrorCode,
  type EditorControlPort,
  type EditorHandle,
  type NavigateTarget,
  type Reply,
} from '@gladoffice/platform'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import type { ExportSettings } from '@gladoffice/platform/export-settings'
import type { EditorToShell } from './protocol'
import { createEditQueueServer, isSelectionRelease } from './agent-queue-rpc'
import {
  createTrackServer,
  isAgentNavigate,
  isAgentTrackSet,
  isViewMessage,
} from './agent-view-rpc'

interface EditorAgentEndpointOptions {
  sessionId: string
  handle(): EditorHandle | undefined
  /** where the editor draws: its command search answers find_control (command-search.md) */
  root?(): Node | undefined
  send(message: EditorToShell): void
  setAvailability(available: boolean): void
}

const ok = <T>(value: T): Reply<T> => ({ ok: true, value })
const fail = <T>(code: AgentErrorCode, message: string): Reply<T> => ({ ok: false, code, message })
const unsupported = <T>() => fail<T>('unsupported', 'This editor cannot do that yet.')
const NAVIGATE_KEYS = ['page', 'slide', 'line', 'cell', 'block'] as const
/** A page citation in an answer: `pagenav://N`, one-based (docs/spec/ai.md, Citations). */
const PAGE_LINK = /^pagenav:\/\/([1-9]\d{0,5})$/

/** One navigation target, or undefined when the request is malformed. */
function navigateTarget(request: unknown): NavigateTarget | undefined {
  if (!request || typeof request !== 'object') return undefined
  const entries = Object.entries(request)
  if (entries.length !== 1) return undefined
  const [key, value] = entries[0]!
  if (!(NAVIGATE_KEYS as readonly string[]).includes(key)) return undefined
  if (key === 'cell')
    return typeof value === 'string' && value.length > 0 && value.length <= 256
      ? { cell: value }
      : undefined
  const min = key === 'block' ? 0 : 1
  return Number.isSafeInteger(value) && (value as number) >= min
    ? { [key]: value as number }
    : undefined
}

const NO_INDEX = 'There is no controls index in this tab: its editor has no command search.'
/** The assistant's entry to the command search, in its lazy chunk (command-search.md). */
const assistant = () => import('@gladoffice/ui/command-search/assistant')

/**
 * The workspace control's editor actions over `EditorHandle` hooks
 * (docs/spec/agent-rpc.md, Workspace control). Docs and Sheets cells and blocks go
 * through their citation links when the editor has no `navigate` of its own. `root` is
 * where the editor draws (the frame's document, an in-page editor's container): its quick
 * access's command search answers `findControls` and `showControl`.
 */
export function editorControlFor(
  handle: () => EditorHandle | undefined,
  root?: () => Node | undefined,
): EditorControlPort {
  const history = async (direction: 'undo' | 'redo') => {
    const editor = handle()
    const run = editor?.[direction]
    return run ? ok((await run.call(editor)) === true) : unsupported<boolean>()
  }
  return {
    undo: () => history('undo'),
    redo: () => history('redo'),
    async navigate(request) {
      const target = navigateTarget(request)
      if (!target) return fail('invalid', 'Give exactly one valid place to go to.')
      const editor = handle()
      if (editor?.navigate) return ok((await editor.navigate(target)) === true)
      const href =
        target.cell !== undefined
          ? `sheetnav://${target.cell}`
          : target.block !== undefined
            ? `docnav://block/${target.block}`
            : undefined
      if (!href || !editor?.navigateAgentLink) return unsupported()
      editor.focus?.()
      editor.navigateAgentLink(href)
      return ok(true)
    },
    async exportFormats() {
      return ok(handle()?.exportFormats?.() ?? [])
    },
    async exportAs(request, options) {
      const editor = handle()
      const format = (request as { format?: unknown })?.format
      if (typeof format !== 'string' || !format) return fail('invalid', 'Name an export format.')
      if (!editor?.exportAs || !editor.exportFormats?.().some((entry) => entry.id === format))
        return unsupported()
      // a long export reports per page, which keeps the request alive
      const onProgress = options?.onProgress
      try {
        const settings = (request as { settings?: ExportSettings }).settings
        return ok(
          await editor.exportAs(format, {
            ...(onProgress ? { onProgress } : {}),
            ...(settings && typeof settings === 'object' ? { settings } : {}),
          }),
        )
      } catch (error) {
        // the editor's own explanation (busy, not ready, refused) reaches the caller
        if (error instanceof AgentSurfaceError) return fail(error.code, error.message)
        throw error
      }
    },
    async findControls(request) {
      const { query, limit } = (request ?? {}) as { query?: unknown; limit?: unknown }
      if (typeof query !== 'string' || !query.trim() || query.length > 256)
        return fail('invalid', 'Give a query of 1 to 256 characters.')
      const count = Number.isSafeInteger(limit) ? Math.min(Math.max(limit as number, 1), 50) : 10
      const at = root?.()
      const found = at && (await (await assistant()).findControls(at, query, count))
      return found ? ok(found) : fail('unsupported', NO_INDEX)
    },
    async showControl(request) {
      const id = (request as { id?: unknown } | undefined)?.id
      if (typeof id !== 'string' || !id || id.length > 256)
        return fail('invalid', 'Give a control id from find_control.')
      const at = root?.()
      const shown = at && (await (await assistant()).showControl(at, id))
      if (shown === null) return fail('invalid', 'There is no such control here; see find_control.')
      return shown ? ok(shown) : fail('unsupported', NO_INDEX)
    },
  }
}

/** Multiplex the existing owned channel; never create a global message listener. */
export function createEditorAgentEndpoint(options: EditorAgentEndpointOptions) {
  let disposed = false
  let available = false
  let pictures = true
  const { sessionId } = options
  const control = editorControlFor(options.handle, options.root)
  const server = createAgentRpcServer({
    sessionId,
    surface: () => options.handle()?.agent,
    control: () => control,
    send: options.send,
  })
  // The editor-owned batch edit queue and selection release share the owned channel.
  const queue = createEditQueueServer({
    sessionId,
    queue: () => options.handle()?.agentQueue,
    send: options.send,
  })
  // The dock's track toggle and citation links share the owned channel too.
  const track = createTrackServer({
    sessionId,
    track: () => options.handle()?.agentTrack,
    send: options.send,
  })
  return {
    receive(message: unknown): boolean {
      if (server.receive(message) || queue.receive(message)) return true
      if (isAgentTrackSet(message)) {
        if (!disposed) track.receive(message)
        return true
      }
      if (isAgentNavigate(message)) {
        if (!disposed && message.sessionId === sessionId) {
          try {
            const editor = options.handle()
            // a page citation goes to the editor's own navigation (PDF, Slides, Design)
            const page = PAGE_LINK.exec(message.href)
            if (page && editor?.navigate)
              void Promise.resolve(editor.navigate({ page: Number(page[1]) })).catch(() => {})
            else editor?.navigateAgentLink?.(message.href)
          } catch {
            /* The editor validates and ignores links it cannot follow. */
          }
        }
        return true
      }
      // Malformed view messages are still ours; never pass them to another handler.
      if (isViewMessage(message)) return true
      if (!isSelectionRelease(message)) return false
      if (!disposed && message.sessionId === sessionId) {
        try {
          options.handle()?.releaseAgentSelection?.(message.selectionId)
        } catch {
          /* The editor bounds its own capture map. */
        }
      }
      return true
    },
    setAi(value: boolean, readsPictures = true) {
      if (disposed) return
      available = value
      pictures = readsPictures
      options.setAvailability(value)
      options.handle()?.setAi?.(value, pictures)
    },
    ready() {
      if (disposed) return
      const handle = options.handle()
      handle?.setAi?.(available, pictures)
      options.send({
        type: 'agent-ready',
        sessionId,
        available: !!handle?.agent,
        ...(handle?.agentQueue ? { queue: true } : {}),
        ...(handle?.agentTrack ? { track: true } : {}),
      })
      queue.start()
      track.start()
    },
    dispose() {
      if (disposed) return
      disposed = true
      // Access is revoked synchronously before the runtime destroys the editor.
      server.dispose()
      queue.dispose()
      track.dispose()
    },
  }
}
