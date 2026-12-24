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
  AgentProgress,
  AgentDomain,
  AgentErrorCode,
  AgentSurface,
  AgentToolCall,
  AgentToolCapability,
  ExecutedToolCall,
  Reply,
  ToolExecution,
  UndoStatus,
} from './agent'

/**
 * The sentence every editor's agent prompt carries about files (docs/spec/ai.md, Undo
 * AI): the editor's tools never save; the dock's workspace tools save and export.
 */
export const SAVE_THROUGH_WORKSPACE =
  "This editor's tools never save or export files: to save, save as or write a copy in another format, use the workspace tools document_save, document_save_as and document_export."

/** A failure the editor explains; its message reaches the model. Other throws do not. */
export class AgentSurfaceError extends Error {
  readonly code: AgentErrorCode
  constructor(code: AgentErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export interface AgentSurfaceRun<S> {
  readonly id: string
  /** The selection captured for this run. */
  readonly selection: S | null
  readonly attachmentIds: readonly string[]
  /** Aborted by Stop (end of run) and disposal. */
  readonly signal: AbortSignal
  /** An outside AI's run: it never calls the user's provider (docs/spec/ai.md, One AI at a time). */
  readonly outside: boolean
  /**
   * Report how far the running tool call has come; each report keeps the call alive
   * past the RPC's 30-second deadline (docs/spec/agent-rpc.md, Long calls). Report per
   * item (page, image), not per percent; outside a tool call it does nothing.
   */
  progress(progress: AgentProgress): void
  /**
   * Refuses the call as `stale` when its run ended, or when the document changed since its
   * caller last looked (docs/spec/agent-rpc.md, Places). `commit` asks before it writes; a write
   * that waits asks again right before it changes anything.
   */
  check(): void
  /** The only way a tool changes the document: what `write` changes is the caller's own edit. */
  commit<T>(write: () => T): T
}

/**
 * The document's content as named identities, compared one by one with `Object.is`; `also` is
 * what `changes` needs besides, and is never compared.
 */
export type AgentContent = Readonly<Record<string, unknown>>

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
   * The document's content now (docs/spec/agent-rpc.md, Places): other identities after every
   * change of it, the same ones for what is nobody's edit (selection, layout, autosave,
   * recalculation, a late result of an edit already made).
   */
  now(): AgentContent
  /**
   * Every place that changed between two `now()`, with a short text where there is one; null
   * when the editor cannot say. Without it: `changedValues` of `also`, or of the parts.
   */
  changes?(before: AgentContent, now: AgentContent): string | null
  /** The live selection, captured by value; null when nothing is selected. */
  selection(): S | null
  summarize(selection: S): string
  /** Bounded, untrusted document context for the model. */
  document(selection: S | null): string | Promise<string>
  execute(call: AgentToolCall, run: AgentSurfaceRun<S>): ToolExecution | Promise<ToolExecution>
  /** Called once when a run ends, after its last tool call (close its undo group). */
  endRun?(runId: string): void
  /** Undo the run's group if it is still the latest change in the editor. */
  undoRun(runId: string): UndoStatus | Promise<UndoStatus>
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

const MAX_SELECTIONS = 64
const MAX_READERS = 16
const MAX_CHANGES = 12_000
/** Beyond this the parts that changed are named without their words. */
const MAX_WORDS = 5000
const STILL_EDITING =
  'The user is still editing the document, so nothing was changed. Stop here: say what is done and what is left, and that the user can ask again when they have finished editing.'
const GENERIC = 'The editor could not run this tool.'
const ok = <T>(value: T): Reply<T> => ({ ok: true, value })
const fail = <T>(code: AgentErrorCode, message: string): Reply<T> => ({ ok: false, code, message })
function failure<T>(error: unknown): Reply<T> {
  return error instanceof AgentSurfaceError
    ? fail(error.code, error.message)
    : fail('invalid', GENERIC)
}

/** What a caller knows once it read in a document whose changes were not named: no state of it. */
const LOST: AgentContent = {}

const same = (a: object, b: object) => {
  const [was, is] = [a, b].map((all) => Object.entries(all).filter(([part]) => part !== 'also'))
  return was!.length === is!.length && was!.every(([, part], at) => Object.is(part, is![at]![1]))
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
  const stays = same(
    old!.filter((part) => is.has(part)),
    fresh!.filter((part) => was.has(part)),
  )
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

/**
 * `changes` for an editor with a history: `also` holds a number for the oldest state it kept and
 * each step since, `place` says where one wrote. null for another `doc`, and once all the caller
 * knew is forgotten.
 */
export function changedSteps<T extends object>(
  { doc, also }: AgentContent,
  now: AgentContent,
  place: (step: T) => string,
): string | null {
  const [was, is] = [also, now.also] as (T | number)[][]
  const last = was!.map((step) => is!.includes(step)).lastIndexOf(true)
  if (doc !== now.doc || last < 0) return null
  const steps = [...was!.slice(last + 1), ...is!.filter((step) => !was!.includes(step))]
  return steps.map((step) => (typeof step === 'number' ? '' : `${place(step)}\n`)).join('')
}

/** The content as a caller's model last saw it. */
interface Look {
  at: AgentContent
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

export function createAgentSurface<S>(host: AgentSurfaceHost<S>): HostedAgentSurface<S> {
  const prefix = globalThis.crypto.randomUUID()
  let sequence = 0
  let disposed = false
  let queue: Promise<unknown> = Promise.resolve()
  type ActiveRun = AgentSurfaceRun<S> & {
    controller: AbortController
    reporter?: ((progress: AgentProgress) => void) | undefined
    reader: Reader
    /** refusals since the run's last edit, each after another change, and the content then */
    refused: number
    refusedAt?: AgentContent | undefined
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
  const turnOf = (runId: string, { turn }: AgentToolCall) =>
    turn === undefined ? undefined : `${runId} ${turn}`
  /** What the model that wrote a call of `turn` knew; a call without a turn is a turn of its own. */
  const lookOf = ({ look, next }: Reader, turn: string | undefined) =>
    next && (turn === undefined || next.turn !== turn) ? next : look
  /** The caller's own change took the content from `before` to `at`. */
  const moveOn = (before: AgentContent, at: AgentContent, looks: (Look | undefined)[]) => {
    for (const look of looks) if (look && same(look.at, before)) look.at = at
  }
  /**
   * What changed since the caller's last answer; `told`: the words name every place of it, or
   * there is nothing to tell. `whole`: the answer shows the whole document.
   */
  const news = ({ look, next }: Reader, now: AgentContent, whole = false) => {
    const known = next ?? look
    if (!known || same(known.at, now)) return { words: '', told: true }
    let changes: string | null = null
    try {
      const was = known.at
      if (was !== LOST)
        changes = host.changes
          ? host.changes(was, now)
          : changedValues(was.also ?? was, now.also ?? now)
    } catch {
      /* The model is told that something changed. */
    }
    const told = !!changes && changes.length <= MAX_CHANGES
    const said = told
      ? `:\n${changes}`
      : whole
        ? '.'
        : '. What changed cannot be listed here. Before you edit, look at the whole document again (tab_inspect); without that tool, stop here and ask the user to send the request again.'
    const words = `The document changed since you last looked at it: the user, or another AI, edited it${said}\n\n`
    return { words, told }
  }
  const refusal = (run: ActiveRun, turn: string | undefined, shown: boolean) => {
    const now = host.now()
    const { reader } = run
    if (!reader.look && !reader.next)
      return 'You have not looked at the document yet, so nothing was changed. Read it, then edit.'
    const { words, told } = news(reader, now)
    // a person who keeps typing would keep the model going, one paid request after another
    if (words && !(told && run.refusedAt && same(run.refusedAt, now))) run.refused++
    run.refusedAt = now
    if (run.refused > 2) {
      run.refused = 0
      return STILL_EDITING
    }
    // an outside client may send the calls of one turn one after another, unmarked
    const counts = told && shown && turn !== undefined
    if (counts) reader.next = { at: now, turn }
    if (!told) return `${words}Nothing was changed.`
    return `${words}Nothing was changed. ${counts ? 'Fit your edit to the document as it is now, then send it again' : 'Read the document again, then edit'}.${run.selection === null ? '' : ' The selection of the request may have moved too: find it by its content.'}`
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
        const at = host.now()
        const reader = readerOf(request)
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
        if (!request.unseen) reader.next = { at, turn: undefined }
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
        reader: readerOf(request),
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
      const turn = turnOf(runId, call)
      // read as the call arrives: an answer given while it waits was not known to its writer
      const given = lookOf(reader, turn)
      if (given && !(reader.look && same(reader.look.at, given.at))) reader.look = given
      const { look } = reader
      return serialized(async (): Promise<Reply<ToolExecution>> => {
        if (disposed) return closed()
        if (run.signal.aborted || active !== run) return fail('stale', 'The run was stopped.')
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
          let refused: AgentSurfaceError | undefined
          const before = look?.at
          // what this call may write over: what its writer saw, then what it left there itself
          let mine = before
          let committed = false
          run.check = () => {
            if (run.signal.aborted) throw new AgentSurfaceError('stale', 'The run was stopped.')
            if (mine && same(mine, host.now())) return
            throw (refused = new AgentSurfaceError('stale', refusal(run, turn, shown)))
          }
          run.commit = (write) => {
            run.check()
            const wrote = () => void (mine = host.now())
            const result = write()
            if (result instanceof Promise) return result.finally(wrote) as typeof result
            wrote()
            committed = true
            return result
          }
          const reads = entry.effect === 'read'
          const shown = call.turn !== 'app'
          if (!reads) run.check()
          const at = host.now()
          const result = await host.execute(structuredClone(call), run)
          // whatever the tool made of a refusal, its words reach the model
          if (refused) throw refused
          // after a write that waited and failed, what differs may be the person's
          if ((committed || (result.mutated && !result.isError)) && before && mine) {
            moveOn(before, mine, [look, reader.look, reader.next])
            run.refused = 0
            run.refusedAt = undefined
          }
          if (!reads || result.mutated || result.isError || !shown) return ok(bounded(result))
          const { words, told } = news(reader, at)
          reader.next = { at: told ? at : LOST, turn }
          return ok(bounded({ ...result, output: words + result.output }))
        } catch (error) {
          return failure(error)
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
        host.endRun?.(runId)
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
          const before = host.now()
          const status = await host.undoRun(runId)
          // taking the run back is no edit of the person's, but it shows none either
          const reader = readerOfRun.get(runId)
          if (status === 'undone') moveOn(before, host.now(), [reader?.look, reader?.next])
          return ok(status)
        } catch (error) {
          return failure<UndoStatus>(error)
        }
      })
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
        const look = run && lookOf(run.reader, turnOf(runId, call))
        if (run && entry.effect === 'edit' && !(look && same(look.at, host.now()))) return ok(null)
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
