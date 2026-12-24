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
  /** The run this one continues. */
  readonly continues?: string
  /**
   * Report how far the running tool call has come; each report keeps the call alive
   * past the RPC's 30-second deadline (docs/spec/agent-rpc.md, Long calls). Report per
   * item (page, image), not per percent; outside a tool call it does nothing.
   */
  progress(progress: AgentProgress): void
  /**
   * Refuses the call as `stale` when its run ended or its places moved: again after a wait,
   * before it commits.
   */
  assertPlaces(): void
}

/**
 * What a call's line numbers, cell addresses or page numbers count on (docs/spec/agent-rpc.md,
 * Places): once the person moved them, an edit by them is refused until the model reads again.
 */
export interface AgentPlaces {
  /** An identity that differs after each change of the person that may move a place. */
  now(): unknown
  /** Whether an edit tool's call names a place. */
  used(call: AgentToolCall): boolean
  /** The tools whose result shows the places as they are. */
  shown: RegExp
  /** The words for the refusal: what moved, and the tool to read with. */
  words: string
  read: string
}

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
  places?: AgentPlaces
  /** The live selection, captured by value; null when nothing is selected. */
  selection(): S | null
  summarize(selection: S): string
  /** Bounded, untrusted document context for the model. */
  document(selection: S | null): string | Promise<string>
  execute(call: AgentToolCall, run: AgentSurfaceRun<S>): ToolExecution | Promise<ToolExecution>
  /** Called once when a run ends, after its last tool call (close its undo group). */
  endRun?(runId: string, run: AgentSurfaceRun<S>): void
  /** Undo the run's group if it is still the latest change in the editor. */
  undoRun(runId: string): UndoStatus | Promise<UndoStatus>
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

const MAX_SELECTIONS = 64
const GENERIC = 'The editor could not run this tool.'
const ok = <T>(value: T): Reply<T> => ({ ok: true, value })
const fail = <T>(code: AgentErrorCode, message: string): Reply<T> => ({ ok: false, code, message })
function failure<T>(error: unknown): Reply<T> {
  return error instanceof AgentSurfaceError
    ? fail(error.code, error.message)
    : fail('invalid', GENERIC)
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
    /** calls refused because the document was edited */
    refused: number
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
  const places = host.places
  /**
   * The places as each caller's model last saw them (its context, a read or its own edit): the
   * app's own assistant and an outside AI each know only what they read themselves.
   */
  const seen: { own?: { at: unknown }; outside?: { at: unknown } } = {}
  const caller = (outside: boolean | undefined) => (outside ? 'outside' : 'own')
  const moved = (who: 'own' | 'outside') =>
    !!places && !!seen[who] && !Object.is(places.now(), seen[who].at)
  /** The outside AI's runs, for whose undo counts as whose. */
  const outsideRuns = new Set<string>()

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
    async inspect({ selectionId, outside }) {
      if (disposed) return closed()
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
        const at = places?.now()
        const context: AgentContext = {
          manifest: {
            domain: host.domain,
            tools: entries.map((entry) => entry.tool),
            readTools: entries
              .filter((entry) => entry.effect === 'read')
              .map((entry) => entry.tool.name),
            systemPrompt: await host.systemPrompt(),
          },
          document: await host.document(selection),
          selection: id && selection !== null ? { id, summary: host.summarize(selection) } : null,
        }
        // during its run the dock may look for itself: the model sees only its own reads
        if (active?.outside !== !!outside) seen[caller(outside)] = { at }
        return ok(context)
      } catch (error) {
        return failure(error)
      }
    },
    async beginRun({ runId, selectionId, attachmentIds, outside, continues }) {
      if (disposed) return closed()
      if (active) return fail('busy', 'Another AI run is active in this editor.')
      if (selectionId !== undefined && !selections.has(selectionId))
        return fail('stale', 'The captured selection is no longer available.')
      const controller = new AbortController()
      const run: ActiveRun = {
        id: runId,
        selection: selectionId !== undefined ? selections.get(selectionId)! : null,
        attachmentIds: [...attachmentIds],
        signal: controller.signal,
        outside: outside === true,
        ...(continues ? { continues } : {}),
        controller,
        progress(progress) {
          try {
            run.reporter?.(progress)
          } catch {
            /* Reporting progress is best effort. */
          }
        },
        assertPlaces() {},
        refused: 0,
      }
      active = run
      if (run.outside) outsideRuns.add(runId)
      return ok(null)
    },
    execute({ runId, call }, options) {
      if (disposed) return Promise.resolve(closed())
      const run = active
      if (!run || run.id !== runId) return Promise.resolve(fail('stale', 'The run has ended.'))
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
          const who = caller(run.outside)
          const at = places?.now()
          let fresh = true
          run.assertPlaces = () => {
            if (run.signal.aborted) throw new AgentSurfaceError('stale', 'The run was stopped.')
            fresh = !moved(who)
            if (fresh || entry.effect !== 'edit' || !places!.used(call)) return
            // a person who keeps typing would keep the model reading, one paid request after another
            throw new AgentSurfaceError(
              'stale',
              ++run.refused > 2
                ? 'The user is still editing the document, so nothing was changed. Stop here: say what is done and what is left, and that the user can ask again when they have finished editing.'
                : `The document was edited since you last read it, so its ${places!.words} may have moved. Nothing was changed; read it again (${places!.read}), then edit.${run.selection === null ? '' : ' The selection of the request may have moved too: find it by its content.'}`,
            )
          }
          run.assertPlaces()
          const result = await host.execute(structuredClone(call), run)
          // an edit of the run's own moves the places it knows; one made over the person's
          // unseen change does not show that change
          if (result.mutated ? fresh : !result.isError && places?.shown.test(call.name))
            seen[who] = { at: result.mutated ? places?.now() : at }
          return ok(bounded(result))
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
          const who = caller(outsideRuns.has(runId))
          const fresh = !moved(who)
          const status = await host.undoRun(runId)
          // taking the run back is no edit of the person's, but it shows none either
          if (status === 'undone' && fresh) seen[who] = { at: places?.now() }
          return ok(status)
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
        if (moved(caller(run?.outside)) && places!.used(call)) return ok(null)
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
