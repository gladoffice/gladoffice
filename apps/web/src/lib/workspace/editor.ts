// SPDX-License-Identifier: Apache-2.0
// What editors tell the shell, and their connection: an island's channel or an in-page mount.
import { focusTopBar } from '../../skip-link'
import { FRAME_ESCAPE } from '../tab-playback'
import { BackgroundCaptureDeferred } from '../../capture-state'
import {
  type EditorContext,
  type EditorHandle,
  type EditorKind,
  type PlaybackCommand,
  isBrowserLimit,
  platform,
} from '@gladoffice/platform'
import {
  type EditorToShell,
  type ShellToEditor,
  captureFailure,
  captureFailureError,
  newerField,
} from '../../protocol'
import { STALE_BUILD_EVENT, isStaleChunkError } from '../../stale-build'
import { createFront } from '@gladoffice/platform/front'
import { endSheetsEngines, pageSheetsEngines } from '@gladoffice/platform/native-sheets-engines'
import { Tab, ai, linkedTabs, requests, scheduleSession, workspace } from './state.svelte'
import type { WorkspaceAgentMount } from '../../workspace-agent'
import {
  acceptDroppedFiles,
  compositionNames,
  notifyComposition,
  openFiles,
  openFolder,
} from './open'
import {
  armCaptureTimeout,
  autosave,
  autosaveWhenIdle,
  exportForTab,
  exportFromEditor,
  removeOwnRecovery,
  requestSave,
  saveTab,
  unsavedEdit,
} from './save'
import { keepWork } from './keep-work'
import { openFromCloud, saveToCloud } from '../../cloud/commands'
import { fontEmbeddingAnswer, replacedFontsAgreed } from './fonts'
import {
  beginRename,
  createTab,
  fileMenuNew,
  openInspectDocument,
  openVersionHistory,
  openWith,
  publishArticle,
  stopLoading,
  watchOpening,
} from './tabs'
import { captureEditor, createCaptureKeeper } from '../../capture-editor'
import { focusWithoutRing } from '../../focus-guard'
import { currentLang, t } from '../../i18n/runtime.svelte'
import { askConfirm } from '../dialogs.svelte'
import { editorKinds, fileKind, isViewer, kindForFile, savesFile, tileKind } from '../../file-kind'
import type { ShellKey } from '../../i18n/en'
import { errorDetails, isInputError } from '@gladoffice/platform/error-report'
import { deliverLibraryItem } from '@gladoffice/platform/library-insert'
import { errorDetailsCopied } from '../bug-report'
import { messageForError } from '../error-message'
import { openLibrary } from '../libraries.svelte'
import { libraryAddress } from '../../libraries'
import { openMusicLibrary } from '../music-library.svelte'
import { pageBridge } from '../page-bridge.svelte'
import { prefetchEditor, watchActivity } from '../../prefetch'
import { noteInput, watchInput } from '../../idle'
import { saveFormatList } from '../../save-intent'
import { stemOf } from '../../doc-name'
import { theme } from '../theme.svelte'
import { ui } from '../ui.svelte'
import type { LibraryId, LibraryInsertItem, LibraryOpenOptions } from '@gladoffice/platform'

export interface EditorModule {
  mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle>
}

/** Everything an editor tells the shell, whether it runs in an iframe or in the page. */
function receive(tab: Tab, data: EditorToShell): void {
  if (tab.closed) return
  if (tab.agentMount?.receive(data)) return
  if (data.type === 'opening-progress') {
    tab.openingProgress = data.shown
    // the prompt of a slow editor stands under its failure panel otherwise
    if (tab.failure === true && tab.failureSlow) tab.failure = undefined
    if (!data.shown && !tab.mounted) watchOpening(tab)
  } else if (data.type === 'stale-build') {
    window.dispatchEvent(new Event(STALE_BUILD_EVENT))
  } else if (data.type === 'mounted') {
    // an editor that already said its file cannot open keeps its failure panel
    if (typeof tab.failure === 'string') return
    tab.mounted = true
    // a slow editor that loads after all leaves no failure panel behind
    tab.failure = undefined
    void armFirstRecovery(tab)
    // its likely parts follow while idle (shell.md, No editor before the first open); a tab
    // opened behind waits until it comes to the front (activate; Background tabs rest)
    if (workspace.active === tab.id) void prefetchEditor(tab.kind)
    if (tab.renamed) tab.send({ type: 'rename', name: stemOf(tab.title, tab.named) })
    // its File menu offer comes from its EditorPanel once `mounted` is set
    // a file in a git folder offers Save with note… (docs/spec/git-folder.md)
    if (platform.gitFolder && tab.file)
      void import('../../git-folder/shell').then((git) => git.planGitSave(tab))
    // the file is edited in another window (shell.md, Same file in several windows)
    if (tab.openElsewhere || tab.readOnly) tab.send({ type: 'read-only', readOnly: true })
    // a frame took the focus before it said mounted (editor-runtime.ts, 'focus'): asked again,
    // a busy frame took it late from the tab's name field (ci.yml burn-ins, 2026-12-20)
    if (workspace.active === tab.id && !(tab.frame && document.activeElement === tab.frame))
      tab.send({ type: 'focus' })
    if (workspace.active === tab.id && tab.saveOnMount !== undefined)
      void saveTab(tab, tab.saveOnMount)
    tab.saveOnMount = undefined
  } else if (data.type === 'capture-progress') {
    if (requests.get(data.requestId)?.tabId === tab.id) armCaptureTimeout(data.requestId)
  } else if (data.type === 'capture-deferred') {
    const request = requests.get(data.requestId)
    if (request?.tabId === tab.id) {
      clearTimeout(request.timer)
      requests.delete(data.requestId)
      request.reject(new BackgroundCaptureDeferred())
    }
  } else if (data.type === 'error-details-copied') {
    errorDetailsCopied(data.copied, data.url)
  } else if (data.type === 'capture-ready') {
    if (unsavedEdit(tab) || !tab.docId) {
      clearTimeout(tab.autosaveTimer)
      autosaveWhenIdle(tab, () => unsavedEdit(tab) || !tab.docId)
    }
  } else if (data.type === 'dirty' || data.type === 'edit') {
    // a tab whose file failed to open has nothing to save
    if (typeof tab.failure === 'string') return
    // a legacy editor's clean report (after a capture, an undo) changes nothing: only a save
    // the shell made marks a revision saved (docs/spec/shell.md, Save state)
    const rev = data.type === 'edit' ? data.rev : data.dirty ? tab.editRev + 1 : tab.editRev
    if (rev > tab.editRev) {
      // its save and recovery code, while the host still has it (shell.md, Idle preload)
      void prefetchEditor(tab.kind, 'work')
      const first = !tab.dirty
      tab.editRev = rev
      tab.untouched = false
      // the session knows of its edits from the first one on, also if no copy of them comes
      if (first) scheduleSession(true)
      // an edit is input, even from a frame whose keys the shell cannot see
      noteInput()
    }
    clearTimeout(tab.autosaveTimer)
    // a report with no edit since the last copy (a restored tab's first) asks for none
    if (unsavedEdit(tab)) autosaveWhenIdle(tab, () => unsavedEdit(tab))
  } else if (data.type === 'reverted') {
    // a document in no file yet stays unsaved: nothing holds it
    if (tab.file) {
      tab.dirty = false
      // An in-flight copy can still publish the edits the editor just dropped.
      const writing = tab.recovery.running ? autosave(tab) : Promise.resolve()
      void writing.then(() => removeOwnRecovery(tab)).then(() => scheduleSession(true))
    }
  } else if (data.type === 'title') {
    // a restored tab's editor names the copy it opened, maybe in another format than the file
    // the tab saves over (shell.md, Restore): the tab keeps its file's name and format
    if (tab.file && !tab.asks?.saveAsFirst && data.title === tab.copy?.file.name) return
    // an untitled tab keeps its "Untitled …" until the document takes a real name (shell.md, Names)
    if ((tab.named || data.named) && !tab.renamed && !tab.link && data.title.trim()) {
      tab.title = data.title
      tab.named = true
    }
  } else if (data.type === 'doc-kind') {
    tab.docKind = data.kind
  } else if (data.type === 'playing') {
    tab.playing = data.playing
    tab.playback = data.detail
  } else if (data.type === 'annotate') {
    tab.annotate = { offered: data.offered === true, active: data.active === true }
  } else if (data.type === 'escape') {
    // Escape in an editor frame closes the tab's playback popover (shell.md)
    window.dispatchEvent(new CustomEvent(FRAME_ESCAPE))
  } else if (data.type === 'busy') {
    tab.busy = data.message
  } else if (data.type === 'serialized' || data.type === 'failed') {
    if (data.requestId) {
      const request = requests.get(data.requestId)
      if (request?.tabId === tab.id) {
        clearTimeout(request.timer)
        requests.delete(data.requestId)
        if (data.type === 'serialized') request.resolve(data.file)
        // a recovery capture the editor declines while opening is retried later
        else if (data.notReady)
          request.reject(
            request.background ? new BackgroundCaptureDeferred() : new Error(t('editorNotReady')),
          )
        else request.reject(captureFailureError(data))
      }
    } else if (data.type === 'failed') {
      // the editor cannot open its file, perhaps after it mounted: the tab saves nothing.
      // Code that did not arrive gets the panel's own connection text, not the browser's.
      const notArrived = isStaleChunkError(data.message)
      tab.failure = notArrived ? true : data.message
      tab.failureSlow = false
      tab.failureMessage = notArrived ? data.message : undefined
      tab.failureStack = data.stack
      tab.failureLimit = data.limit === true
      tab.failureInput = data.input === true
      tab.newerFormat = data.newer
      tab.mounted = false
      tab.saveOnMount = undefined
      clearTimeout(tab.autosaveTimer)
    }
  } else if (data.type === 'font-embedding') {
    fontEmbeddingAnswer(tab, data.requestId, data.state)
  } else if (data.type === 'export') {
    void exportForTab(tab, data.requestId, data.file)
  } else if (data.type === 'confirm') {
    const { requestId, message, alone, title, button, fonts } = data
    const text = {
      message,
      confirm: typeof button === 'string' && button ? button : t('ok'),
      ...(alone ? { alone } : {}),
      ...(typeof title === 'string' ? { title } : {}),
    }
    void (fonts ? replacedFontsAgreed(tab, fonts, text) : askConfirm(text)).then((yes) =>
      tab.send({ type: 'confirmed', requestId, yes }),
    )
  } else if (data.type === 'dropped-files') {
    void acceptDroppedFiles(data.files)
  } else if (data.type === 'new-document') {
    if (!editorKinds.includes(data.kind)) return
    // a derived file opens in its own editor (a design's generated HTML in Code & Text)
    // an AI output opens behind the tab whose conversation made it
    const kind = (data.file && kindForFile(data.file)) || data.kind
    // a viewer has no new document, and an entry no editor opens is not its viewer's
    if (isViewer(kind) && !(data.file && kindForFile(data.file))) return
    const make = (show: boolean) => {
      const created = createTab(kind, data.file, undefined, show)
      // A derived copy exists nowhere yet: closing it asks to save, and its first save asks
      // where and adopts the file (a viewer never edits it).
      if (data.file && !isViewer(kind)) {
        created.dirty = true
        created.seedFromFile()
      }
      // a template's New file: "Untitled …" of its kind, as a new document from Home
      // (shell.md, Names never come from a template); its first save asks where
      if (data.file && data.untitled) {
        created.title = t(`untitled_${tileKind(kind, created.docKind)}` as ShellKey)
        created.named = false
        created.fromFile = false
        created.openedAs = undefined
      }
    }
    // an item that could not go in, opening late: the refused items' rule (libraries.md, 3)
    if (data.late) void import('../library-fallback').then(({ openLate }) => openLate(make))
    else make(!data.background)
  } else if (data.type === 'open-linked' || data.type === 'linked-saved') {
    void linkedTabs().then((linked) => linked.receive(tab, data))
  } else if (data.type === 'compare-formats') {
    tab.compareExtensions = data.extensions.map((extension) => extension.toLowerCase())
  } else if (data.type === 'save-formats') {
    tab.saveFormats = saveFormatList(data.formats, platform.files.canSaveFolders?.() ?? false)
  } else if (data.type === 'composition-notes') {
    const id = tab.opens?.id ?? ''
    notifyComposition(compositionNames.get(id) ?? tab.title, data.notes)
    compositionNames.delete(id)
  } else if (data.type === 'import-report') {
    tab.importSummary = data.summary
    // Slides rebuilds the file: the first save never overwrites it unasked, unless the
    // user just picked where it goes (a tab reopened after a cross-format Save As)
    if (tab.file) saveAsFirst(tab)
  } else if (data.type === 'save-as-first') {
    // a newer GladOffice's file opens read-only: never saved over, as an import report;
    // a tab reopened after a Save As holds the copy the user just picked
    if (tab.file) keepNewerFile(tab)
  } else if (data.type === 'signed') {
    if (tab.asks !== null) tab.asks = { ...tab.asks, signedInside: true }
  } else if (data.type === 'opened-as-copy') {
    // the opened file is only the copy's source: the tab has no file of its own yet, as a
    // seeded one (shell.md, Save as type)
    tab.seedFromFile()
  } else if (data.type === 'newer-format') {
    // a newer major opened read-only, what this version reads of it (an SVG's drawing, a 3D
    // scene's geometry): the strip says so, and the file is never saved over
    tab.newerFormat = data.newer
    if (tab.file) keepNewerFile(tab)
  } else if (data.type === 'font-report') {
    tab.fontReport = data.fonts
  } else if (data.type === 'open-library') {
    openTabLibrary(tab, data.library, data)
  } else if (data.type === 'library-ready') {
    // the one write gate for a frame (libraries.md, 3): decided on the shell's own lock now
    tab.send({
      type: 'library-commit',
      id: data.id,
      run: tab.libraryPending.has(data.id) && writable(tab),
    })
  } else if (data.type === 'library-taken' || data.type === 'library-refused') {
    // the editor's answer to an item: refused opens it apart (libraries.md, 3)
    const item = tab.libraryPending.get(data.id)
    tab.libraryPending.delete(data.id)
    if (item && (data.type === 'library-refused' || tab.closed)) libraryRefused(item)
    // taken by a tab whose close is under way (its unsaved question already asked): the item
    // opens apart if the tab goes, and stays only in the tab if the close fails (review r6, r7)
    else if (item && tab.closing) tab.libraryTakenWhileClosing.push(item)
  } else if (data.type === 'open-with') {
    void openWith(tab, data.kind)
  } else if (data.type === 'command') {
    if (data.command === 'new' || data.command === 'new-from-template')
      void fileMenuNew(tab, data.command === 'new-from-template')
    else if (data.command === 'save' || data.command === 'save-as')
      requestSave(tab, data.command === 'save-as', data.format ? { preselect: data.format } : {})
    // File › Save with note… in a git folder (docs/spec/git-folder.md)
    else if (data.command === 'save-with-note') void saveTab(tab, false, { askNote: true })
    else if (data.command === 'open') void openFiles()
    else if (data.command === 'open-here') void openFiles(undefined, tab)
    else if (data.command === 'open-folder') void openFolder()
    else if (data.command === 'open-from-cloud') void openFromCloud()
    else if (data.command === 'save-to-cloud') void saveToCloud(tab)
    else if (data.command === 'palette') ui.paletteOpen = true
    // the music editor's File › Music library (docs/spec/music-library.md, Shell)
    else if (data.command === 'music-library') openMusicLibrary({ from: tab.id })
    else if (data.command === 'rename') beginRename(tab)
    else if (data.command === 'leave-editor') focusTopBar()
    else if (data.command === 'version-history') openVersionHistory(tab)
    else if (data.command === 'inspect-document') openInspectDocument(tab)
    else if (data.command === 'publish-article') void publishArticle(tab)
  }
}

/**
 * A newer GladOffice's file is never saved over: the tab's first Save asks where. A linked
 * tab (an SVG picture or a 3D model of a design) also drops its link, so no Save writes what
 * this version read of it back into the host over the newer file (shell.md, A file of a
 * newer version; Linked tabs).
 */
function keepNewerFile(tab: Tab): void {
  if (saveAsFirst(tab)) tab.link = undefined
}

/** The opened file must not be saved over unasked, unless the user just picked it. */
function saveAsFirst(tab: Tab): boolean {
  if (tab.asks === null) return false
  tab.asks = { saveAsFirst: 'opened', ...tab.asks }
  return true
}

/**
 * The shell's file lock for library inserts (libraries.md, 3, One write gate): not edited in
 * another window, not a read-only preview, not closing (a close already decided keeps no edit).
 */
const writable = (tab: Tab): boolean =>
  !tab.openElsewhere && !tab.readOnly && !tab.closing && !tab.closed

/** An editor could not take a library item: it opens as a new file, said so (libraries.md, 3). */
function libraryRefused(item: LibraryInsertItem): void {
  void import('../library-fallback').then((fallback) => fallback.libraryItemRefused(item))
}

/**
 * A library over the tab (docs/spec/libraries.md, 2, 3 and 5): New file from this tab (`new`,
 * reused when empty), or to insert into it.
 */
function openTabLibrary(tab: Tab, library: LibraryId, options: LibraryOpenOptions = {}): void {
  openLibrary(
    library,
    options.insert
      ? { insert: tab.id, ...(options.into ? { into: options.into } : {}) }
      : { new: tab.id },
  )
}

/**
 * A document that exists nowhere else (new, from a template, or already edited) gets a
 * recovery copy soon after it mounts. A clean stored file does not: editors re-zip or
 * stamp an untouched document, so its copy would come back as unsaved work. Nor does a clean
 * file that browser storage had no room for: it is where it was opened from.
 */
async function armFirstRecovery(tab: Tab): Promise<void> {
  if (!savesFile(tab.kind)) return
  const id = tab.docId
  const stored =
    !tab.dirty &&
    !!id &&
    (!!platform.files.notKept?.(id) || !!(await platform.files.get(id).catch(() => undefined)))
  // a tab restored from its copy already has one (docs/spec/quality.md, Recovery copies)
  if (stored || tab.closed || tab.editRev === tab.copy?.rev) return
  clearTimeout(tab.autosaveTimer)
  tab.autosaveTimer = window.setTimeout(
    () => autosaveWhenIdle(tab, () => tab.editRev !== tab.copy?.rev),
    1800,
  )
}

/** Drop an unrouted editor launch and release its captured selection in the editor. */
export function dropAgentLaunch(tab: Tab, request = tab.agentLaunch): void {
  if (request === tab.agentLaunch) tab.agentLaunch = undefined
  if (request?.selectionId) tab.agentMount?.releaseSelection(request.selectionId)
}

type AgentParts = typeof import('../../tab-agent')
/** the tab's code for AI, once the editor's own is here too */
const agentParts = async (tab: Tab): Promise<AgentParts> => {
  const parts = import('../../tab-agent').then(
    ({ createWorkspaceAgentMount, createEditorAgentEndpoint }) => ({
      createWorkspaceAgentMount,
      createEditorAgentEndpoint,
    }),
  )
  return (await Promise.all([parts, tab.downloaded]))[0]
}

/** The tab's code did not load: as an editor that failed to. */
function partsFailed(tab: Tab, error: unknown): void {
  if (tab.closed || tab.closing) return
  stopLoading(tab)
  if (isStaleChunkError(error)) receive(tab, { type: 'stale-build' })
  receive(tab, { type: 'failed', message: messageForError(error) })
}

/** Past this many MiB no computer opens the file here (docs/spec/quality.md, Malformed files) */
const MOST_MIB: Partial<Record<EditorKind, number>> = { code: 256, pdf: 1024, music: 64 }

/** Says that the tab's file is too large to open, before its editor reads a byte of it. */
function refusedForSize(tab: Tab): boolean {
  const limit = MOST_MIB[tab.kind]
  const bytes = tab.opens?.bytes
  if (!limit || !bytes || bytes.byteLength <= limit * 2 ** 20) return false
  // a music package or an .mxl is a zip: its reader has limits for each part
  if (tab.kind === 'music' && bytes[0] === 0x50 && bytes[1] === 0x4b) return false
  stopLoading(tab)
  receive(tab, { type: 'failed', message: t('errorFileTooLarge', { limit }), input: true })
  return true
}

function attachAgent(tab: Tab, { createWorkspaceAgentMount }: AgentParts): WorkspaceAgentMount {
  const sessionId = tab.agentSessionId
  tab.agentMount = createWorkspaceAgentMount({
    sessionId,
    send: (message) => tab.send(message),
    alive: () => !tab.closed && !tab.closing && tab.agentSessionId === sessionId,
    changed: (session, failure) => {
      if (tab.agentSessionId !== sessionId) return
      tab.agentSession = session
      tab.agentFailed = failure !== undefined
      // each AI edit is its own version in a git folder (docs/spec/git-folder.md, AI edits)
      if (platform.gitFolder)
        void import('../../git-folder/shell').then((git) =>
          git.watchTabAiEdits(tab, session, (edited, message) =>
            saveTab(edited, false, { agent: true, message }),
          ),
        )
    },
    launch: (request) => {
      if (workspace.active !== tab.id) return dropAgentLaunch(tab, request)
      const previous = tab.agentLaunch
      tab.agentLaunch = request
      if (previous) dropAgentLaunch(tab, previous)
    },
    getLang: currentLang,
    kind: tab.kind,
    tab: () => ({ id: tab.id, title: tab.title, kind: tab.kind }),
    // the workspace tools of the tab's dock (docs/spec/agent-rpc.md, Workspace control)
    workspace: () => import('../control-host.svelte').then((host) => host.dockWorkspace(tab.id)),
  })
  return tab.agentMount
}

/**
 * The tab's playback control: a command for an editor that reported what it plays
 * (docs/spec/shell.md, Playback control on the tab).
 */
export function controlPlayback(tab: Tab, command: PlaybackCommand): void {
  if (tab.playback) tab.send({ type: 'playback', command })
}

/** An island editor finished loading in its iframe: give it its own channel. */
export function connect(tab: Tab): void {
  const channel = new MessageChannel()
  tab.channel = channel.port1
  tab.playing = false
  tab.playback = undefined
  tab.busy = null
  channel.port1.onmessage = ({ data }: MessageEvent<EditorToShell>) => receive(tab, data)
  // typing in the editor keeps the idle preload waiting (shell.md, No editor before the first open)
  try {
    if (tab.frame?.contentWindow) {
      // a reloaded frame's earlier engines are its last load's: they end now
      if (tab.sheetsEngines?.size) void endSheetsEngines(tab.sheetsEngines)
      tab.sheetsEngines = pageSheetsEngines(tab.frame.contentWindow)
      watchActivity(tab.frame.contentWindow)
      // and a recovery copy waits for it to rest (docs/spec/quality.md, Recovery copies)
      watchInput(tab.frame.contentWindow, () => (tab.touched = true))
    }
  } catch {
    /* a frame of another origin: its activity is not seen */
  }
  // The editor starts once the shell has its code, so each file downloads once.
  void agentParts(tab).then(
    (parts) => {
      if (tab.closed || tab.channel !== channel.port1) return
      if (!tab.frame?.isConnected) {
        // the frame left the page meanwhile: back in it, it loads again and asks for a channel
        tab.channel = undefined
        return
      }
      if (refusedForSize(tab)) return
      attachAgent(tab, parts)
      initialize(tab, channel.port2)
    },
    (error: unknown) => {
      if (tab.channel === channel.port1) partsFailed(tab, error)
    },
  )
}

/** `EditorContext.unsaved`: the file the editor opens is not what the tab's own file holds */
const opensUnsaved = (tab: Tab): boolean =>
  !!tab.opens && (!tab.file || !!tab.asks?.saveAsFirst || tab.dirty)

function initialize(tab: Tab, port: MessagePort): void {
  stopLoading(tab)
  watchOpening(tab)
  if (tab.failure === true) tab.failure = undefined
  tab.newerFormat = undefined
  tab.frame!.contentWindow!.postMessage(
    {
      type: 'initialize',
      agentSessionId: tab.agentSessionId,
      kind: tab.kind,
      file: tab.opens,
      unsaved: opensUnsaved(tab),
      theme: theme.effective,
      lang: currentLang(),
      ...(tab.template && !tab.opens ? { template: tab.template } : {}),
      ...(tab.template && tab.templateLang && !tab.opens ? { templateLang: tab.templateLang } : {}),
      // a template's tab: the blank's name is the document's (shell.md, Names never come…)
      ...(tab.blank && !tab.opens ? { blank: tab.blank } : {}),
      ...(tab.sources?.length && !tab.opens ? { sources: tab.sources } : {}),
      ai: ai.available,
      aiPictures: ai.pictures,
      aiDirect: ai.direct,
      aiPrompt: ai.prompt,
      aiMakes: ai.makes,
      outsideAi: [...pageBridge.clients],
      front: workspace.active === tab.id,
    } satisfies ShellToEditor,
    location.origin,
    [port],
  )
  // the open tab's editor takes the focus as it mounts (editor-runtime.ts, 'focus')
  if (workspace.active === tab.id) tab.send({ type: 'focus' })
}

/**
 * Mount a Svelte editor directly in the shell page. It shares the page's theme
 * and tokens; the shell drives it through the same messages an island gets, so
 * saving, recovery and the session work identically.
 */
export async function mountInPage(
  tab: Tab,
  container: HTMLElement,
  load: () => Promise<EditorModule>,
): Promise<void> {
  if (tab.closed || tab.closing) return
  // the editor starts once the shell has its code (docs/spec/shell.md, Opening)
  let parts: AgentParts
  try {
    parts = await agentParts(tab)
  } catch (error) {
    return partsFailed(tab, error)
  }
  if (tab.closed || tab.closing || refusedForSize(tab)) return
  stopLoading(tab)
  watchOpening(tab)
  // a new mount of this tab replaces an earlier editor's open failure and newer-file notice
  if (typeof tab.failure === 'string') tab.failure = undefined
  tab.newerFormat = undefined
  let handle: EditorHandle | undefined
  let disposed = false
  const closed = new AbortController()
  const previousMount = tab.agentMount,
    previousChannel = tab.channel
  const sessionId = previousMount ? crypto.randomUUID() : tab.agentSessionId
  tab.agentSessionId = sessionId
  // a new editor starts silent and idle (docs/spec/shell.md, Tabs › Playing; Long actions)
  tab.playing = false
  tab.playback = undefined
  tab.busy = null
  if (previousMount) {
    await previousMount.dispose()
    previousChannel?.postMessage({ type: 'dispose' })
    if (tab.closed || tab.agentSessionId !== sessionId) return
  }
  const receiveMounted = (message: EditorToShell) => {
    if (tab.agentSessionId === sessionId) receive(tab, message)
  }
  const endpoint = parts.createEditorAgentEndpoint({
    sessionId,
    handle: () => handle,
    root: () => container,
    send: receiveMounted,
    setAvailability() {},
  })
  // the editor's side of linked tabs, loaded when it first opens one
  let links: Promise<ReturnType<typeof import('../../linked-bridge').createLinkBridge>> | undefined
  const linkBridge = () =>
    (links ??= import('../../linked-bridge').then(({ createLinkBridge }) =>
      createLinkBridge({ send: receiveMounted, undo: () => handle?.undo?.() }),
    ))
  const captures = createCaptureKeeper()
  // whether the tab is in front (docs/spec/shell.md, Background tabs rest)
  const front = createFront(workspace.active === tab.id)
  tab.channel = {
    postMessage(message: ShellToEditor) {
      if (endpoint.receive(message)) return
      if (message.type === 'front') return front.set(message.front)
      if (message.type === 'linked-save' || message.type === 'linked-undo')
        void linkBridge().then((bridge) => bridge.receive(message))
      else if (message.type === 'detached') handle?.detached?.()
      else if (message.type === 'capture-dropped') captures.drop(message.requestId)
      else if (message.type === 'stop-recovery-copy') handle?.stopRecoveryCopy?.()
      else if (message.type === 'serialize') {
        captures.ask(message.requestId, message.background)
        void (async () => {
          try {
            if (!handle) throw new Error(t('editorNotReady'))
            const file = await captureEditor(handle, message, () =>
              receiveMounted({ type: 'capture-progress', requestId: message.requestId }),
            )
            captures.keep(message.requestId, message.background, file)
            receiveMounted({ type: 'serialized', requestId: message.requestId, file })
          } catch (error) {
            receiveMounted(captureFailure(error, message.requestId, messageForError(error)))
          }
        })()
      } else if (message.type === 'font-embedding') {
        // Save As's Embed fonts row asks the editor directly (docs/spec/font-embedding.md, 2)
        const requestId = message.requestId
        void Promise.resolve()
          .then(() => handle?.fontEmbedding?.())
          .catch(() => undefined)
          .then((state) =>
            receiveMounted({ type: 'font-embedding', requestId, ...(state ? { state } : {}) }),
          )
      } else if (message.type === 'saved') {
        const file = captures.savedFile(message)
        if (file) handle?.saved?.(file, message.rev)
      }
      // an item a library chose for this tab (docs/spec/libraries.md, 5): its insert runs only
      // while the tab is writable (its file not edited in another window), else it is refused
      else if (message.type === 'library-insert') {
        const { item, id } = message
        const editor = handle
        const gate = () => !disposed && handle === editor && writable(tab) && !container.inert
        // answered as a frame answers, whatever editor mounts meanwhile
        const answer = (taken: boolean) =>
          receive(tab, { type: taken ? 'library-taken' : 'library-refused', id })
        if (!editor) answer(false)
        else void deliverLibraryItem(editor, item, gate).then(answer, () => answer(false))
      } else if (message.type === 'rename') handle?.rename?.(message.name)
      else if (message.type === 'compare') handle?.compareWith?.(message.file)
      else if (message.type === 'document-properties') handle?.documentProperties?.()
      else if (message.type === 'playback') handle?.playback?.(message.command)
      else if (message.type === 'lang') handle?.setLang?.(message.lang)
      else if (message.type === 'ai') endpoint.setAi(message.available, message.pictures)
      else if (message.type === 'outside-ai') handle?.setOutsideAi?.(message.names)
      else if (message.type === 'annotate') handle?.annotate?.()
      else if (message.type === 'theme') handle?.setTheme?.(theme.effective)
      // an editor with no read-only state of its own takes no input at all (shell.md)
      else if (message.type === 'read-only') {
        if (handle?.setReadOnly) handle.setReadOnly(message.readOnly)
        else container.inert = message.readOnly
      }
      // the shell's hand-over shows no focus ring (shell.md, Focus), as in an island's frame
      else if (message.type === 'focus') focusWithoutRing(window, () => handle?.focus?.())
      // the editor prints itself; printing this page would print the shell
      else if (message.type === 'print')
        container.dispatchEvent(new CustomEvent('gladoffice-print-request', { cancelable: true }))
      else if (message.type === 'dispose') {
        disposed = true
        closed.abort()
        endpoint.dispose()
        handle?.dispose()
      }
    },
    close() {},
  } as unknown as MessagePort
  const agentMount = attachAgent(tab, parts)
  endpoint.setAi(ai.available, ai.pictures)
  try {
    const { mountEditor } = await load()
    if (disposed) return
    handle = await mountEditor(container, {
      agentSessionId: sessionId,
      agentHost: agentMount.host,
      file: tab.opens,
      ...(tab.template && !tab.opens ? { template: tab.template } : {}),
      unsaved: opensUnsaved(tab),
      ...(tab.named ? { named: true } : {}),
      ...(tab.chosen ? { chosen: true } : {}),
      ...(tab.link ? { linked: true } : {}),
      platform,
      lang: currentLang(),
      front: front.signal,
      closed: closed.signal,
      onDirty: (dirty) => receiveMounted({ type: 'dirty', dirty }),
      onEdit: (rev) => receiveMounted({ type: 'edit', rev }),
      onReverted: () => receiveMounted({ type: 'reverted' }),
      onTitle: (title, named) =>
        receiveMounted({ type: 'title', title, ...(named ? { named: true } : {}) }),
      onDocKind: (kind) => receiveMounted({ type: 'doc-kind', kind }),
      onPlaying: (playing, detail) =>
        receiveMounted({ type: 'playing', playing, ...(detail ? { detail } : {}) }),
      onAnnotate: (state) => receiveMounted({ type: 'annotate', ...state }),
      onBusy: (message) => receiveMounted({ type: 'busy', message }),
      onOpeningProgress: (shown) => receiveMounted({ type: 'opening-progress', shown }),
      onOpenFailed: (message, limit) =>
        receiveMounted({ type: 'failed', message, ...(limit ? { limit } : {}) }),
      onImportReport: (summary) => receiveMounted({ type: 'import-report', summary }),
      onFontReport: (fonts) => receiveMounted({ type: 'font-report', fonts }),
      onSaveAsFirst: () => receiveMounted({ type: 'save-as-first' }),
      onSigned: () => receiveMounted({ type: 'signed' }),
      onOpenedAsCopy: () => receiveMounted({ type: 'opened-as-copy' }),
      onSaveFormats: (formats) => receiveMounted({ type: 'save-formats', formats }),
      onNewerFormat: (newer) => receiveMounted({ type: 'newer-format', newer }),
      onCompositionNotes: (notes) => receiveMounted({ type: 'composition-notes', notes }),
      request: (command) => receiveMounted({ type: 'command', command }),
      keepWork,
      // a derived or example document opens in its own tab, as from an island
      openNew: (file, options) =>
        receiveMounted({
          type: 'new-document',
          kind: tab.kind,
          file,
          ...(options?.background ? { background: true } : {}),
          ...(options?.untitled ? { untitled: true } : {}),
          ...(options?.late ? { late: true } : {}),
        }),
      openLibrary: (library, options) => openTabLibrary(tab, library, options),
      libraryHref: (library, options) =>
        libraryAddress({ library, ...(options?.insert ? { insert: tab.id } : { new: tab.id }) }),
      canOpen: (name, mimeType) => fileKind(name, mimeType) !== undefined,
      openLinked: (file, link) => void linkBridge().then((bridge) => bridge.open(file, link)),
      exportFile: (file) =>
        disposed || tab.agentSessionId !== sessionId
          ? Promise.resolve(false)
          : exportFromEditor(file, undefined, tab),
    })
    if (disposed) return handle.dispose()
    handle.setTheme?.(theme.effective)
    endpoint.ready()
    if (pageBridge.clients.length) handle.setOutsideAi?.([...pageBridge.clients])
    const formats = handle.saveFormats?.()
    if (formats) receiveMounted({ type: 'save-formats', formats })
    const compare = handle.compareExtensions?.()
    if (compare) receiveMounted({ type: 'compare-formats', extensions: compare })
    receiveMounted({ type: 'mounted' })
  } catch (error) {
    if (disposed) return
    if (isStaleChunkError(error)) receiveMounted({ type: 'stale-build' })
    const { stack } = errorDetails(error)
    receiveMounted({
      type: 'failed',
      message: messageForError(error),
      ...(stack ? { stack } : {}),
      ...(isBrowserLimit(error) ? { limit: true } : {}),
      ...(isInputError(error) ? { input: true } : {}),
      ...(await newerField(error)),
    })
  }
}

const digests = new WeakMap<Uint8Array, Promise<string>>()

/**
 * A file's SHA-256 (the opened file's, to find its tab again), its code loaded on first use:
 * the shell's first load, and so the image editor's first open, does not carry it
 * (config/shared-helpers.ts). Counted once per array.
 */
export function contentDigest(bytes: Uint8Array): Promise<string> {
  const known = digests.get(bytes)
  if (known) return known
  const digest = import('@gladoffice/platform/content-digest').then((module) =>
    module.contentDigest(bytes),
  )
  digests.set(bytes, digest)
  // its code did not load: asked again next time
  digest.catch(() => digests.delete(bytes))
  return digest
}
