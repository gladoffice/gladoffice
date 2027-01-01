// SPDX-License-Identifier: Apache-2.0
import type {
  AgentImage,
  AgentToolDef,
  AgentToolCall,
  ToolExecution,
  ExecutedToolCall,
} from '@gladoffice/agent-core'
import type { OfficeFile, SaveFormat } from './types'
import type { ExportSettings } from './export-settings'

export type {
  AgentImage,
  AgentToolDef,
  AgentToolCall,
  ToolExecution,
  ExecutedToolCall,
} from '@gladoffice/agent-core'
export type AgentDomain =
  | 'docs'
  | 'sheets'
  | 'artboard'
  | 'text'
  | 'pdf'
  | 'music'
  | 'scene3d'
  | 'svg'
  | 'audio'
  | 'subtitles'
  | 'image'
  | 'viewer'
  /** the shell conversation: Home and tabs without an agent surface (docs/spec/shell.md, Agent dock) */
  | 'shell'
export type AgentErrorCode =
  'invalid' | 'unsupported' | 'forbidden' | 'stale' | 'busy' | 'timeout' | 'disposed'
export type Reply<T> = { ok: true; value: T } | { ok: false; code: AgentErrorCode; message: string }
/**
 * How far a long call has come: `done` of `total` items (pages, images, blocks);
 * either may be left out. Each report keeps the call alive (docs/spec/agent-rpc.md,
 * Long calls).
 */
export interface AgentProgress {
  done?: number
  total?: number
  /**
   * The tool waits on the user (the Docs writer's Keep/Discard choice): the time until
   * a report without it does not count toward the request's hard cap.
   */
  waiting?: true
}
/** Options of a call that may run long. */
export interface AgentCallOptions {
  /** Called on each report of the running call; the caller shows it. */
  onProgress?(progress: AgentProgress): void
}

/**
 * What a destructive call would do, shown in the dock's confirm before it runs
 * (docs/spec/ai.md, Confirming destructive actions). `count` is how many sheets,
 * pages, slides, rows, columns, cells or blocks; `name` is a tab's title.
 */
export type DestructiveKind =
  | 'delete-sheets'
  | 'delete-pages'
  | 'delete-slides'
  | 'delete-rows'
  | 'delete-columns'
  | 'delete-cells'
  | 'overwrite-cells'
  | 'delete-content'
  | 'replace-document'
  | 'redact'
  | 'flatten-form'
  | 'compress'
  | 'close-discard'
  | 'overwrite-file'
  /** The dock's run reads or edits another tab (`name`: its title); asked once per tab and run. */
  | 'use-other-tab'
  /** A picture made by the user's own provider, which charges for it (`name`: its description). */
  | 'generate-picture'
  /** The same from a picture of the document, which is sent to the provider. */
  | 'change-picture'
/** What a `delete-content` count counts, so the dock names it. */
export type DestructiveUnit = 'paragraphs' | 'lines' | 'bars' | 'elements' | 'seconds'
export interface DestructiveNotice {
  kind: DestructiveKind
  count?: number
  name?: string
  unit?: DestructiveUnit
}
/** An editor catalog entry: the tool and whether it only reads. */
export interface AgentToolCapability {
  tool: AgentToolDef
  effect: 'read' | 'edit'
  /**
   * Whether this input would delete or overwrite a lot (sheets, pages, slides, large
   * ranges, cells with content, the whole document) or cannot be taken back in the file
   * (redaction, flattening, compression): the notice, or null. Read-only and quick; the
   * dock asks the user before such a call, a harness over the bridge never is asked.
   */
  destructive?(
    input: Record<string, unknown>,
    /** the run asking: what the run itself made is not the user's to lose */
    runId?: string,
  ): DestructiveNotice | null | Promise<DestructiveNotice | null>
}
export interface AgentManifest {
  domain: AgentDomain
  tools: AgentToolDef[]
  /** The tools that only read: a call to one the editor could not assess is never asked about. */
  readTools?: string[]
  /** Trusted application text, never document-supplied instructions. */
  systemPrompt: string
}
export interface AgentContext {
  manifest: AgentManifest
  /** Bounded untrusted document data. */
  document: string
  selection: { id: string; summary: string } | null
}
export interface InspectRequest {
  selectionId?: string
  outside?: boolean
  /** Whose model reads, when not this editor's own assistant (agent-rpc.md, Places). */
  reader?: string
  /** The model turn that asks, as in `AgentToolCall`; counted by the `reader`. */
  turn?: AgentToolCall['turn']
  /** The answer goes to no model: it is no look of the reader's (agent-rpc.md, Places). */
  unseen?: boolean
}
export interface RunRequest {
  runId: string
}
export interface BeginRequest extends RunRequest {
  /** A selection captured earlier by inspect or an editor launch. */
  selectionId?: string
  /** Files the user attached to this run (readable through `AgentHostPort.readAttachment`). */
  attachmentIds: string[]
  /** An outside AI's run (the live connection): it never calls the user's provider (ai.md). */
  outside?: boolean
  /** The run this one continues: both are one edit (ai.md, Hear an AI edit before it is kept). */
  continues?: string
  /** Whose run it is, as in `InspectRequest`. */
  reader?: string
}
export interface CallRequest extends RunRequest {
  call: AgentToolCall
}
export interface VerifyResponseRequest extends RunRequest {
  text: string
  executed: ExecutedToolCall[]
}
/**
 * `undone`: the run's undo group was the latest change and is undone.
 * `not-latest`: a later change came first; nothing changed.
 * `gone`: the run changed nothing, is unknown, or its source was replaced.
 */
export type UndoStatus = 'undone' | 'not-latest' | 'gone'

/** `show` switches the side; `keep` shows After and ends the choice. */
export interface ListenRequest {
  show?: 'before' | 'after'
  keep?: boolean
}
/** The last run, still to keep or discard, and the side the document shows. */
export interface AgentListening {
  runId: string
  shown: 'before' | 'after'
}

/** Plain request/response between the dock and an editor (docs/spec/agent-rpc.md). */
export interface AgentSurface {
  inspect(request: InspectRequest): Promise<Reply<AgentContext>>
  /** One Send; refused with `busy` while another run is active. */
  beginRun(request: BeginRequest): Promise<Reply<null>>
  /** Runs one tool; a long tool reports progress through `options.onProgress`. */
  execute(request: CallRequest, options?: AgentCallOptions): Promise<Reply<ToolExecution>>
  /** Ends the run (also after Stop); edits already made stay in its undo group. */
  endRun(request: RunRequest): Promise<Reply<null>>
  /** Undo the run's group if it is still the latest change in the editor. */
  undoRun(request: RunRequest): Promise<Reply<UndoStatus>>
  verifyResponse?(request: VerifyResponseRequest): Promise<Reply<string | null>>
  /**
   * Whether the call would be destructive (`AgentToolCapability.destructive`), asked
   * by the dock before `execute`; changes nothing. Null when not, or when the editor
   * cannot tell.
   */
  assess?(request: CallRequest): Promise<Reply<DestructiveNotice | null>>
  /**
   * The last run heard before and after it (Music and Audio; docs/spec/ai.md, Hear an AI
   * edit before it is kept); null when there is nothing to choose.
   */
  listen?(request: ListenRequest): Promise<Reply<AgentListening | null>>
}

/**
 * A place to move an editor to: exactly one property. `page`, `slide` and `line` are
 * one-based; `cell` is a sheet cell or range (`B2`, `Data!B2:D9`); `block` is a block
 * index from the Docs document context.
 */
export interface NavigateTarget {
  page?: number
  slide?: number
  line?: number
  cell?: string
  block?: number
}
/**
 * Editor-level actions the workspace control drives over the agent RPC
 * (docs/spec/agent-rpc.md, Workspace control), answered from `EditorHandle` hooks.
 */
export interface EditorControlPort {
  /** The editor's own Undo; false when there was nothing to undo. */
  undo(request: Record<string, never>): Promise<Reply<boolean>>
  redo(request: Record<string, never>): Promise<Reply<boolean>>
  /** False when the editor has no such place. */
  navigate(request: NavigateTarget): Promise<Reply<boolean>>
  /** Formats the editor exports beyond its Save As formats. */
  exportFormats(request: Record<string, never>): Promise<Reply<SaveFormat[]>>
  exportAs(
    request: { format: string; settings?: ExportSettings },
    options?: AgentCallOptions,
  ): Promise<Reply<OfficeFile & { infoDropped?: string[] }>>
  /**
   * The best matches of the editor's command search for `query` (docs/spec/command-search.md,
   * The assistant asks where); `unsupported` for an editor without command search.
   */
  findControls?(request: { query: string; limit?: number }): Promise<Reply<FoundControl[]>>
  /**
   * Shows a control as the command search does (revealed, spotlit). `run` presses it instead, for
   * the person's own click on the Tools page (docs/spec/tools.md); no AI tool can ask for that.
   */
  showControl?(request: { id: string; run?: true }): Promise<Reply<ShownControl>>
}

/** A control of an editor's command search, as an AI reads it. */
export interface FoundControl {
  id: string
  /** in the interface language */
  name: string
  /** in English, when the interface is another language */
  nameEn?: string
  /** where it lives, outermost first: ['Home', 'Font'] */
  path: string[]
  shortcut?: string
  place: 'menu' | 'toolbar' | 'ribbon' | 'panel' | 'shortcut' | 'context'
  disabled?: boolean
  reason?: string
}
/** What showing a control did; `note` is the search's note when it was not spotlit. */
export interface ShownControl extends FoundControl {
  shown: boolean
  outcome: 'shown' | 'shortcut' | 'context' | 'unavailable'
  note?: string
}

export interface AgentLaunchRequest {
  requestId: string
  sessionId: string
  selectionId?: string
  presetId?: string
  /** Text the user typed in an editor popover (1 to 4,096 characters); never with a preset. */
  instruction?: string
  /** `compose` fills the composer; `send-preset` and `send` send at once. */
  intent: 'compose' | 'send-preset' | 'send'
  /** With `send`: an annotated page (docs/spec/ai.md, Annotate for AI). */
  annotation?: AgentLaunchAnnotation
}
/** The marks a user drew over a page, as the dock sends them. */
export interface AgentLaunchAnnotation {
  /** the model's text: the user's comment, then the marks as data (at most 96,000 characters) */
  text: string
  /** what the dock shows for the user's message (at most 4,096 characters) */
  display: string
  /** the annotated page, then the clean page */
  images: AgentImage[]
}
/** One file the user attached to this run, read by an executing editor tool. */
export interface AgentAttachmentRequest extends RunRequest {
  /** One of the run's `BeginRequest.attachmentIds`. */
  attachmentId: string
  /** Lower-case extensions the tool accepts; any other file is refused unread. */
  accept: string[]
}
export interface AgentAttachmentFile {
  name: string
  bytes: Uint8Array
}
/** What an editor may ask of the shell; never saving or arbitrary platform access. */
export interface AgentHostPort {
  requestAgent(request: AgentLaunchRequest): void
  /** Bytes of a run attachment, only while that run is active. */
  readAttachment?(request: AgentAttachmentRequest): Promise<Reply<AgentAttachmentFile>>
}

/** One editor-owned queued edit; the editor resolves its live anchor (docs/spec/docs-ai-queue-ui.md). */
export interface AgentEditQueueItem {
  id: string
  summary: string
  instruction: string
  live: boolean
}
export interface AgentEditQueueSnapshot {
  items: readonly AgentEditQueueItem[]
  maxItems: number
  maxInstructionLength: number
}
export interface AgentEditQueueBatch {
  id: string
  /** An opaque editor-owned multi-range capture, never model-supplied target authority. */
  selectionId: string
  instruction: string
  displayText: string
  /** Includes consumed orphaned entries; the port preserves entries changed after preparation. */
  itemIds: readonly string[]
}
/** An editor's batch edit queue, driven by the shared agent panel (possibly across frames). */
export interface AgentEditQueuePort {
  readonly snapshot: AgentEditQueueSnapshot
  subscribe(listener: (snapshot: AgentEditQueueSnapshot) => void): () => void
  locate(id: string): void | Promise<void>
  editInstruction(id: string, instruction: string): void | Promise<void>
  remove(id: string): void | Promise<void>
  clear(): void | Promise<void>
  /** Resolve live anchors at activation, order execution bottom-up and capture immutable scope. */
  prepareBatch(): Promise<AgentEditQueueBatch | null>
  /** Consume only the exact prepared entries, after the runtime accepts the batch. */
  consume(batchId: string): void | Promise<void>
  /** Release the temporary capture after rejection or run settlement, never while it is active. */
  releaseBatch(batchId: string): void | Promise<void>
}

/** Whether AI edits become tracked revisions: the document's mode unless the user overrides it. */
export interface AgentTrackState {
  /** Effective: AI edits are recorded as revisions. */
  track: boolean
  /** The document forces tracking (protection); an override cannot turn it off. */
  forced: boolean
}
/** An editor's "Track AI edits as revisions" choice, driven by the shared agent panel. */
export interface AgentTrackPort {
  readonly snapshot: AgentTrackState
  subscribe(listener: (snapshot: AgentTrackState) => void): () => void
  /** A user override for this mount; `null` follows the document's Track Changes mode again. */
  set(track: boolean | null): void
}

/** Bounded long-form writer plan; the shell adds the language, provider and model. */
export interface AgentWriterSpec {
  plan: string
  title?: string
  context?: string
}
/** Cumulative writer snapshot. `writeId` is the shell controller's local write identity. */
export type AgentWriterUpdate =
  | { status: 'writing'; writeId: number; html: string; blocks: number }
  | {
      status: 'partial'
      writeId: number
      html: string
      blocks: number
      reason: 'error' | 'stopped' | 'max_tokens'
    }
export interface AgentWriterResult {
  ok: boolean
  html?: string
  truncated?: boolean
  /** A fixed, credential-free message; never a raw provider diagnostic. */
  error?: string
}
export interface AgentWriterHandle {
  readonly result: Promise<AgentWriterResult>
  /** Stop the stream only; partial output may still be kept. */
  stop(): void
  /** Keep or discard pending partial output; false when stale or already decided. */
  decide(writeId: number, keep: boolean): Promise<boolean>
}
/**
 * Optional shell-injected Docs writer port (docs/spec/docs-writer-controller.md).
 * It carries no provider configuration; the shell authorizes each write against
 * its own running session. Aborting `signal` is a hard cancel.
 */
export interface AgentWriterPort {
  write(
    request: { runId: string; spec: AgentWriterSpec },
    onUpdate: (update: AgentWriterUpdate) => void,
    signal: AbortSignal,
  ): AgentWriterHandle
}
