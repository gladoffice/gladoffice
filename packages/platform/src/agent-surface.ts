// SPDX-License-Identifier: Apache-2.0
/**
 * An `AgentSurface` around a small editor host (docs/spec/agent-rpc.md): selection
 * capture, one active run, serialized tool calls, the catalog check and error
 * sanitizing. The host keeps the document authority: it validates tool input, edits
 * through the editor's own undoable operations and undoes a run with the editor's
 * own history. Imported as `@gladoffice/platform/agent-surface`.
 */
import { boundToolImages, imagesLeftOut } from '@gladoffice/agent-core'
import type {
  AgentContext,
  AgentListening,
  AgentProgress,
  AgentDomain,
  AgentErrorCode,
  AgentSurface,
  AgentToolCall,
  AgentToolCapability,
  ExecutedToolCall,
  ListenRequest,
  Reply,
  ToolExecution,
  UndoStatus,
} from './agent'
import { COMPARED, type DocumentEdits } from './document-edits'
import { AgentSurfaceError } from './errors'

// from errors.ts: an editor's export throws it too, and its first open must not load this module
export { AgentSurfaceError }

/**
 * The sentence every editor's agent prompt carries about files (docs/spec/ai.md, Undo
 * AI): the editor's tools never save; the dock's workspace tools save and export.
 */
export const SAVE_THROUGH_WORKSPACE =
  "This editor's tools never save or export files: to save, save as or write a copy in another format, use the workspace tools document_save, document_save_as and document_export."

export interface AgentSurfaceRun<S> {
  readonly id: string
  /** The selection captured for this run. */
  readonly selection: S | null
  readonly attachmentIds: readonly string[]
  /** Aborted by Stop (end of run) and disposal. */
  readonly signal: AbortSignal
  /** An outside AI's run: it never calls the user's provider (docs/spec/ai.md, One AI at a time). */
  readonly outside: boolean
  /** The run this one continues. */
  readonly continues?: string
  /**
   * Report how far the running tool call has come; each report keeps the call alive
   * past the RPC's 30-second deadline (docs/spec/agent-rpc.md, Long calls). Report per
   * item (page, image), not per percent; outside a tool call it does nothing.
   */
  progress(progress: AgentProgress): void
  /**
   * Refuses the call as `stale` when its run ended, or when the document changed since its
   * caller last looked (docs/spec/agent-rpc.md, Places). `commit` asks by itself; a tool asks
   * before long work that a refusal would waste.
   */
  check(): void
  /**
   * The only way a tool changes the document. What `write` changes before it returns is the
   * caller's own edit; every other change is somebody else's, so a tool waits outside of it.
   */
  commit: OwnWrite
  /** For taking back what the tool made: `commit`, Stop or not, that says false where it refuses. */
  ifAlone(write: () => void): boolean
}

/** A write that waits is refused, here and as it runs. */
type OwnWrite = <T>(write: () => T extends PromiseLike<unknown> ? never : T) => T

export interface AgentSurfaceHost<S> {
  domain: AgentDomain
  /** Trusted application text for the model, never document content (may load data, such as a style brief). */
  systemPrompt(): string | Promise<string>
  /**
   * The current catalog for a run with this captured selection (null without one).
   * Edit tools are left out while `editable()` is false.
   */
  tools(selection: S | null): AgentToolCapability[]
  /** Whether the document can be edited now; true when omitted. */
  editable?(): boolean
  /**
   * The counter the editor's mount tells the shell by (docs/spec/agent-rpc.md, Places), with
   * every change so far in it: a change an effect reports is flushed first.
   */
  edits(): DocumentEdits
  /** For changes told as `COMPARED`: the content, which nothing changes in place. */
  content?(): unknown
  /** The words of what differs between two `content()`; `changedValues` when omitted. */
  changes?(before: unknown, now: unknown): string
  /** The live selection, captured by value; null when nothing is selected. */
  selection(): S | null
  summarize(selection: S): string
  /** Bounded, untrusted document context for the model. */
  document(selection: S | null): string | Promise<string>
  execute(call: AgentToolCall, run: AgentSurfaceRun<S>): ToolExecution | Promise<ToolExecution>
  /**
   * Runs one edit call in place of the plain `execute`, to show it while it lasts; `stop` ends
   * the run as the user's Stop (docs/spec/agent-editors.md, The veil).
   */
  batch?(work: () => Promise<ToolExecution>, stop: () => void): Promise<ToolExecution>
  /** Called once when a run ends, after its last tool call (close its undo group). */
  endRun?(runId: string, run: AgentSurfaceRun<S>): void
  /**
   * Undo the run's group if it is still the latest change in the editor; what it changes after a
   * wait, inside `commit`.
   */
  undoRun(runId: string, commit: OwnWrite): UndoStatus | Promise<UndoStatus>
  /** The last run heard before and after it (docs/spec/ai.md, Hear an AI edit before it is kept). */
  listen?(request: ListenRequest): AgentListening | null
  verify?(text: string, executed: ExecutedToolCall[]): string | null | Promise<string | null>
}

export interface HostedAgentSurface<S> extends AgentSurface {
  /** Freeze the live (or given) selection; its ID, or null when nothing is selected. */
  captureSelection(selection?: S | null): string | null
  /** Drop one captured selection; unknown IDs are ignored. */
  releaseSelection(selectionId: string): void
  /** Map each retained capture and the active run's selection through an editor change. */
  forEachSelection(update: (selection: S) => void): void
  /** Abort the active run's tool calls (the document was replaced); it ends at endRun. */
  abortRun(): void
  dispose(): void
}

const USER_STOPPED =
  'The user pressed Stop in the editor. Do not go on: say what is done and what is left. Only when the user asks for more, start a new run (an outside AI ends this one first with tab_end_run).'
const MAX_SELECTIONS = 64
const MAX_READERS = 16
const MAX_CHANGES = 12_000
/** Beyond this the parts that changed are named without their words. */
const MAX_WORDS = 5000
const STILL_EDITING =
  'The user is still editing the document. Stop here: say what is done and what is left, and that the user can ask again when they have finished editing.'
/** How long a stopped call may still end by itself, taking back what it made. */
const STOP_GRACE_MS = 5000
const STOPPED = 'The run was stopped.'
const GENERIC = 'The editor could not run this tool.'
const ok = <T>(value: T): Reply<T> => ({ ok: true, value })
const fail = <T>(code: AgentErrorCode, message: string): Reply<T> => ({ ok: false, code, message })
function failure<T>(error: unknown): Reply<T> {
  return error instanceof AgentSurfaceError
    ? fail(error.code, error.message)
    : fail('invalid', GENERIC)
}

/**
 * `changes` for a document made of parts in order (blocks, lines), each another identity once
 * it changed: the parts that went and that came, by number.
 */
export function changedParts<T>(
  before: readonly T[],
  now: readonly T[],
  words: (part: T) => string,
  name: (at: number, gone: boolean) => string = (at) => `line ${at}`,
): string {
  let head = 0
  while (head < before.length && head < now.length && before[head] === now[head]) head++
  let tail = 0
  while (
    tail < Math.min(before.length, now.length) - head &&
    before.at(-1 - tail) === now.at(-1 - tail)
  )
    tail++
  const [old, fresh] = [before, now].map((parts) => parts.slice(head, parts.length - tail))
  const [was, is] = [new Set(old), new Set(fresh)]
  // what stands in both, in one order, did not change; moved or repeated parts are all listed
  const kept = fresh!.filter((part) => was.has(part))
  const stood = old!.filter((part) => is.has(part))
  const stays = stood.length === kept.length && stood.every((part, at) => part === kept[at])
  let size = 0
  const list = (parts: readonly T[], other: Set<T>, sign: string, max: number) =>
    parts.flatMap((part, at) => {
      if (stays && other.has(part)) return []
      const said = size < MAX_WORDS ? `: ${words(part).slice(0, max)}` : ''
      const line = `${sign} ${name(at + head, sign === '-')}${said}`
      size += line.length
      return [line]
    })
  const gone = list(old!, is, '-', 200)
  const came = list(fresh!, was, '+', MAX_WORDS)
  if (!gone.length && !came.length) return ''
  return [
    '(-: gone, by its old number; +: new or changed, by its number now; the rest is the same)',
    ...gone,
    ...came,
  ].join('\n')
}

/** `changes` for values never changed in place: the path of all that differs, with its value now. */
export function changedValues(before: unknown, now: unknown, path = ''): string {
  if (Object.is(before, now)) return ''
  const [was, is] = [before, now].map((value) => {
    if (!value || typeof value !== 'object' || ArrayBuffer.isView(value)) return null
    return (value instanceof Map ? Object.fromEntries(value) : value) as Record<string, unknown>
  })
  const plain = (_key: string, value: unknown) => (ArrayBuffer.isView(value) ? '(data)' : value)
  if (!was || !is) return `${path}: ${JSON.stringify(now, plain)?.slice(0, 200) ?? 'removed'}\n`
  const lines = Object.keys({ ...was, ...is }).map((key) => {
    const { id } = Object(is[key] ?? was[key])
    return changedValues(was[key], is[key], `${path}/${key}${id ? ` (${id})` : ''}`)
  })
  const text = lines.join('')
  return path && text.length > MAX_WORDS ? `${path}: in many places\n` : text
}

/** The document as a caller's model last saw it: after `count` changes. */
interface Look {
  count: number
  content?: unknown
}
/** One caller: the app's own assistant, or one workspace control (an outside AI, another tab). */
interface Reader {
  look?: Look
  /** What an answer showed: it counts from the model's next turn on. */
  next?: Look & { turn: string | undefined }
}

/** A result whose pictures fit the RPC and the providers (docs/spec/agent-rpc.md). */
function bounded(execution: ToolExecution): ToolExecution {
  if (execution.images === undefined) return execution
  const { images, omitted } = boundToolImages(execution.images)
  const { images: _images, ...rest } = execution
  return {
    ...rest,
    ...(images.length ? { images } : {}),
    ...(omitted ? { output: `${execution.output}\n${imagesLeftOut(omitted)}` } : {}),
  }
}

/** What a call answers once the user pressed Stop: a part that was in place by then stays. */
const afterStop = (done?: ToolExecution): ToolExecution =>
  done?.mutated
    ? { ...done, output: `${done.output}\n${USER_STOPPED}`, stopped: true }
    : {
        output: `Nothing was changed. ${USER_STOPPED}`,
        summary: 'Stopped',
        isError: true,
        stopped: true,
      }

/**
 * The call's end, or its refusal once it has gone on for the grace after a stop: a tool may wait
 * for what never comes, and the tab would stay busy. Its later `commit` is refused.
 */
async function untilStopped<T>(work: T | Promise<T>, signal: AbortSignal): Promise<T> {
  if (!(work instanceof Promise)) return work
  let timer: ReturnType<typeof setTimeout> | undefined
  let onAbort!: () => void
  const left = new Promise<never>((_, reject) => {
    onAbort = () => {
      timer = setTimeout(() => reject(new AgentSurfaceError('stale', STOPPED)), STOP_GRACE_MS)
    }
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
  })
  try {
    return await Promise.race([work, left])
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', onAbort)
  }
}

export function createAgentSurface<S>(host: AgentSurfaceHost<S>): HostedAgentSurface<S> {
  const prefix = globalThis.crypto.randomUUID()
  let sequence = 0
  let disposed = false
  let queue: Promise<unknown> = Promise.resolve()
  type ActiveRun = AgentSurfaceRun<S> & {
    controller: AbortController
    /** the user pressed Stop in the editor */
    stopped?: true
    reporter?: ((progress: AgentProgress) => void) | undefined
    reader: Reader
    /** Whose turns its calls count: a named reader's go on from run to run. */
    turns: string
    /** refusals since the run's last edit, each after another change, and the count then */
    refused: number
    refusedAt?: number | undefined
  }
  let active: ActiveRun | null = null
  const selections = new Map<string, S>()
  const editable = () => host.editable?.() ?? true
  const capture = (selection: S | null): string | null => {
    if (selection === null) return null
    const id = `${prefix}:selection:${++sequence}`
    selections.set(id, selection)
    if (selections.size > MAX_SELECTIONS) selections.delete(selections.keys().next().value!)
    return id
  }
  const catalog = (selection: S | null) =>
    host.tools(selection).filter((entry) => entry.effect === 'read' || editable())
  const serialized = <T>(work: () => Promise<T>): Promise<T> => {
    const result = queue.then(work)
    queue = result.catch(() => undefined)
    return result
  }
  const closed = () => fail<never>('disposed', 'The editor was closed.')
  const readers = new Map<string, Reader>()
  /** Whose each run was, for its undo. */
  const readerOfRun = new Map<string, Reader>()
  const readerOf = ({ reader, outside }: { reader?: string; outside?: boolean }): Reader => {
    const id = reader ?? (outside ? 'outside' : 'own')
    const known = readers.get(id) ?? {}
    readers.delete(id)
    readers.set(id, known)
    if (readers.size > MAX_READERS) readers.delete(readers.keys().next().value!)
    return known
  }
  const turnOf = (turns: string, { turn }: Pick<AgentToolCall, 'turn'>) =>
    turn === undefined ? undefined : `${turns} ${turn}`
  /** What the model that wrote a call of `turn` knew; a call without a turn is a turn of its own. */
  const lookOf = ({ look, next }: Reader, turn: string | undefined) =>
    next && (turn === undefined || next.turn !== turn) ? next : look
  /** The look of a call, taken as it arrives: what is answered while it waits, its writer did not know. */
  const arrived = (reader: Reader, turn: string | undefined) => {
    const given = lookOf(reader, turn)
    if (given && reader.look?.count !== given.count) reader.look = given
    return reader.look
  }
  const count = () => host.edits().count
  const lookNow = (): Look => ({ count: count(), content: host.content?.() })
  /**
   * What `write` changes before it returns is the caller's own: nobody else can act meanwhile, so
   * the looks that knew the document before it know it after. `held`: the look of the call.
   */
  const own = <T>({ look, next }: Reader, write: () => T, held = look): T => {
    const before = count()
    try {
      return write()
    } finally {
      const now = lookNow()
      for (const seen of [look, next, held]) if (seen?.count === before) Object.assign(seen, now)
    }
  }
  /**
   * What changed since the caller's last answer; `told`: the words name every place of it, or
   * there is nothing to tell. `whole`: the answer shows the whole document.
   */
  const news = ({ look, next }: Reader, now: Look, whole = false) => {
    const known = next ?? look
    if (!known || known.count === now.count) return { words: '', told: true }
    const places = host.edits().since(known.count)
    let changes: string | null = null
    try {
      if (places)
        changes = [
          ...new Set(places),
          host.content ? (host.changes ?? changedValues)(known.content, now.content) : '',
        ]
          .filter((place) => place !== COMPARED)
          .join('\n')
          .trim()
    } catch {
      /* The model is told that something changed. */
    }
    const told = changes !== null && changes.length <= MAX_CHANGES
    const said = told
      ? changes
        ? `:\n${changes}`
        : ', and changed it back.'
      : whole
        ? '. What changed cannot be named. If the document below is cut, read the parts of it you are about to change before you edit them.'
        : '. What changed cannot be named. Before you edit, look at the whole document again (tab_inspect); without that tool, stop here and ask the user to send the request again.'
    const words = `The document changed since you last looked at it: the user, or another AI, edited it${said}\n\n`
    return { words, told }
  }
  /** `stands`: the call made a part before, which is still there. */
  const refusal = (
    run: ActiveRun,
    turn: string | undefined,
    shown: boolean,
    stands: boolean,
  ): string => {
    const now = lookNow()
    const outcome = stands ? 'What this call had done before that stands.' : 'Nothing was changed.'
    const { reader } = run
    if (!reader.look && !reader.next)
      return 'You have not looked at the document yet, so nothing was changed. Read it, then edit.'
    const { words, told } = news(reader, now)
    // a person who keeps typing would keep the model going, one paid request after another
    if (words && !(told && run.refusedAt === now.count)) run.refused++
    run.refusedAt = now.count
    if (run.refused > 2) {
      run.refused = 0
      return `${outcome} ${STILL_EDITING}`
    }
    // an outside client may send the calls of one turn one after another, unmarked
    const counts = told && shown && turn !== undefined && !stands
    if (counts) reader.next = { ...now, turn }
    if (!told) return words + outcome
    return `${words}${outcome} ${counts ? 'Fit your edit to the document as it is now (read first every place named above without all its words), then send it again' : `Read the document again, then ${stands ? 'do only what is missing' : 'edit'}`}.${run.selection === null ? '' : ' The selection of the request may have moved too: find it by its content.'}`
  }

  return {
    captureSelection(selection) {
      if (disposed) return null
      try {
        return capture(selection === undefined ? host.selection() : selection)
      } catch {
        return null
      }
    },
    releaseSelection(selectionId) {
      selections.delete(selectionId)
    },
    forEachSelection(update) {
      const retained = new Set(selections.values())
      if (active?.selection != null) retained.add(active.selection)
      for (const selection of retained) update(selection)
    },
    abortRun() {
      active?.controller.abort()
    },
    async inspect(request) {
      if (disposed) return closed()
      const { selectionId } = request
      try {
        let id: string | null
        let selection: S | null
        if (selectionId !== undefined) {
          if (!selections.has(selectionId))
            return fail('stale', 'The captured selection is no longer available.')
          id = selectionId
          selection = selections.get(selectionId)!
        } else {
          selection = host.selection()
          id = capture(selection)
        }
        const entries = catalog(selection)
        const at = lookNow()
        const reader = readerOf(request)
        const turn = turnOf(request.reader ?? '', request)
        if (!request.unseen) arrived(reader, turn)
        const context: AgentContext = {
          manifest: {
            domain: host.domain,
            tools: entries.map((entry) => entry.tool),
            readTools: entries
              .filter((entry) => entry.effect === 'read')
              .map((entry) => entry.tool.name),
            systemPrompt: await host.systemPrompt(),
          },
          document:
            (request.unseen ? '' : news(reader, at, true).words) + (await host.document(selection)),
          selection: id && selection !== null ? { id, summary: host.summarize(selection) } : null,
        }
        if (!request.unseen) reader.next = { ...at, turn }
        return ok(context)
      } catch (error) {
        return failure(error)
      }
    },
    async beginRun(request) {
      if (disposed) return closed()
      const { runId, selectionId, attachmentIds } = request
      if (active) return fail('busy', 'Another AI run is active in this editor.')
      if (selectionId !== undefined && !selections.has(selectionId))
        return fail('stale', 'The captured selection is no longer available.')
      const controller = new AbortController()
      const run: ActiveRun = {
        id: runId,
        selection: selectionId !== undefined ? selections.get(selectionId)! : null,
        attachmentIds: [...attachmentIds],
        signal: controller.signal,
        outside: request.outside === true,
        ...(request.continues ? { continues: request.continues } : {}),
        controller,
        progress(progress) {
          try {
            run.reporter?.(progress)
          } catch {
            /* Reporting progress is best effort. */
          }
        },
        check() {},
        commit: (write) => write(),
        ifAlone: () => false,
        reader: readerOf(request),
        turns: request.reader ?? runId,
        refused: 0,
      }
      active = run
      readerOfRun.set(runId, run.reader)
      return ok(null)
    },
    execute({ runId, call }, options) {
      if (disposed) return Promise.resolve(closed())
      const run = active
      if (!run || run.id !== runId) return Promise.resolve(fail('stale', 'The run has ended.'))
      const { reader } = run
      const turn = turnOf(run.turns, call)
      const look = arrived(reader, turn)
      return serialized(async (): Promise<Reply<ToolExecution>> => {
        if (disposed) return closed()
        if (run.stopped) return ok(afterStop())
        if (run.signal.aborted || active !== run) return fail('stale', STOPPED)
        const from = look?.count
        const shown = call.turn !== 'app'
        let refused = false
        // said once the call is over, whatever its tool made of it: with all that changed until then
        const refuse = () => fail<never>('stale', refusal(run, turn, shown, look?.count !== from))
        try {
          const entry = host
            .tools(run.selection)
            .find((candidate) => candidate.tool.name === call.name)
          if (!entry) return fail('unsupported', 'This tool is not available in this editor.')
          if (entry.effect === 'edit' && !editable())
            return fail('forbidden', 'The document is read-only.')
          if (call.inputError)
            return ok({
              output: 'The tool input was not valid JSON.',
              isError: true,
              summary: 'Rejected',
            })
          // calls are serialized: the run's reports belong to this call until it settles
          run.reporter = options?.onProgress
          const alone = () => look?.count === count()
          run.check = () => {
            if (run.signal.aborted) throw new AgentSurfaceError('stale', STOPPED)
            if (alone()) return
            refused = true
            throw new AgentSurfaceError('stale', 'The document changed.')
          }
          run.ifAlone = (write) => alone() && (own(reader, write, look), true)
          run.commit = (write) => {
            run.check()
            const result = own(reader, write, look)
            if (result instanceof Promise) throw new TypeError('A write inside commit() waits.')
            return result
          }
          const reads = entry.effect === 'read'
          if (!reads) run.check()
          const at = lookNow()
          // inside the batch, so what the editor shows meanwhile ends with an abandoned call too
          const work = async () =>
            untilStopped(host.execute(structuredClone(call), run), run.signal)
          const stop = () => {
            run.stopped = true
            run.controller.abort()
          }
          const result = await (reads || !host.batch ? work() : host.batch(work, stop))
          if (run.stopped) return ok(afterStop(bounded(result)))
          if (refused) return refuse()
          if (!reads && !result.isError) {
            run.refused = 0
            run.refusedAt = undefined
          }
          if (!reads || result.mutated || result.isError || !shown) return ok(bounded(result))
          const { words, told } = news(reader, at)
          if (told) reader.next = { ...at, turn }
          return ok(bounded({ ...result, output: words + result.output }))
        } catch (error) {
          if (run.stopped) return ok(afterStop())
          return refused ? refuse() : failure(error)
        } finally {
          run.reporter = undefined
        }
      })
    },
    async endRun({ runId }) {
      const run = active
      if (!run || run.id !== runId) return ok(null)
      run.controller.abort()
      await queue
      if (active === run) active = null
      try {
        host.endRun?.(runId, run)
      } catch {
        /* The run's edits are already in the editor's history. */
      }
      return ok(null)
    },
    async undoRun({ runId }) {
      if (disposed) return closed()
      if (active) return fail('busy', 'Wait for the AI run to finish.')
      return serialized(async () => {
        try {
          // taking the run back is no edit of the person's, but it shows none either
          const commit = <T>(write: () => T) => own(readerOfRun.get(runId) ?? {}, write)
          return ok(await commit(() => host.undoRun(runId, commit)))
        } catch (error) {
          return failure<UndoStatus>(error)
        }
      })
    },
    async listen(request) {
      if (disposed) return closed()
      if (!host.listen) return ok(null)
      if (active) return fail('busy', 'Wait for the AI run to finish.')
      try {
        return ok(host.listen(request))
      } catch (error) {
        return failure(error)
      }
    },
    async assess({ runId, call }) {
      if (disposed) return closed()
      // read-only, so outside the call queue; the run's captured selection picks the catalog
      const run = active?.id === runId ? active : null
      let entry: AgentToolCapability | undefined
      try {
        entry = host
          .tools(run?.selection ?? null)
          .find((candidate) => candidate.tool.name === call.name)
        if (!entry?.destructive || call.inputError || (entry.effect === 'edit' && !editable()))
          return ok(null)
        // execute refuses it: nothing to ask about
        const look = run && lookOf(run.reader, turnOf(run.turns, call))
        if (run && entry.effect === 'edit' && look?.count !== count()) return ok(null)
        return ok(await entry.destructive(structuredClone(call.input), runId))
      } catch {
        // an edit the predicate cannot judge fails closed: the dock asks the user
        return entry?.effect === 'edit'
          ? fail('invalid', 'The editor could not check this call.')
          : ok(null)
      }
    },
    async verifyResponse({ runId, text, executed }) {
      const run = active
      if (disposed || !host.verify || !run || run.id !== runId || run.signal.aborted)
        return ok(null)
      try {
        const result = await host.verify(text, executed)
        return ok(run.signal.aborted ? null : result)
      } catch {
        return ok(null)
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      active?.controller.abort()
      active = null
      selections.clear()
    },
  }
}
