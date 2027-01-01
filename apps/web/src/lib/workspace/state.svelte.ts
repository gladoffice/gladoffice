// SPDX-License-Identifier: Apache-2.0
// The open tabs, Home's recent list and AI state; switching tabs and the session record;
// reloads, the window's listeners, and restoring the session at startup. The startup part
// stays in this module so it ships in the chunk of the rest of the workspace, not in the
// shell's entry chunk (docs/spec/quality.md, Budgets).
import {
  type AgentLaunchRequest,
  type AnnotateReport,
  type DesignBlank,
  type EditorKind,
  type FontSubstitution,
  type ImportSummary,
  type LibraryInsertItem,
  type OfficeFile,
  type PlaybackDetail,
  type RecentFile,
  type SaveFormat,
  type SaveQuestions,
  platform,
  questionsOf,
} from '@gladoffice/platform'
import type { AgentSession } from '@gladoffice/ai-web/agent-session'
import type { AiMakes } from '@gladoffice/platform/ai-makes'
import type { NewerFormat } from '@gladoffice/platform/newer-format'
import type { RecentSort } from '../../recent-order'
import { historyStep } from '../history-queue'
import { RecoveryQueue, hasRecoveryChanges } from '../../recovery'
import type { EditorToShell, ShellToEditor } from '../../protocol'
import { openFromCloud, saveToCloud } from '../../cloud/commands'
import { cloudHere } from '../../cloud/here'
import type { WorkspaceAgentMount } from '../../workspace-agent'
import {
  autosave,
  autosaveWhenIdle,
  copyHidden,
  removeCopies,
  restoredFrom,
  saveTab,
  unsavedEdit,
} from './save'
import { watchInput } from '../../idle'
import { prefetchEditor } from '../../prefetch'
import {
  beginRename,
  createTab,
  downloadCaption,
  fileMenuNew,
  openVersionHistory,
  openWith,
} from './tabs'
import { connect, contentDigest, dropAgentLaunch } from './editor'
import { openFolder } from './open'
import { currentKind } from '../../renamed-kinds'
import { fileNameFor } from '../../doc-name'
import { editorKinds, kindForFile } from '../../file-kind'
import { routeFile } from '../../route-file'
import { install } from '../install.svelte'
import { messageForError } from '../error-message'
import { notify } from '../notices.svelte'
import { askConfirm } from '../dialogs.svelte'
import { refreshRecent } from './recent'
import { t } from '../../i18n/runtime.svelte'
import { ui } from '../ui.svelte'

/** A recovery copy and the revision of the document whose work it holds. */
export interface RecoveryCopy {
  file: OfficeFile
  rev: number
}

/** What the disk may hold when a plain Save writes over it (docs/spec/shell.md, A file changed on disk). */
export interface SaveBase {
  /** null: not known, so the Save asks */
  bytes: Uint8Array | null | Promise<Uint8Array | null>
  /** their digest, for the tab's recovery copies (`OfficeFile.base`); absent until it is counted */
  digest?: string | undefined
}

export interface SessionTab extends SaveQuestions {
  id: string
  kind: EditorKind
  fileId: string
  /** the tab's own file, when its recovery copy goes by another id (an import's new id) */
  ownId?: string
  title: string
  dirty: boolean
  /** unsaved edits, which only a recovery copy holds, not the stored file (shell.md, Restore) */
  edited?: boolean
  /** a new document whose recovery copy, if any, is from before its first edit */
  uncopied?: boolean
  /** the user named the tab (`Tab.renamed`) */
  renamed?: boolean
}
/** A new tab with no recovery copy yet, made again after a reload; `edited`: its work is lost. */
type EmptyTab = Pick<Tab, 'id' | 'kind' | 'title' | 'blank' | 'template' | 'templateLang'> &
  Pick<SessionTab, 'edited' | 'renamed'>
interface SavedSession {
  tabs: SessionTab[]
  /** those edited, and when the shell reloads the page itself the others too */
  empty?: EmptyTab[]
  active: string
}

let tabsOpened = 0

/** how long a save runs before the editor shows "Saving…" too */
const SAVING_STATUS_DELAY = 1000

export class Tab {
  /** the order tabs were opened in, which the editor panels keep (moveTab) */
  readonly seq = ++tabsOpened
  title = $state('')
  /**
   * The tab's own file, or none (docs/spec/shell.md, Save state): Save, Open with, rename and
   * Discard read it. Raw: a proxy could not be posted to an editor frame.
   */
  file = $state.raw<OfficeFile | undefined>()
  /** the fonts the opened file shows in another face (docs/spec/fonts.md, Font substitution notice) */
  fontReport = $state.raw<FontSubstitution[] | undefined>()
  unembedded = ''
  get dirty(): boolean {
    return this.editRev > this.savedRev
  }
  /** Only a document that exists in no file yet is marked unsaved this way (and tests clean). */
  set dirty(value: boolean) {
    this.savedRev = value ? Math.min(this.savedRev, this.editRev - 1) : this.editRev
  }
  /**
   * the id the document goes by (the session, its lock, a second open of it): its recovery
   * copy's, which an import's editor may give a new id, else its file's, else its seed's
   */
  get docId(): string | undefined {
    return (this.copy?.file ?? this.file ?? this.seed)?.id
  }
  /** what the editor opens: a restored tab's recovery copy, else the seed, else its own file */
  get opens(): OfficeFile | undefined {
    return this.copy?.file ?? this.seed ?? this.file
  }
  mounted = $state(false)
  /** Save (false) or Save As (true) was pressed while the editor loaded: runs once it has mounted. */
  saveOnMount?: boolean
  /** The editor shows its own opening progress, which the loading screen must not cover. */
  openingProgress = $state(false)
  /**
   * The share (0 to 1) of the editor's code downloaded, once the download has run for
   * 300 ms (docs/spec/shell.md, Opening); undefined otherwise.
   */
  download = $state<number | undefined>()
  /** Settles when the code the editor opens with is in the browser, or failed to come. */
  downloaded: Promise<void> = Promise.resolve()
  #phase = $state<'idle' | 'choosing' | 'writing'>('idle')
  #savingTimer: ReturnType<typeof setTimeout> | undefined
  #savingShown = false
  /**
   * Where its save is: `choosing` while the user has the type dialog, the "ready to save" prompt or
   * the file picker open, `writing` while it captures or writes. Then the tab shows a busy ring,
   * and past 1 s the editor its "Saving…" status (docs/spec/shell.md, Saving shows on the tab).
   */
  get phase() {
    return this.#phase
  }
  set phase(phase) {
    const was = this.saving
    this.#phase = phase
    if (this.saving === was) return
    clearTimeout(this.#savingTimer)
    if (this.saving)
      this.#savingTimer = setTimeout(() => {
        this.#savingShown = true
        this.send({ type: 'saving', status: t('statusSaving') })
      }, SAVING_STATUS_DELAY)
    else if (this.#savingShown) {
      this.#savingShown = false
      this.send({ type: 'saving' })
    }
  }
  get saving(): boolean {
    return this.#phase === 'writing'
  }
  /** A save is running, in either phase: no second save, close or capture meanwhile. */
  get saveRunning(): boolean {
    return this.#phase !== 'idle'
  }
  saveMethod = $state<'file-system' | 'download' | undefined>()
  /**
   * The Info fields the last save's sound file could not hold, left out (docs/format/
   * gladaudio.md, One save rule): a live save returns them as `infoDropped`.
   */
  infoDropped: string[] | undefined = undefined
  /**
   * The families, in lower case, the user agreed to have replaced in a save or export: only
   * another one asks again (docs/spec/font-embedding.md, 10).
   */
  readonly fontsAgreed = new Set<string>()
  /** the copy the last save wrote while the tab stayed on its own file: a live save names it */
  savedCopy: { name: string; method?: 'file-system' | 'download' } | undefined = undefined
  /**
   * Set when the editor could not start; the panel offers a retry. `true`: it did not
   * load in time (the panel says so in the current language); otherwise the reason.
   */
  failure = $state<string | true | undefined>()
  /** the stack of the error behind `failure`, for Copy error details (docs/spec/quality.md) */
  failureStack?: string | undefined
  /** the browser's own words behind a `failure` the panel words itself, for Copy error details only */
  failureMessage?: string | undefined
  /** the failure is a known browser limit: no Try again or bug report (shell.md, Opening) */
  failureLimit = $state(false)
  /** the failure is about the user's input or a missing connection: no bug report (quality.md) */
  failureInput = $state(false)
  /** `failure === true` because the opening takes very long, not because no editor came */
  failureSlow = $state(false)
  /**
   * The file was made with a newer GladOffice (docs/spec/shell.md, A file of a newer
   * version): with `failure`, it did not open; without, it opened read-only. The panel or
   * strip says so in the user's language, with a way to get the newer version.
   */
  newerFormat = $state<NewerFormat | undefined>()
  agentSessionId = crypto.randomUUID()
  agentSession = $state<AgentSession | undefined>()
  /** the session's code did not load: the dock shows the shell conversation instead */
  agentFailed = $state(false)
  agentLaunch = $state<AgentLaunchRequest | undefined>()
  agentMount?: WorkspaceAgentMount
  // docs/spec/shell.md, Save state: unsaved is only `editRev > savedRev`
  /** the editor's last reported revision (a legacy editor's changes counted here) */
  editRev = $state(0)
  /** the revision the tab's own file holds; -1: the document exists in no file yet */
  savedRev = $state(0)
  /** it was restored with unsaved edits, or without them: no `editRev` counts those */
  edited = false
  /** pressed or typed in since its last recovery copy: an edit still open is in no revision yet */
  touched = false
  /** after a slow copy, no other before this time (`performance.now()`) */
  copyRestsUntil = 0
  closed = false
  closing = false
  recovery = new RecoveryQueue(() => this.send({ type: 'stop-recovery-copy' }))
  /** the tab's recovery copy, never its own file (`file`): the 15 s capture skips a tab still at it */
  copy?: RecoveryCopy | undefined
  /** linked tabs' copies of work saved into this document, until its own copy or file holds it */
  handed: RecoveryCopy[] = []
  /**
   * A seeded tab's start (a template, a library piece, a duplicate, a newer file, an import
   * report): it has no own `file`, so its first Save asks where, starting from this one.
   */
  seed?: OfficeFile
  /** the file its work was made on, not always `file`'s bytes (a version Restore opened) */
  base?: SaveBase | undefined
  /**
   * What its next Save asks before it writes over the file; the session and its recovery copy keep
   * it. Null: the tab opened on a file just written where the user
   * picked it, so nothing its editor reports as it opens makes a Save ask.
   */
  asks?: SaveQuestions | null | undefined
  /** a rename still being stored, which may add a question */
  renaming?: Promise<void>
  /** a save took it without what its first file has and its editor did not open: a duplicate says so */
  lost = false
  /** the seed is a restored recovery copy: the start it was made from is gone (shell.md, Restore) */
  seedIsRecovery = false
  frame?: HTMLIFrameElement
  channel?: MessagePort
  /** the native spreadsheet engines its frame started, ended when the frame goes (native-compute.md, Sheets) */
  sheetsEngines?: Set<string>
  autosaveTimer?: number
  loadingTimer?: number
  /** the watch over an opening under the loading screen (tabs.ts, `watchOpening`) */
  openingTimer?: number
  lastAutosaveError?: string
  /** A new PDF made from these files (Home's PDF card took a drop); never recent files. */
  sources?: OfficeFile[]
  /**
   * A new blank document (no file, no template) whose editor has not reported a change since
   * it opened: a library item chosen from its editor takes its place without asking
   * (docs/spec/libraries.md, 3). Never true again once false, even after Undo.
   */
  untouched = false
  /** A new document starts from this template (editors with a template library). */
  template?: string
  /** the language its preview chose (docs/spec/shell.md, Home › Templates › Preview language) */
  templateLang?: string
  /**
   * The tab shows a real file's name: opened from disk or saved at least once.
   * Until then the shell's localized "Untitled …" wins over names editors invent.
   */
  named = false
  /**
   * The user named the tab (docs/spec/shell.md, Header › Tabs › Names): its title is the
   * document's name from now on, editors' title reports leave it, and saves use it.
   */
  renamed = false
  /**
   * What an outside AI tool opened or saved in this tab, until the app saves it: the recent-file
   * copy, which the tool's next save replaces so that the list keeps one, and the real path it
   * gave (bridge only), which answers `open_check` (docs/spec/agent-connector.md).
   */
  outside?: { fileId: string; path?: string | undefined } | undefined
  /**
   * The document came from a file (opened, dropped, restored or an AI output), not
   * created here: its dock warns once that a file's text can carry instructions.
   */
  fromFile = false
  /** the user chose this kind for the file (Open a file as hex): `EditorContext.chosen` */
  chosen = false
  /** the canvas of a new blank design (Home's Website & App card) */
  blank?: DesignBlank
  /**
   * The kind of document a design or Slides tab holds, for its tile: from the blank or
   * the file at first, then as the editor reports it (`EditorContext.onDocKind`).
   */
  docKind = $state<DesignBlank['kind']>()
  /** the document makes sound in the page: the tab shows a speaker (docs/spec/shell.md, Playing) */
  playing = $state(false)
  /**
   * what the editor plays, when it lets the tab control it: paused, position, length
   * (docs/spec/shell.md, Playback control on the tab); undefined while silent
   */
  playback = $state.raw<PlaybackDetail>()
  /** whether the editor offers annotate mode and whether it is on (`EditorContext.onAnnotate`) */
  annotate = $state.raw<AnnotateReport>()
  /**
   * what closing would stop: a long action the editor reports (`EditorContext.onBusy`);
   * closing asks first (docs/spec/shell.md, Long actions)
   */
  busy = $state<string | null>(null)
  /**
   * The file is edited in another window: this tab is read-only, with Edit here
   * (docs/spec/shell.md, Same file in several windows; workspace/file-lock.ts).
   */
  openElsewhere = $state(false)
  /** its edit (`editRev`) that no recovery copy held as another window took editing over */
  lostRev?: number | undefined
  /** opened to look at only: a git folder's Preview (docs/spec/git-folder.md) */
  readOnly = false
  /**
   * library items sent to this tab's editor and not answered yet, by their message id
   * (libraries.md, 3): one still here when the tab closes opens as a new file
   */
  libraryPending = new Map<string, LibraryInsertItem>()
  /**
   * items its editor took while the tab's close was under way: they open apart once the tab
   * is removed, and are forgotten when the close fails (the tab stays with them; review r7)
   */
  libraryTakenWhileClosing: LibraryInsertItem[] = []
  /** name, time and size of the file as opened: a second pick of it is this tab */
  /** what the opened file was, to find it again when it is picked a second time */
  openedAs?: { name: string; lastModified: number; size: number; digest: Promise<string> }
  /** the file as opened, before an editor converted it (a CSV Sheets keeps as a workbook) */
  source?: OfficeFile
  /** Slides: what opening a .pptx found, shown above the editor */
  importSummary = $state<ImportSummary | undefined>()
  /**
   * the formats Save As offers, when the editor writes more than its own; state, so the File
   * menu offer of a page editor follows them (they arrive after the offer is first made)
   */
  saveFormats = $state.raw<SaveFormat[] | undefined>()
  /** the extensions the editor's compare takes, lower case (docs/spec/version-history.md) */
  compareExtensions?: string[]
  /**
   * its file is in a git folder: saves are versions there (docs/spec/git-folder.md); state, so
   * a page editor's File menu offers Save with note once history is turned on
   */
  inGitFolder = $state(false)
  /**
   * The first version kept of a file: the copy its first save replaced, read before that save
   * wrote it and held until a record succeeds, so a failed one can be tried again
   * (docs/spec/version-history.md, What the first save replaced); none once one has.
   */
  firstVersion?: { fileId: string; replaced?: Promise<OfficeFile | undefined> } | undefined
  /**
   * A linked tab (docs/spec/shell.md, Linked tabs): its Save writes back into the part
   * `linkId` of the host tab's document. In memory only, never in the session.
   */
  link = $state<{ hostId: string; linkId: string; label: string }>()

  constructor(
    readonly id: string,
    readonly kind: EditorKind,
    title: string,
    file: OfficeFile | undefined,
    dirty: boolean,
  ) {
    this.title = title
    this.file = file
    this.dirty = dirty
  }

  /** The save state shown in the tab tooltip. */
  get status(): string {
    if (!this.mounted)
      return this.download === undefined ? t('statusOpening') : downloadCaption(this)
    if (this.saving) return t('statusSaving')
    if (this.dirty) return t('statusUnsaved')
    if (this.saveMethod === 'download') return t('statusDownloaded')
    if (this.saveMethod === 'file-system') return t('statusSaved')
    return t('statusClean')
  }

  send(message: ShellToEditor): void {
    // an open shell dialog keeps the focus: WebKit moves it out of a modal one for the inert
    // frame's focus call and leaves it on the body (docs/spec/shell.md, Focus)
    if (message.type === 'focus' && document.activeElement?.closest('dialog[open]')) return
    this.channel?.postMessage(message)
  }

  /** The file it opened becomes its seed: no file of its own, so its first Save asks where. */
  seedFromFile(): void {
    if (!this.file) return
    this.seed = this.file
    this.file = undefined
    this.base = undefined
  }
}

export const workspace = $state<{ tabs: Tab[]; active: string }>({ tabs: [], active: 'home' })
export const recent = $state<{
  files: RecentFile[]
  loaded: boolean
  unavailable: boolean
  /** ids of starred files, which stay on top and survive Clear history */
  starred: string[]
  sort: RecentSort
}>({
  files: [],
  loaded: false,
  unavailable: false,
  starred: [],
  sort: 'date',
})
/** Whether an AI provider is configured; editors hide all AI until it is. */
/** AI is configured; `pictures`: its model reads pictures (docs/spec/ai.md, Pictures). */
/** `direct`: the provider is an endpoint, not a local agent (docs/spec/ai-acp.md). */
/** `prompt`: the provider is copy prompt (docs/spec/ai-copy-prompt.md, 5). */
/** `makes`: what the provider makes on request (docs/spec/generated-pictures.md). */
export const ai = $state({
  available: false,
  pictures: true,
  direct: true,
  prompt: false,
  makes: 'none' as AiMakes,
})

export const requests = new Map<
  string,
  {
    tabId: string
    resolve: (file: OfficeFile) => void
    reject: (reason: Error) => void
    timer: number
    background: boolean
  }
>()
/** read by `restoreSession`, which yields to a navigation made meanwhile */
let navigationVersion = 0
let restoreFinished = false
let sessionTimer: number | undefined

/** Linked tabs' shell part, loaded when an editor first opens one (shell.md, Linked tabs). */
export const linkedTabs = () => import('../linked-tabs.svelte')

export const findTab = (id: string) => workspace.tabs.find((tab) => tab.id === id)
export const activeTab = () => findTab(workspace.active)
/** a tab with unsaved changes, or whose running action (a recording) leaving would stop */
export const hasUnsavedWork = () => workspace.tabs.some((tab) => tab.dirty || !!tab.busy)

/** A new tab made from a file or from pictures that only its first recovery copy keeps. */
const uncopiedStart = (tab: Tab) => !tab.copy && !tab.file && !!(tab.seed ?? tab.sources)

/** Whether a reload that asks nothing could lose something: then it is offered instead. */
export const reloadRisksWork = () => hasUnsavedWork() || workspace.tabs.some(uncopiedStart)

/** the saved session's tabs while `restoreSession` runs */
let restoringTabs: SessionTab[] = []

/**
 * The open tabs with the real path each knows, to answer `open_check`; a saved tab still
 * restoring counts as open (docs/spec/agent-connector.md, Open files).
 */
export function openTabPaths(): { tabId: string; title: string; dirty: boolean; path?: string }[] {
  const entry = (tabId: string, title: string, dirty: boolean, path: string | undefined) => ({
    tabId,
    title,
    dirty,
    ...(path ? { path } : {}),
  })
  return [
    ...workspace.tabs.map((tab) =>
      entry(
        tab.id,
        tab.title,
        tab.dirty,
        tab.outside?.path ?? (tab.file ? platform.files.path?.(tab.file.id) : undefined),
      ),
    ),
    ...restoringTabs
      .filter((saved) => !findTab(saved.id))
      .map((saved) =>
        entry(
          saved.id,
          saved.title,
          saved.dirty,
          platform.files.path?.(saved.ownId ?? saved.fileId),
        ),
      ),
  ]
}

/**
 * Move a tab to another place in the strip (docs/spec/shell.md, Tabs › Reordering). Only
 * the strip and the session follow; the panels keep `panelOrder`, so no editor reloads.
 */
export function moveTab(tab: Tab, index: number): void {
  const from = workspace.tabs.indexOf(tab)
  const to = Math.max(0, Math.min(index, workspace.tabs.length - 1))
  if (from < 0 || from === to) return
  const tabs = [...workspace.tabs]
  tabs.splice(from, 1)
  tabs.splice(to, 0, tab)
  workspace.tabs = tabs
  scheduleSession()
}

/** The editor panels, in the order their tabs were opened: moving a frame reloads it. */
export const panelOrder = (): Tab[] => [...workspace.tabs].sort((a, b) => a.seq - b.seq)

export function broadcast(message: ShellToEditor): void {
  for (const tab of workspace.tabs) tab.send(message)
}

export function activate(id: string, updateRoute = true): void {
  // A hash navigation already changed the address, but still takes priority over recovery.
  navigationVersion += 1
  if (id !== 'home' && !findTab(id)) id = 'home'
  // a page card's page shows only over Home and only from its own address
  if (id !== 'home' || updateRoute) ui.page = undefined
  if (workspace.active !== id) {
    const previous = activeTab()
    if (previous) dropAgentLaunch(previous)
    void previous?.agentMount?.deactivate()
    // behind, an editor rests (docs/spec/shell.md, Background tabs rest)
    previous?.send({ type: 'front', front: false })
    const next = findTab(id)
    next?.send({ type: 'front', front: true })
    if (next?.mounted) void prefetchEditor(next.kind)
  }
  workspace.active = id
  const tab = findTab(id)
  tab?.send({ type: 'focus' })
  if (id === 'home') void refreshRecent()
  // through the shell's history queue: never pushed onto an entry a Back is still leaving
  if (updateRoute)
    void historyStep(() => {
      if (location.hash !== `#/${id}`) history.pushState(null, '', `#/${id}`)
    })
  scheduleSession()
}

/** Same file in several windows (shell.md): the lock code loads with the session's first file. */
let fileLocks: Promise<(tabs: readonly Tab[]) => void> | undefined
function lockFiles(): void {
  if (!fileLocks && !workspace.tabs.some((tab) => tab.docId)) return
  // a named binding lets the dead-code check (knip) see the export in use
  fileLocks ??= import('./file-lock').then(({ syncFileLocks }) => syncFileLocks)
  void fileLocks.then(
    (sync) => sync(workspace.tabs),
    () => (fileLocks = undefined),
  )
}

/** A new document with edits that no recovery copy holds: a restored one has its copy. */
const noCopyYet = (tab: Tab): boolean => !tab.file && !tab.edited && tab.dirty && !tab.copy?.rev

/** The new tabs with no recovery copy yet, which the next start brings back empty. */
const emptyTabs = (): EmptyTab[] =>
  workspace.tabs
    .filter((tab) => !tab.docId && (tab.dirty || (reloading && !tab.sources)))
    .map(({ id, kind, title, blank, template, templateLang, dirty, renamed }) => ({
      id,
      kind,
      title,
      ...(dirty ? { edited: true } : {}),
      ...(renamed ? { renamed } : {}),
      ...(blank ? { blank } : {}),
      ...(template ? { template } : {}),
      ...(templateLang ? { templateLang } : {}),
    }))

function saveSession(): Promise<void> {
  clearTimeout(sessionTimer)
  lockFiles()
  const empty = emptyTabs()
  const session: SavedSession = {
    tabs: workspace.tabs
      .filter((tab) => tab.docId)
      .map((tab) => ({
        id: tab.id,
        kind: tab.kind,
        fileId: tab.docId!,
        ...(tab.file && tab.file.id !== tab.docId ? { ownId: tab.file.id } : {}),
        title: tab.title,
        dirty: tab.dirty,
        ...(tab.dirty && (tab.edited || tab.editRev > 0) ? { edited: true } : {}),
        ...(noCopyYet(tab) ? { uncopied: true } : {}),
        ...(tab.renamed ? { renamed: true } : {}),
        ...questionsOf(tab.asks ?? {}),
      })),
    active: workspace.active,
    ...(empty.length ? { empty } : {}),
  }
  return platform.settings
    .set('shell.session', session)
    .catch((error) =>
      notify(() => t('rememberTabsFailed', { error: messageForError(error) }), true),
    )
}

/** `now`: at once, and what it returns settles when the session is stored */
export function scheduleSession(now = false): Promise<void> | void {
  if (!restoreFinished) return
  clearTimeout(sessionTimer)
  if (now) return saveSession()
  sessionTimer = window.setTimeout(() => void saveSession(), 250)
}

// Set once the reader has confirmed a reload and its recovery copies are written, so the
// browser does not ask again for what those copies hold.
let reloading = false
/** the edits the reader agreed to lose with a reload: each tab's revision */
const givenUp = new WeakMap<Tab, number>()

/** The file is edited in another window: Edit here first (shell.md, Same file in several windows). */
export function refusedElsewhere(tab: Tab): boolean {
  if (tab.openElsewhere)
    notify(() => t('openElsewhereSaveBlocked', { name: tab.title }), { input: true })
  return tab.openElsewhere
}

/** Capture unsaved work before a reload the reader has confirmed. */
export async function prepareReload(): Promise<void> {
  await Promise.allSettled(
    workspace.tabs.filter((tab) => tab.dirty || uncopiedStart(tab)).map(autosave),
  )
  reloading = true
  // A new document joins the session only once its first recovery copy exists.
  if (restoreFinished) await saveSession()
}

/** How long a Reload waits for running saves, during which no recovery copy is made. */
const SAVES_WAIT_MS = 10_000

/**
 * Prepare a reload and say whether it may go: an edit no recovery copy holds is lost only when
 * the reader agrees (docs/spec/architecture.md, Unsaved work is never reloaded silently).
 */
export async function readyToReload(): Promise<boolean> {
  const until = Date.now() + SAVES_WAIT_MS
  while (workspace.tabs.some((tab) => tab.saveRunning) && Date.now() < until)
    await new Promise((resolve) => setTimeout(resolve, 100))
  const uncopied = () => workspace.tabs.filter((tab) => unsavedEdit(tab) || uncopiedStart(tab))
  await prepareReload()
  // a copy already being made, or an edit since, left some behind: once more
  if (uncopied().length) await prepareReload()
  const lost = uncopied()
  if (!lost.length) return true
  const revisions = lost.map((tab) => tab.editRev)
  const agreed = await askConfirm({
    title: t('reload'),
    message: t('reloadLosesWork', { names: lost.map((tab) => tab.title).join(', ') }),
    confirm: t('reload'),
  })
  if (agreed) lost.forEach((tab, i) => givenUp.set(tab, revisions[i]!))
  else reloading = false
  return agreed
}

export async function confirmReload(): Promise<boolean> {
  if (!hasUnsavedWork()) return true
  const message = workspace.tabs.flatMap((tab) => tab.busy ?? [])
  if (workspace.tabs.some((tab) => tab.dirty)) message.push(t('reloadConfirm'))
  return askConfirm({ title: t('reload'), message: message.join(' '), confirm: t('reload') })
}

/** Window-level listeners: editor handshakes, autosave cadence and leave-page protection. */
export function startWorkspace(): void {
  window.addEventListener('message', (event: MessageEvent<EditorToShell>) => {
    if (event.origin !== location.origin || event.data?.type !== 'ready') return
    const tab = workspace.tabs.find((candidate) => candidate.frame?.contentWindow === event.source)
    if (!tab || tab.channel || tab.closed) return
    connect(tab)
  })
  window.addEventListener('beforeunload', (event) => {
    // after a confirmed reload only an edit no recovery copy holds still asks: the page can
    // stay editable while the reload waits (for the newest service worker)
    const asks = (tab: Tab) => unsavedEdit(tab) && givenUp.get(tab) !== tab.editRev
    if (reloading ? workspace.tabs.some(asks) : hasUnsavedWork()) {
      event.preventDefault()
      event.returnValue = ''
    }
  })
  // Editors report each edit, so a tab with none since its last copy is not serialized
  // again (docs/spec/quality.md, Data safety); a hidden page also captures one touched since.
  // Each capture waits for input to rest, as an edit's does.
  watchInput(window, () => {
    const tab = activeTab()
    if (tab && !tab.frame) tab.touched = true
  })
  window.setInterval(() => {
    for (const tab of workspace.tabs)
      if (unsavedEdit(tab)) autosaveWhenIdle(tab, () => unsavedEdit(tab))
  }, 15_000)
  // File › Rename… in an editor in this page (an editor in a frame sends the command)
  window.addEventListener('gladoffice-rename-request', () => {
    const tab = activeTab()
    if (tab) beginRename(tab)
  })
  // File › Open folder… in an editor in this page (the desktop app; shell.md)
  window.addEventListener('gladoffice-open-folder-request', () => void openFolder())
  // File › Open from and Save to Google Drive in an editor in this page (cloud-storage.md)
  if (cloudHere) {
    window.addEventListener('gladoffice-open-from-cloud-request', () => void openFromCloud())
    window.addEventListener('gladoffice-save-to-cloud-request', () => {
      const tab = activeTab()
      if (tab) void saveToCloud(tab)
    })
  }
  // A command search entry "Save as <type>" in an editor in this page: Save As on that type
  // (command-search.md, Save as and export types; an editor in a frame sends the command)
  window.addEventListener('gladoffice-save-as-request', (event) => {
    const tab = activeTab()
    const format = (event as CustomEvent<{ format?: string } | null>).detail?.format
    if (tab) void saveTab(tab, true, format ? { preselect: format } : {})
  })
  // File › Save with note… in an editor in this page (docs/spec/git-folder.md)
  window.addEventListener('gladoffice-save-with-note-request', () => {
    const tab = activeTab()
    if (tab) void saveTab(tab, false, { askNote: true })
  })
  // File › Version history… in an editor in this page (docs/spec/version-history.md)
  window.addEventListener('gladoffice-version-history-request', () => {
    const tab = activeTab()
    if (tab) openVersionHistory(tab)
  })
  // File › New, New from template… and Open with in an editor in this page, likewise
  window.addEventListener('gladoffice-new-request', (event) => {
    if (!(event as CustomEvent<{ kind?: string } | null>).detail?.kind)
      void fileMenuNew(activeTab(), false)
  })
  window.addEventListener('gladoffice-new-template-request', () => {
    void fileMenuNew(activeTab(), true)
  })
  window.addEventListener('gladoffice-open-with-request', (event) => {
    const tab = activeTab()
    const kind = (event as CustomEvent<{ kind?: EditorKind } | null>).detail?.kind
    if (tab && kind) void openWith(tab, kind)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) for (const tab of workspace.tabs) void copyHidden(tab)
  })
}

/** Safari outside the installed app drops the copies after 7 days (docs/spec/quality.md). */
const withCopiesLimit = (text: string): string =>
  install.copiesExpire ? `${text} ${t('safariKeepsCopies')}` : text

/**
 * A tab restored on its stored file, or seeded when it had none, showing its recovery copy:
 * that copy is never its own file (docs/spec/shell.md, Save state). One marked `asNew` is no
 * version of the file: a document of its own, stored so before the old copy goes, in the editor
 * of its format (Restore).
 */
export async function restoredTab(
  kind: EditorKind,
  original: OfficeFile | undefined,
  recovery: OfficeFile | undefined,
  saved: SessionTab,
  show = false,
): Promise<Tab> {
  const old = recovery?.asNew && recovery
  if (old) {
    recovery = { ...old, id: crypto.randomUUID(), asNew: undefined }
    const stored = platform.autosave.put(recovery)
    // not stored (no room): the old copy stays, and is offered again
    await stored.then(() => platform.autosave.remove(old.id, old)).catch(() => {})
    original = undefined
    kind = kindForFile(old) ?? kind
    saved = { ...saved, title: fileNameFor(saved.title, old.name, true) }
  }
  const tab = createTab(kind, (original ?? recovery)!, saved, show)
  if (!original) {
    tab.seedFromFile()
    tab.seedIsRecovery = true
  }
  // the session may be older than the file's last Save As
  else if (!saved.renamed) tab.title = original.name
  // the name of a file, not only a recovery copy's (shell.md, Save as type)
  tab.named = !!original || !!old
  if (recovery) restoredFrom(tab, recovery)
  tab.edited = !!(saved.edited || recovery)
  return tab
}

/**
 * Recovery copies no restored tab claims, offered once in one notice (docs/spec/shell.md,
 * Recovery): Restore opens them all, Discard removes each one no window rewrote since.
 */
function offerRecovery(
  unclaimed: { recovery: OfficeFile; kind: EditorKind; original?: OfficeFile }[],
): void {
  const [first] = unclaimed
  notify(
    () =>
      withCopiesLimit(
        unclaimed.length === 1
          ? t('recoveryAvailable', { name: first!.recovery.name })
          : t('recoveryAvailableMany', { n: unclaimed.length }),
      ),
    false,
    [
      {
        label: () => t('restore'),
        run: async () => {
          for (const { recovery, kind, original } of unclaimed)
            await restoredTab(kind, original, recovery, {
              id: crypto.randomUUID(),
              kind,
              fileId: recovery.id,
              title: (original ?? recovery).name,
              dirty: true,
            })
        },
      },
      {
        label: () => t('discardRecovery'),
        run: () => {
          for (const { recovery } of unclaimed)
            void removeCopies(undefined, [{ file: recovery, rev: 0 }]).catch(() => {})
        },
      },
    ],
  )
}

/** Restore the previous session after the home page has painted. */
export async function restoreSession(startupRoute: string): Promise<void> {
  const navigationAtStart = navigationVersion
  // the tabs do not wait for the list, and the files an older app stored are read for it only
  // after the tabs' own: each reading holds up the next (docs/spec/shell.md, Recent files)
  let restored = () => {}
  void refreshRecent(new Promise((resolve) => (restored = resolve)))
  try {
    const session = await platform.settings.get<SavedSession>('shell.session', {
      tabs: [],
      active: 'home',
    })
    // their handles again, so `path` knows each file (a git folder's history, `open_check`)
    // before its tab is back
    await Promise.all(
      session.tabs.map((saved) =>
        platform.files.recall?.(saved.ownId ?? saved.fileId).catch(() => undefined),
      ),
    )
    restoringTabs = session.tabs
    // Even a warm cached document must not start an editor or WASM request
    // before the home page has painted.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    )
    let recovered = 0
    /** opened from the stored copy, as the file could not be read */
    const copies: string[] = []
    /** folders whose last save was cut off (gladdoc.md) */
    const cut: string[] = []
    /** opened without the edits a lost recovery copy held */
    const without: string[] = []
    const missing: string[] = []
    const empty = [...(session.empty ?? [])]
    // it stays in storage, and the others come back without it (shell.md, Recovery copies)
    const unreadable = (id: string, error: unknown) =>
      console.error(`GladOffice could not read the stored document ${id}`, error)
    const read = async (stored: SessionTab) => {
      // a tab an older version saved under a renamed kind id (shell.md, Stored data)
      const saved = { ...stored, kind: currentKind(stored.kind) }
      if (!editorKinds.includes(saved.kind)) return undefined
      const ownId = saved.ownId ?? saved.fileId
      const recovery = await platform.autosave.get(saved.fileId)
      // without unsaved work, as it is on disk now (shell.md, A file changed on disk)
      const disk = !recovery && !saved.dirty
      const original = await platform.files.get(ownId, { disk, quick: true })
      // a save wrote the file, storage kept the copy from before it, and the disk was not read
      const older =
        saved.unrecorded !== undefined &&
        !recovery &&
        !!original &&
        (await contentDigest(original.bytes)) !== saved.unrecorded
      return { saved, ownId, recovery, original, older }
    }
    // read together, so that files on a drive that does not answer are waited for once
    const reads = session.tabs.map((stored) =>
      read(stored).catch((error: unknown) => {
        unreadable(stored.fileId, error)
        missing.push(stored.title)
        return undefined
      }),
    )
    for (const reading of reads) {
      const found = await reading
      if (!found) continue
      const { saved, ownId, recovery, original, older } = found
      const file = recovery ?? original
      if (!file) {
        // still on disk, where only the user's click may read it (shell.md, Notices)
        if (await platform.files.recall?.(ownId)) missing.push(saved.title)
        // begun from a template or a library piece, and in no copy yet
        else if (saved.uncopied) empty.push(saved)
        continue
      }
      // a document that was never saved is unsaved work only if the session says so
      const dirty = saved.dirty || older || (!!original && hasRecoveryChanges(original, recovery))
      await restoredTab(saved.kind, original, recovery, { ...saved, dirty })
      if (older)
        notify(() => t('changedOnDiskOpen', { name: file.name }), false, [], { stay: true })
      else if (dirty && saved.edited && (!recovery || saved.uncopied)) without.push(file.name)
      else if (dirty) recovered += 1
      else if (platform.files.isUnreadCopy?.(file)) copies.push(file.name)
      else if (platform.files.isCutOff?.(file)) cut.push(file.name)
    }
    for (const { blank, template, templateLang, ...tab } of empty) {
      if (!editorKinds.includes(tab.kind)) continue
      createTab(
        tab.kind,
        undefined,
        { ...tab, fileId: '', dirty: false },
        false,
        template,
        blank,
        templateLang,
      )
      if (tab.edited) without.push(tab.title)
    }
    const unclaimed: Parameters<typeof offerRecovery>[0] = []
    for (const recovery of await platform.autosave.list(unreadable)) {
      if (workspace.tabs.some((tab) => tab.docId === recovery.id)) continue
      const original = await platform.files.get(recovery.id).catch((error: unknown) => {
        unreadable(recovery.id, error)
        return undefined
      })
      if (!hasRecoveryChanges(original, recovery)) continue
      const kind = (await routeFile(recovery))?.kind
      if (!kind) continue
      unclaimed.push({ recovery, kind, ...(original ? { original } : {}) })
    }
    if (unclaimed.length) offerRecovery(unclaimed)
    if (navigationVersion === navigationAtStart)
      activate(
        findTab(startupRoute) || startupRoute === 'home' ? startupRoute : session.active,
        false,
      )
    const parts: (() => string)[] = []
    if (recovered) parts.push(() => withCopiesLimit(t('restored', { n: recovered })))
    if (without.length) parts.push(() => t('openedWithoutChanges', { names: without.join(', ') }))
    if (copies.length) parts.push(() => t('openedStoredCopy', { names: copies.join(', ') }))
    if (cut.length) parts.push(() => t('openedCutOffSave', { names: cut.join(', ') }))
    const stay = without.length + copies.length + cut.length > 0
    if (parts.length) notify(() => parts.map((part) => part()).join(' '), false, [], { stay })
    if (missing.length)
      notify(() => t('tabsNotReopened', { names: missing.join(', ') }), false, [], { stay: true })
  } catch (error) {
    notify(() => t('restoreTabsFailed', { error: messageForError(error) }), true)
  } finally {
    restoreFinished = true
    restoringTabs = []
    restored()
    scheduleSession()
  }
}
