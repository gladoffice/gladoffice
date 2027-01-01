// SPDX-License-Identifier: Apache-2.0
import type {
  AgentRpcProgress,
  AgentRpcRequest,
  AgentRpcResponse,
  AnnotateReport,
  DesignBlank,
  EditorKind,
  EditorSaveOptions,
  LibraryId,
  LibraryInto,
  LibraryInsertItem,
  CompositionImportNote,
  FontSubstitution,
  ImportSummary,
  OfficeFile,
  PlaybackCommand,
  PlaybackDetail,
  SaveFormat,
} from '@gladoffice/platform'
import type { AgentHostRequest, AgentHostResponse, AgentHostLaunch } from './agent-host-rpc'
import type { AgentWriterEvent, AgentWriterRequest } from './agent-writer-rpc'
import type { AgentQueueEvent, AgentQueueRequest, AgentSelectionRelease } from './agent-queue-rpc'
import type { AgentNavigate, AgentTrackEvent, AgentTrackSet } from './agent-view-rpc'
import type { Lang } from '@gladoffice/i18n'
import type { FontEmbedSetting, FontEmbedState } from '@gladoffice/platform/font-embed'
import type { FileMenuChoice, SaveTypeChoice } from '@gladoffice/ui/file-menu-host'
import {
  SaveRefusedError,
  isEditorNotReady,
  isPlatformCancellation,
  isSaveRefused,
} from '@gladoffice/platform'
import type { AiMakes } from '@gladoffice/platform/ai-makes'
import type { NewerFormat } from '@gladoffice/platform/newer-format'

export type ShellToEditor =
  | AgentRpcRequest
  | AgentHostResponse
  | AgentWriterEvent
  | AgentQueueRequest
  | AgentSelectionRelease
  | AgentNavigate
  | AgentTrackSet
  | {
      type: 'initialize'
      kind: EditorKind
      file?: OfficeFile
      /** `file` is not what the tab's own file holds (`EditorContext.unsaved`) */
      unsaved?: boolean
      /** a hidden editor's (`EditorContext.conversion`) */
      conversion?: true
      /** the theme in effect: a frame cannot be trusted to see the system setting */
      theme: 'light' | 'dark'
      lang: Lang
      template?: string
      /** the language the template's preview chose (docs/spec/shell.md, Preview language) */
      templateLang?: string
      blank?: DesignBlank
      /** a new PDF made from these files (Home's PDF card took a drop) */
      sources?: OfficeFile[]
      ai: boolean
      /** the configured model reads pictures (docs/spec/ai.md, Pictures); true when absent */
      aiPictures?: boolean
      /**
       * false when the provider is a local agent: the controls that call a provider
       * directly hide (docs/spec/ai-acp.md, Features that call a provider directly)
       */
      aiDirect?: boolean
      /** the provider is copy prompt: those controls copy a prompt (docs/spec/ai-copy-prompt.md, 5) */
      aiPrompt?: boolean
      /** what the provider makes on request (docs/spec/generated-pictures.md) */
      aiMakes?: AiMakes
      /** the outside AIs connected through the browser bridge (docs/spec/ai.md, Annotate for AI) */
      outsideAi?: string[]
      /** Shell-minted per mount; never supplied by a tool or document. */
      agentSessionId: string
      /** the tab is in front (docs/spec/shell.md, Background tabs rest); true when absent */
      front?: boolean
    }
  /** the tab came to the front or went behind (`EditorContext.front`) */
  | { type: 'front'; front: boolean }
  /** `format`: the type a user Save As chose (docs/spec/shell.md, Save as type) */
  | {
      type: 'serialize'
      requestId: string
      background?: boolean
      /** a recovery copy storage has room for (`EditorSaveOptions.small`) */
      small?: true
      format?: string
      /** `format` is the tab's own, for a plain Save (`EditorSaveOptions.ownFormat`) */
      ownFormat?: true
      /** an AI's save or export: the editor asks nothing (agent-rpc.md) */
      agent?: boolean
      /** what a Save As dialog would ask, chosen beforehand (Batch convert; conversions.md 10.3) */
      settings?: EditorSaveOptions['settings']
      /** the font embedding Save As chose (docs/spec/font-embedding.md, 2) */
      fonts?: FontEmbedSetting
      /** bytes for elsewhere (an agent's delivery, Duplicate, Hidden data), not the tab's file */
      copy?: boolean
    }
  /** Save As asks for the document's fonts and their embedding (`EditorHandle.fontEmbedding`) */
  | { type: 'font-embedding'; requestId: string }
  | { type: 'saved'; file: OfficeFile; clean: boolean; rev?: number }
  /**
   * The file a Save wrote from the editor's capture `capture` (its `serialize` request id):
   * the bytes stay with the editor's host, which hands its own back (`savedFile`); `rev` is
   * the revision that capture held
   */
  | {
      type: 'saved'
      file: Omit<OfficeFile, 'bytes'>
      capture: string
      clean: boolean
      rev?: number
    }
  /** the shell stopped waiting for this capture (a timeout): its host keeps nothing of it */
  | { type: 'capture-dropped'; requestId: string }
  /** a save waits for the recovery copy being captured (`EditorHandle.stopRecoveryCopy`) */
  | { type: 'stop-recovery-copy' }
  /**
   * A save running past 1 s: `status` ("Saving…" in the user's language) for the editor's
   * status line, then no `status` when it ends (docs/spec/shell.md, Saving shows on the tab)
   */
  | { type: 'saving'; status?: string }
  /** the shell's answer to an editor's `export` */
  | {
      type: 'exported'
      requestId: string
      outcome: 'saved' | 'canceled' | 'failed'
      message?: string
      /** the failure refused the user's own input: no Report on GitHub (quality.md) */
      input?: true
    }
  /** the shell's answer to an editor's `confirm` */
  | { type: 'confirmed'; requestId: string; yes: boolean }
  /** a linked tab's Save, for the link `linkId` the editor opened (shell.md, Linked tabs) */
  | { type: 'linked-save'; requestId: string; linkId: string; file: OfficeFile }
  /** Undo in the notice after a linked tab's save: the editor's own Undo */
  | { type: 'linked-undo' }
  /** the host of this linked tab closed (`EditorHandle.detached`) */
  | { type: 'detached' }
  | { type: 'focus' }
  /** the user renamed the tab: the name's stem (docs/spec/shell.md, Header › Tabs › Names) */
  | { type: 'rename'; name: string }
  /** Version history › Compare with current: the editor compares this version (version-history.md) */
  | { type: 'compare'; file: OfficeFile }
  /** Ctrl/⌘+P pressed in the shell: the editor prints (docs/spec/editors.md, Print) */
  | { type: 'print' }
  /** open File › Document properties (Inspect document's Edit…; docs/spec/document-info.md) */
  | { type: 'document-properties' }
  /** the tab's playback control (`EditorHandle.playback`; shell.md, Playback control on the tab) */
  | { type: 'playback'; command: PlaybackCommand }
  | { type: 'theme'; theme: 'light' | 'dark' }
  /** the file is edited in another window, or no longer (shell.md, Same file in several windows) */
  | { type: 'read-only'; readOnly: boolean }
  | { type: 'lang'; lang: Lang }
  | {
      type: 'ai'
      available: boolean
      pictures?: boolean
      direct?: boolean
      prompt?: boolean
      makes?: AiMakes
    }
  | { type: 'outside-ai'; names: string[] }
  /** the dock's Annotate: annotate mode on or off (`EditorHandle.annotate`; ai.md, Annotate for AI) */
  | { type: 'annotate' }
  /** what the File menu offers (docs/spec/shell.md, New and Open with) */
  | {
      type: 'file-menu'
      fromTemplate: boolean
      newFrom?: 'asset' | 'imageLibrary'
      openWith: FileMenuChoice[]
      versionHistory?: string
      /** Save with note…, for a document in a git folder (docs/spec/git-folder.md) */
      saveWithNote?: string
      openFolder?: string
      /** Open from and Save to Google Drive (docs/spec/cloud-storage.md) */
      cloud?: { open: string; save: string }
      saveTypes?: SaveTypeChoice[]
      inspectDocument?: string
      publishArticle?: string
    }
  | { type: 'dispose' }
  /**
   * an item a library in insert mode chose for this tab (docs/spec/libraries.md, 5); `id`
   * names it in the editor's answer (`library-taken` or `library-refused`)
   */
  | { type: 'library-insert'; item: LibraryInsertItem; id: string }
  /**
   * the shell's answer to `library-ready` `id` (libraries.md, 3, One write gate): `run` when
   * the tab is writable now; the frame runs or cancels the prepared step in this handler
   */
  | { type: 'library-commit'; id: string; run: boolean }

export type EditorToShell =
  | AgentRpcResponse
  | AgentRpcProgress
  | AgentHostRequest
  | AgentHostLaunch
  | AgentWriterRequest
  | AgentQueueEvent
  | AgentTrackEvent
  /** `queue`: the editor exposes a batch edit queue (docs/spec/workspace-agent-host.md). */
  | {
      type: 'agent-ready'
      sessionId: string
      available: boolean
      queue?: boolean
      track?: boolean
    }
  | { type: 'ready' }
  | { type: 'mounted' }
  /**
   * a lazy script or style of the editor failed to load: the page may be on a release
   * the server no longer has (docs/spec/architecture.md, A release removes the previous
   * release's lazy chunks)
   */
  | { type: 'stale-build' }
  /** the editor shows its own opening progress (`EditorContext.onOpeningProgress`) */
  | { type: 'opening-progress'; shown: boolean }
  | { type: 'capture-deferred'; requestId: string }
  | { type: 'capture-progress'; requestId: string }
  | { type: 'capture-ready' }
  /** an editor's Report on GitHub opened `url` and copied the report (or could not): the
   * shell says so (docs/spec/quality.md, Bug reports) */
  | { type: 'error-details-copied'; copied: boolean; url: string }
  | { type: 'dirty'; dirty: boolean }
  /** `EditorContext.onEdit` (docs/spec/shell.md, Save state) */
  | { type: 'edit'; rev: number }
  /** `EditorContext.onReverted` */
  | { type: 'reverted' }
  /** `named`: the document has just taken a real name (`EditorContext.onTitle`) */
  | { type: 'title'; title: string; named?: true }
  /** a design editor's kind of document (`EditorContext.onDocKind`), for the tab's tile */
  | { type: 'doc-kind'; kind: NonNullable<DesignBlank['kind']> }
  /**
   * the document makes sound in the page, or stopped; with `detail`, the tab controls its
   * playback (`EditorContext.onPlaying`)
   */
  | { type: 'playing'; playing: boolean; detail?: PlaybackDetail }
  /** whether the editor offers annotate mode and whether it is on (`EditorContext.onAnnotate`) */
  | ({ type: 'annotate' } & AnnotateReport)
  /**
   * Escape pressed in the editor: an open popover of the shell closes too (the tab's
   * playback popover; shell.md, Playback control on the tab). The editor still has the key.
   */
  | { type: 'escape' }
  /** a long action closing would stop runs, or ended (`EditorContext.onBusy`) */
  | { type: 'busy'; message: string | null }
  | { type: 'serialized'; requestId: string; file: OfficeFile }
  /** the answer to `font-embedding`; no `state` when the editor has none or failed */
  | { type: 'font-embedding'; requestId: string; state?: FontEmbedState }
  /**
   * Without `requestId`: the tab's editor could not open its file, before or after
   * `mounted` (`EditorContext.onOpenFailed`); the shell shows its failure panel.
   */
  | {
      type: 'failed'
      message: string
      requestId?: string
      cancelled?: boolean
      /** the editor has not loaded yet; the shell says so in the user's language */
      notReady?: boolean
      /** an open failure's stack, for Copy error details (docs/spec/quality.md, Bug reports) */
      stack?: string
      /** a known browser limit, not a fault: no Try again or bug report (shell.md, Opening) */
      limit?: boolean
      /** an open refused for the user's input or a missing connection: no bug report (quality.md) */
      input?: boolean
      /** a save the editor refused to write over its file: the notice offers Save As */
      saveAs?: boolean
      /** made with a newer GladOffice: the newer-file panel (shell.md, A file of a newer version) */
      newer?: NewerFormat
    }
  /** a newer major opened read-only (`EditorContext.onNewerFormat`) */
  | { type: 'newer-format'; newer: NewerFormat }
  | { type: 'dropped-files'; files: File[] }
  /** save an export (a PNG, a zip…) through the shell's platform */
  | { type: 'export'; requestId: string; file: OfficeFile }
  /** the platform's `dialogs` in a frame: the shell's own dialog (`alone`: an alert; `button`: the go-on label) */
  | {
      type: 'confirm'
      requestId: string
      message: string
      alone?: boolean
      title?: string
      button?: string
      /** the replaced fonts it asks about (`ConfirmLabels.fonts`) */
      fonts?: string[]
    }
  /**
   * a blank document of a kind, or an unsaved one the editor derived (`file`); `untitled`: it
   * keeps the "Untitled …" of its kind, not the file's name (a template's New file)
   */
  | {
      type: 'new-document'
      kind: EditorKind
      file?: OfficeFile
      background?: boolean
      untitled?: boolean
      /** an item that could not go in, opening late: shown only over a tab or Home (libraries.md, 3) */
      late?: boolean
    }
  | {
      type: 'command'
      command:
        | 'save'
        | 'save-as'
        | 'open'
        /** a blank tab's own Open (the Image start card): the file takes this tab's place */
        | 'open-here'
        | 'palette'
        | 'music-library'
        | 'rename'
        | 'new'
        | 'new-from-template'
        /** F6 in the editor: the focus goes to the top bar (accessibility.md, No trap) */
        | 'leave-editor'
        | 'version-history'
        /** File › Save with note…, in a git folder (docs/spec/git-folder.md) */
        | 'save-with-note'
        /** File › Open folder… (the desktop app; shell.md, New and Open with) */
        | 'open-folder'
        | 'open-from-cloud'
        | 'save-to-cloud'
        /** File › Inspect document… (docs/spec/office-hidden-data.md, Editors) */
        | 'inspect-document'
        /** File › Publish as article… (docs/spec/site-content.md, 12) */
        | 'publish-article'
      /** `save-as` from a command search entry "Save as <type>": the dialog starts on this type id */
      format?: string
    }
  /** open a library over this tab, plainly or to insert (docs/spec/libraries.md, 2 and 5) */
  | { type: 'open-library'; library: LibraryId; insert?: boolean; into?: LibraryInto }
  /**
   * the answer to `library-insert` `id` (libraries.md, 3): taken, or refused (the shell opens
   * it apart); an item still unanswered when its tab closes opens apart too
   */
  | { type: 'library-taken'; id: string }
  | { type: 'library-refused'; id: string }
  /** an editor frame prepared item `id`: the shell checks its lock and answers `library-commit` */
  | { type: 'library-ready'; id: string }
  /** a part of the document in a linked tab (docs/spec/shell.md, Linked tabs) */
  | { type: 'open-linked'; linkId: string; file: OfficeFile; label: string; unsaved?: boolean }
  /** the editor's answer to `linked-save` */
  | {
      type: 'linked-saved'
      requestId: string
      outcome: 'saved' | 'gone' | 'failed'
      message?: string
    }
  /** File › Open with: reopen the document in this editor (docs/spec/shell.md) */
  | { type: 'open-with'; kind: EditorKind }
  /** what opening a .pptx found, and which Slides editor shows it */
  | { type: 'import-report'; summary: ImportSummary }
  /** the opened file is never saved over: the first Save is a Save As (EditorContext.onSaveAsFirst) */
  | { type: 'save-as-first' }
  /** the package inside a protected file is signed (EditorContext.onSigned) */
  | { type: 'signed' }
  /** the editor edits a new copy of the opened file (EditorContext.onOpenedAsCopy) */
  | { type: 'opened-as-copy' }
  /** the fonts the opened file draws in another face (fonts.md, Font substitution notice) */
  | { type: 'font-report'; fonts: FontSubstitution[] }
  /** what a HyperFrames composition's import left out (video.md, 5) */
  | { type: 'composition-notes'; notes: CompositionImportNote[] }
  /** the formats Save As offers (`EditorHandle.saveFormats`), sent once mounted and when they change */
  | { type: 'save-formats'; formats: SaveFormat[] }
  /** the extensions the editor's compare takes (`EditorHandle.compareExtensions`), once mounted */
  | { type: 'compare-formats'; extensions: string[] }

/** Editor frames hide every AI surface until a provider is configured. */
export function setAiAvailable(available: boolean): void {
  document.documentElement.dataset.gladofficeAi = available ? 'on' : 'off'
}

/**
 * With a local agent as the provider, the controls that call a provider directly
 * (`.gladoffice-ai-direct`) hide too; the panel and the controls that open it stay
 * (docs/spec/ai-acp.md, Features that call a provider directly). With copy prompt they
 * stay and send through the dock instead: the frame says `prompt`, which the editors read
 * (docs/spec/ai-copy-prompt.md, 5).
 */
export function setAiDirect(direct: boolean, prompt = false): void {
  document.documentElement.dataset.gladofficeAiDirect = prompt ? 'prompt' : direct ? 'on' : 'off'
}

export function setTheme(theme: string): void {
  const picked = theme === 'light' || theme === 'dark'
  if (picked) document.documentElement.dataset.theme = theme
  else delete document.documentElement.dataset.theme
  // the shell page's color-scheme meta (index.html): the browser's own parts (scroll bars,
  // form controls, the canvas before CSS loads) follow the chosen scheme, or the system's
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')
  if (meta) meta.content = picked ? theme : 'light dark'
}

/**
 * Retain cancellation, and an editor still opening its document, across the iframe
 * boundary without serializing Error objects; the shell words "not ready" itself.
 */
export function captureFailure(
  error: unknown,
  requestId: string,
  message: string,
): Extract<EditorToShell, { type: 'failed' }> {
  if (isEditorNotReady(error)) return { type: 'failed', requestId, message: '', notReady: true }
  return {
    type: 'failed',
    requestId,
    message,
    ...(isPlatformCancellation(error) ? { cancelled: true } : {}),
    ...(isSaveRefused(error) ? { saveAs: true } : {}),
  }
}
/**
 * An open failure's newer file, as plain data for the `failed` message: `{ newer }` or `{}`.
 * Its code loads with the failure, never in a first open (config/shared-helpers.ts).
 */
export async function newerField(error: unknown): Promise<{ newer?: NewerFormat }> {
  // a code field first: any other failure (a chunk that did not load, offline) needs no import
  if ((error as { code?: unknown } | null)?.code !== 'newer_format' && !(error as Error)?.cause)
    return {}
  try {
    const { newerFormatOf } = await import('@gladoffice/platform/newer-format')
    const newer = newerFormatOf(error)
    return newer ? { newer } : {}
  } catch {
    return {}
  }
}

/** Call only after the response's tab and request ID have been verified. */
export function captureFailureError(failure: Extract<EditorToShell, { type: 'failed' }>): Error {
  if (failure.cancelled === true) return new DOMException(failure.message, 'AbortError')
  return failure.saveAs === true
    ? new SaveRefusedError(failure.message)
    : new Error(failure.message)
}
