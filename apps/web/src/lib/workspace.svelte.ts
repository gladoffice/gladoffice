// SPDX-License-Identifier: Apache-2.0
// Tabs, files, saving, recovery and the session: everything the shell does with
// documents. Components only render this state and call these functions.
import {
  platform,
  copyOfficeFile,
  isBrowserLimit,
  isPlatformCancellation,
  SavePersistenceError,
  type DesignBlank,
  type EditorHandle,
  type EditorKind,
  type EditorContext,
  type ImportSummary,
  type OfficeFile,
  type SaveFormat,
  type SaveOptions,
} from '@gladoffice/platform'

export interface EditorModule {
  mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle>
}
import {
  editors,
  isViewer,
  editorKinds,
  fileKind,
  gladKind,
  hasTemplates,
  kindForFile,
  editorChoiceFor,
  NEW_DECK,
  rememberEditor,
  SCENE_LIST,
  supportedExtensions,
  tileKind,
  type ViewerKind,
} from '../file-kind'
import { messageForError } from './error-message'
import { copyTitle, fileNameFor, renamedTitle, stemOf } from '../doc-name'
import { errorDetails } from '@gladoffice/platform/error-report'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { fromTemplate, isTemplate } from '../templates'
import { asComposition, isComposition, type CompositionNote } from '../hyperframes'
import { FEATURE_SVG, FEATURE_VIDEO } from '@gladoffice/platform/features'
import { downloadEditor, prefetchEditor, watchActivity } from '../prefetch'
import { recordEditorUse } from '../editor-use'
import { currentKind } from '../renamed-kinds'
import {
  captureFailure,
  captureFailureError,
  type EditorToShell,
  type ShellToEditor,
} from '../protocol'
import {
  RecoveryQueue,
  hasRecoveryChanges,
  persistentStorageRequest,
  saveBeforeClose,
} from '../recovery'
import {
  currentSaveFormat,
  needsFreshSaveGesture,
  needsSaveFormatChoice,
  saveFormatList,
} from '../save-intent'
import { BackgroundCaptureDeferred } from '../capture-state'
import { keptStars, type RecentSort } from '../recent-order'
import { captureEditor } from '../capture-editor'
import { currentLang, t } from '../i18n/runtime.svelte'
import { notify } from './notices.svelte'
import { theme } from './theme.svelte'
import { routeFile } from '../route-file'
import { askClose, askConfirm, askGesture, askSaveFormat, askSaveGesture } from './dialogs.svelte'
import { ui } from './ui.svelte'
import { openMusicLibrary } from './music-library.svelte'
import { install } from './install.svelte'
import { errorDetailsCopied } from './bug-report'
import { pageBridge } from './page-bridge.svelte'
import { createEditorAgentEndpoint } from '../agent-endpoint'
import { createWorkspaceAgentMount, type WorkspaceAgentMount } from '../workspace-agent'
import { isStaleChunkError, STALE_BUILD_EVENT } from '../stale-build'
import type { AgentSession } from '@gladoffice/ai-web/agent-session'
import type {
  AgentLaunchRequest,
  EditorCapture,
  ExportMethod,
  SaveResult,
} from '@gladoffice/platform'

interface SessionTab {
  id: string
  kind: EditorKind
  fileId: string
  title: string
  dirty: boolean
  /** the user named the tab (`Tab.renamed`) */
  renamed?: boolean
}
interface SavedSession {
  tabs: SessionTab[]
  active: string
}

let tabsOpened = 0

/** how long a save runs before the editor shows "Saving…" too */
const SAVING_STATUS_DELAY = 1000

export class Tab {
  /** the order tabs were opened in, which the editor panels keep (moveTab) */
  readonly seq = ++tabsOpened
  title = $state('')
  /** Raw: a proxy could not be posted to an editor frame. */
  file = $state.raw<OfficeFile | undefined>()
  dirty = $state(false)
  mounted = $state(false)
  /** The editor shows its own opening progress, which the loading screen must not cover. */
  openingProgress = $state(false)
  /**
   * The share (0 to 1) of the editor's code downloaded, once the download has run for
   * 300 ms (docs/spec/shell.md, Opening); undefined otherwise.
   */
  download = $state<number | undefined>()
  /** Settles when the code the editor opens with is in the browser, or failed to come. */
  downloaded: Promise<void> = Promise.resolve()
  #saving = $state(false)
  #savingTimer: ReturnType<typeof setTimeout> | undefined
  #savingShown = false
  /**
   * A save is capturing or writing the file: the tab shows a busy ring, and past 1 s the
   * editor its "Saving…" status until it ends (docs/spec/shell.md, Saving shows on the
   * tab). While the user chooses (`saveOpen`) it is false.
   */
  get saving(): boolean {
    return this.#saving
  }
  set saving(value: boolean) {
    if (value === this.#saving) return
    this.#saving = value
    clearTimeout(this.#savingTimer)
    if (value)
      this.#savingTimer = setTimeout(() => {
        this.#savingShown = true
        this.send({ type: 'saving', status: t('statusSaving') })
      }, SAVING_STATUS_DELAY)
    else if (this.#savingShown) {
      this.#savingShown = false
      this.send({ type: 'saving' })
    }
  }
  /**
   * A save waits for the user: the Save-as-type dialog, the "ready to save" prompt or the
   * file picker is open. It blocks another save as `saving` does, but shows no ring.
   */
  saveOpen = $state(false)
  /** A save is running, in either phase: no second save, close or capture meanwhile. */
  get saveRunning(): boolean {
    return this.saving || this.saveOpen
  }
  saveMethod = $state<'file-system' | 'download' | undefined>()
  /**
   * Set when the editor could not start; the panel offers a retry. `true`: it did not
   * load in time (the panel says so in the current language); otherwise the reason.
   */
  failure = $state<string | true | undefined>()
  /** the stack of the error behind `failure`, for Copy error details (docs/spec/quality.md) */
  failureStack?: string | undefined
  /** the failure is a known browser limit: no Try again or bug report (shell.md, Opening) */
  failureLimit = $state(false)
  /** Mount identity is never saved or restored with a tab. */
  agentSessionId = crypto.randomUUID()
  agentSession = $state<AgentSession | undefined>()
  agentLaunch = $state<AgentLaunchRequest | undefined>()
  agentMount?: WorkspaceAgentMount
  generation = 0
  /** the `generation` the last recovery copy holds: the 15 s capture skips a tab still at it */
  copiedGeneration = -1
  closed = false
  closing = false
  recovery = new RecoveryQueue()
  recoveryFile?: OfficeFile
  frame?: HTMLIFrameElement
  channel?: MessagePort
  autosaveTimer?: number
  loadingTimer?: number
  lastAutosaveError?: string
  /** A new PDF made from these files (Home's PDF card took a drop); never recent files. */
  sources?: OfficeFile[]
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
   * The real path an outside tool gave with `file_open` or `document_mark_saved`
   * (bridge only): kept only to answer `open_check` (docs/spec/agent-connector.md).
   */
  agentPath?: string
  /**
   * The document came from a file (opened, dropped, restored or an AI output), not
   * created here: its dock warns once that a file's text can carry instructions.
   */
  fromFile = false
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
   * what closing would stop: a long action the editor reports (`EditorContext.onBusy`);
   * closing asks first (docs/spec/shell.md, Long actions)
   */
  busy = $state<string | null>(null)
  /** name, time and size of the file as opened: a second pick of it is this tab */
  /** what the opened file was, to find it again when it is picked a second time */
  openedAs?: { name: string; lastModified: number; size: number; digest: Promise<string> }
  /** the file as opened, before an editor converted it (a CSV Sheets keeps as a workbook) */
  source?: OfficeFile
  /** Slides: what opening a .pptx found, shown above the editor */
  importSummary = $state<ImportSummary | undefined>()
  /** the next save asks where, even for an opened file (a rebuilt .pptx) */
  saveAsFirst = false
  /**
   * The tab was reopened on the file its editor just wrote, where the user picked it (a
   * cross-format Save As): an import report does not make its next save ask where.
   */
  reopenedOnSave = false
  /** the formats Save As offers, when the editor writes more than its own */
  saveFormats?: SaveFormat[]
  /**
   * A linked tab (docs/spec/shell.md, Linked tabs): its Save writes back into the part
   * `linkId` of the host tab's document. In memory only, never in the session.
   */
  link = $state<{ hostId: string; linkId: string; label: string }>()
  /**
   * The recent-file copy of what an outside AI tool opened or saved in this tab
   * (`markTabSaved`): its next save replaces it, so the recent list keeps one.
   */
  outsideFileId?: string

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
    this.channel?.postMessage(message)
  }
}

export const workspace = $state<{ tabs: Tab[]; active: string }>({ tabs: [], active: 'home' })
export const recent = $state<{
  files: OfficeFile[]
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
export const ai = $state({ available: false, pictures: true })

const requests = new Map<
  string,
  {
    tabId: string
    resolve: (file: OfficeFile) => void
    reject: (reason: Error) => void
    timer: number
    background: boolean
  }
>()
let navigationVersion = 0
let restoreFinished = false
let sessionTimer: number | undefined
let opening = false
// Set once the reader has confirmed a reload, so the browser does not ask again.
let reloading = false

/** Linked tabs' shell part, loaded when an editor first opens one (shell.md, Linked tabs). */
const linkedTabs = () => import('./linked-tabs.svelte')

export const findTab = (id: string) => workspace.tabs.find((tab) => tab.id === id)
export const activeTab = () => findTab(workspace.active)
export const hasUnsavedWork = () => workspace.tabs.some((tab) => tab.dirty)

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
  // the Other viewers page shows only over Home and only from its own address
  if (id !== 'home' || updateRoute) ui.viewers = false
  if (workspace.active !== id) {
    const previous = activeTab()
    if (previous) dropAgentLaunch(previous)
    void previous?.agentMount?.deactivate()
  }
  workspace.active = id
  const tab = findTab(id)
  tab?.send({ type: 'focus' })
  if (id === 'home') void refreshRecent()
  if (updateRoute && location.hash !== `#/${id}`) history.pushState(null, '', `#/${id}`)
  scheduleSession()
}

function saveSession(): Promise<void> {
  clearTimeout(sessionTimer)
  const session: SavedSession = {
    tabs: workspace.tabs
      .filter((tab) => tab.file)
      .map((tab) => ({
        id: tab.id,
        kind: tab.kind,
        fileId: tab.file!.id,
        title: tab.title,
        dirty: tab.dirty,
        ...(tab.renamed ? { renamed: true } : {}),
      })),
    active: workspace.active,
  }
  return platform.settings
    .set('shell.session', session)
    .catch((error) =>
      notify(() => t('rememberTabsFailed', { error: messageForError(error) }), true),
    )
}

function scheduleSession(): void {
  if (!restoreFinished) return
  clearTimeout(sessionTimer)
  sessionTimer = window.setTimeout(() => void saveSession(), 250)
}

/** A capture fails after 120 s without an answer or a progress report from the editor. */
function armCaptureTimeout(requestId: string): void {
  const request = requests.get(requestId)
  if (!request) return
  clearTimeout(request.timer)
  request.timer = window.setTimeout(() => {
    requests.delete(requestId)
    request.reject(new Error(t('editorTimeout')))
  }, 120_000)
}

/** One capture at a time per tab: recovery copies queue, and a save pauses that queue. */
export function serialize(
  tab: Tab,
  background = false,
  format?: string,
  agent = false,
): Promise<OfficeFile> {
  if (!tab.mounted || !tab.channel || tab.closed)
    return Promise.reject(new Error(t('editorNotReady')))
  const requestId = crypto.randomUUID()
  return new Promise<OfficeFile>((resolve, reject) => {
    requests.set(requestId, { tabId: tab.id, resolve, reject, timer: 0, background })
    armCaptureTimeout(requestId)
    tab.send({
      type: 'serialize',
      requestId,
      background,
      ...(format ? { format } : {}),
      ...(agent ? { agent } : {}),
    })
  })
}

/**
 * The tab shows its recovery copy: that copy is its last one, so it is captured again only
 * after an edit (docs/spec/quality.md, Recovery copies).
 */
function restoredFrom(tab: Tab, recovery: OfficeFile): void {
  tab.recoveryFile = recovery
  tab.copiedGeneration = tab.generation
}

const keepStorage = persistentStorageRequest(globalThis.navigator?.storage)

/** @public tests reach it through `typeof import()` */
export function autosave(tab: Tab): Promise<void> {
  // a viewer never edits its file: nothing to recover (docs/spec/viewers.md)
  if (tab.closed || tab.closing || !tab.mounted || tab.saveRunning || isViewer(tab.kind))
    return Promise.resolve()
  return tab.recovery.run(() => persistRecovery(tab))
}

async function persistRecovery(tab: Tab): Promise<void> {
  try {
    const generation = tab.generation
    const file = await serialize(tab, true)
    if (tab.closed) return
    await platform.autosave.put(file)
    tab.recoveryFile = file
    tab.copiedGeneration = generation
    void keepStorage()
    tab.file = file
    tab.lastAutosaveError = undefined
    scheduleSession()
  } catch (error) {
    // an editor that cannot capture now (busy, or edits still landing) is asked again later
    if (error instanceof BackgroundCaptureDeferred || isPlatformCancellation(error)) return
    const message = messageForError(error)
    if (message !== tab.lastAutosaveError)
      notify(() => t('recoveryFailed', { name: tab.title, error: message }), true)
    tab.lastAutosaveError = message
  }
}

/** What a finished save says: written, downloaded, or downloaded because the picker failed. */
function savedNotice(result: SaveResult | undefined, name: string): string {
  if (result?.pickerFailed) return t('pickerFailedDownload', { name })
  return result?.method === 'download'
    ? t('downloadStartedFor', { name })
    : t('savedName', { name })
}

function saveWithUserGesture(
  file: OfficeFile,
  options: SaveOptions,
  signal?: AbortSignal,
): Promise<OfficeFile> {
  const nativePicker =
    typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  if (!needsFreshSaveGesture(nativePicker, navigator.userActivation))
    return platform.files.save(file, options)
  // the "ready to save" prompt waits for the user, as the picker does
  options.onPick?.()
  return askSaveGesture(file, options, signal)
}

function exportWithUserGesture(file: OfficeFile, signal?: AbortSignal): Promise<ExportMethod> {
  const nativePicker =
    typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  if (!needsFreshSaveGesture(nativePicker, navigator.userActivation))
    return platform.files.export(file)
  return askGesture(file.name, () => platform.files.export(file), signal)
}

/**
 * An editor's export, written by the shell (docs/spec/shell.md, Exports): true when
 * written, false when the user closed the dialog; never a save or a recent file.
 * `signal` closes the "ready to save" prompt (an AI export the user stopped).
 */
export async function exportFromEditor(file: OfficeFile, signal?: AbortSignal): Promise<boolean> {
  try {
    const method = await exportWithUserGesture(file, signal)
    notify(
      method === 'picker-failed'
        ? t('pickerFailedDownload', { name: file.name })
        : method === 'download'
          ? t('downloadStartedFor', { name: file.name })
          : t('savedName', { name: file.name }),
    )
    return true
  } catch (error) {
    if (isPlatformCancellation(error)) return false
    // in the UI language, as an island's export failure (a wrong extension, a denied write)
    throw new Error(messageForError(error), { cause: error })
  }
}

/** An island's export: the shell writes it and tells the editor how it went. */
async function exportForTab(tab: Tab, requestId: string, file: OfficeFile): Promise<void> {
  try {
    const saved = await exportFromEditor(file)
    tab.send({ type: 'exported', requestId, outcome: saved ? 'saved' : 'canceled' })
  } catch (error) {
    tab.send({ type: 'exported', requestId, outcome: 'failed', message: messageForError(error) })
  }
}

/**
 * Remove the recovery copy this tab wrote or opened, only while it is still that copy:
 * another window may have replaced it with newer work. A failure is reported, never thrown.
 */
export async function removeOwnRecovery(tab: Tab): Promise<void> {
  const own = tab.recoveryFile
  if (!own) return
  try {
    await platform.autosave.remove(own.id, own)
    if (tab.recoveryFile === own) tab.recoveryFile = undefined
  } catch (error) {
    notify(() => t('removeRecoveryFailed', { error: messageForError(error) }), true)
  }
}

/** kinds whose Save As in another format writes a copy (owner decision, 2026-11-13) */
const KEEPS_DOCUMENT = new Set<EditorKind>(['image', 'audio', 'music'])

/** The tab's Save As format now: its file's, else the editor's first (default) one. */
export function currentTabFormat(tab: Tab): SaveFormat | undefined {
  // an unsaved document is in the editor's first (default) format; an editor that
  // opened its file as a copy in another format (Sheets' .xlsx of an .xls) names it
  return (
    tab.saveFormats &&
    (currentSaveFormat(tab.saveFormats, tab.title) ??
      currentSaveFormat(tab.saveFormats, tab.file?.name) ??
      tab.saveFormats[0])
  )
}

/**
 * Save the tab. `format` (a Save As format id) is chosen without the type dialog and
 * `signal` closes a "ready to save" prompt: both for the workspace control
 * (docs/spec/agent-rpc.md, Workspace control).
 */
export async function saveTab(
  tab: Tab,
  saveAs = false,
  options: { format?: string; signal?: AbortSignal; agent?: boolean } = {},
): Promise<boolean> {
  if (tab.closed || tab.closing || !tab.mounted || tab.saveRunning) return false
  // a linked tab's Save writes back into its host (docs/spec/shell.md, Linked tabs)
  if (tab.link && !saveAs) return (await linkedTabs()).saveLinked(tab)
  // a viewer's Save is Save As: it only converts (docs/spec/viewers.md, The viewer frame)
  const viewer = isViewer(tab.kind)
  if (viewer) saveAs = true
  // a viewer with no format to convert to (the hex viewer) has nothing to save
  if (viewer && !tab.saveFormats?.length) return false
  // the user chooses (no ring) or the shell works (the ring); either blocks another save
  const choosing = (open: boolean) => {
    tab.saveOpen = open
    tab.saving = !open
  }
  choosing(true)
  let reopen: OfficeFile | undefined
  try {
    // Save As › Save as type: chosen before the editor serializes (docs/spec/shell.md)
    const current = currentTabFormat(tab)
    const format = options.format
      ? tab.saveFormats?.find((entry) => entry.id === options.format)
      : viewer || needsSaveFormatChoice(saveAs, tab.saveFormats)
        ? await askSaveFormat(tab.title, tab.saveFormats!, current, tab.kind)
        : undefined
    // waits for a recovery capture in flight
    await tab.recovery.pause()
    choosing(false)
    // the tab's busy ring paints before the editor starts its capture
    await nextPaint()
    const generation = tab.generation
    // what a Save As in another format changed, in the user's language; not file data
    const {
      notices = [],
      saveAsFormat,
      ...file
    } = (await serialize(tab, false, format?.id, options.agent)) as EditorCapture
    // A loss warning inside the editor can choose another advertised format.
    const target = saveAsFormat
      ? tab.saveFormats?.find((entry) => entry.id === saveAsFormat)
      : format
    const changedFormat = target && current && target.id !== current.id
    // Image, Audio and Music keep their document: another format is written as a copy,
    // unless the tab has no file of its own yet (docs/spec/shell.md, Save as type)
    const keeps = changedFormat && KEEPS_DOCUMENT.has(tab.kind)
    // a tab seeded with a file it never saved (a library piece, a template, a duplicate)
    // has nothing to keep yet
    const copy = viewer || target?.export || (keeps && tab.file && !tab.saveAsFirst)
    // a copy is stored under its own id, never over the tab's file (docs/spec/shell.md)
    const written = copy ? { ...file, id: crypto.randomUUID() } : file
    const saved = await saveWithUserGesture(
      // a tab the user named saves under its name (docs/spec/shell.md, Tabs › Names)
      tab.renamed ? { ...written, name: fileNameFor(tab.title, file.name, tab.named) } : written,
      {
        saveAs: saveAs || tab.saveAsFirst || !!changedFormat,
        ...(target ? { extensions: target.extensions } : {}),
        onPick: () => choosing(true),
        onWrite: () => choosing(false),
      },
      options.signal,
    )
    if (copy) {
      // the converted file is written like a cross-format Save As, and the tab stays on
      // the file it opened (a viewer's; an export format's, such as an icon too small to
      // hold the picture: docs/spec/image-editor.md, ICO out; a media editor's copy)
      const result = platform.files.lastSaveResult(saved.id)
      notify(savedNotice(result, saved.name))
      for (const notice of notices) notify(notice)
      void refreshRecent()
      return true
    }
    tab.saveAsFirst = false
    // This tab's recovery copies predate this save (the queue is paused), so its last
    // one may not come back over the saved file; an edit made since is copied again in
    // `finally`. A copy another window wrote since is newer work and stays.
    if (tab.generation === generation) await removeOwnRecovery(tab)
    // another format: the tab now edits the saved file, reopened in its place
    if (changedFormat && !keeps) {
      if (tab.generation === generation) reopen = saved
      else tab.saveAsFirst = true
    }
    tab.file = saved
    tab.title = saved.name
    tab.named = true
    // the app saved it somewhere of its own: the outside tool's path is not this file's now
    tab.agentPath = undefined
    if (tab.generation === generation) tab.dirty = false
    const result = platform.files.lastSaveResult(saved.id)
    tab.saveMethod = result?.method
    tab.send({ type: 'saved', file: saved, result, clean: !tab.dirty })
    notify(savedNotice(result, saved.name))
    for (const notice of notices) notify(notice)
    scheduleSession()
    void refreshRecent()
    return true
  } catch (error) {
    if (error instanceof SavePersistenceError) {
      const { method } = error.result
      notify(
        () =>
          t(method === 'download' ? 'downloadedButNoRecovery' : 'savedButNoRecovery', {
            error: messageForError(error),
          }),
        true,
      )
    } else if (!isPlatformCancellation(error))
      notify(() => t('saveFailed', { name: tab.title, error: messageForError(error) }), true)
    return false
  } finally {
    tab.saveOpen = false
    tab.saving = false
    tab.recovery.resume()
    if (tab.dirty && !tab.closed) void autosave(tab)
    if (reopen) void reopenTab(tab, tab.kind, reopen, true)
  }
}

/**
 * The tab's content in a Save As format, written nowhere (a conversion, or bytes for an
 * outside AI tool): the tab's file and saved state stay as they are.
 */
export async function captureTab(
  tab: Tab,
  format?: string,
  agent = false,
): Promise<EditorCapture> {
  if (tab.closed || tab.closing || !tab.mounted || tab.saveRunning)
    throw new Error(t('editorNotReady'))
  await tab.recovery.pause()
  try {
    return (await serialize(tab, false, format, agent)) as EditorCapture
  } finally {
    tab.recovery.resume()
  }
}

/**
 * A save an outside AI tool made (docs/spec/agent-rpc.md, Workspace control): it took the
 * tab's content when the tab's change counter was `generation` and wrote `file` where it
 * chose. The tab takes the file as its saved state, as a recent file with no file handle
 * (the browser cannot write that place, so the next Save in the app asks where), and is
 * clean unless it was edited since.
 */
export async function markTabSaved(tab: Tab, file: OfficeFile, generation: number): Promise<void> {
  if (tab.closed || tab.closing || !tab.mounted || tab.saveRunning)
    throw new Error(t('editorNotReady'))
  tab.saving = true
  try {
    await tab.recovery.pause()
    const stored = await platform.files.fromFile(
      new File([file.bytes as Uint8Array<ArrayBuffer>], file.name, { type: file.mimeType }),
    )
    const unchanged = tab.generation === generation
    if (unchanged) await removeOwnRecovery(tab)
    const previous = tab.outsideFileId
    tab.outsideFileId = stored.id
    tab.file = stored
    tab.title = stored.name
    tab.named = true
    if (unchanged) tab.dirty = false
    tab.saveMethod = 'file-system'
    tab.send({ type: 'saved', file: stored, clean: !tab.dirty })
    notify(t('savedName', { name: stored.name }))
    if (previous && previous !== stored.id) void platform.files.forget([previous])
    scheduleSession()
    void refreshRecent()
  } finally {
    tab.saving = false
    tab.recovery.resume()
    if (tab.dirty && !tab.closed) void autosave(tab)
  }
}

let closing = false
/** Close a tab; `discard` drops unsaved changes without asking (an AI told to discard them). */
export async function closeTab(tab: Tab, options: { discard?: boolean } = {}): Promise<void> {
  if (tab.closed || tab.closing || tab.saveRunning || closing) return
  // a long action that closing would stop asks first (shell.md, Long actions)
  if (tab.busy && !options.discard) {
    closing = true
    const close = await askConfirm({
      title: t('closeTab', { name: tab.title }),
      message: tab.busy,
      confirm: t('linkedCloseAnyway'),
    }).finally(() => (closing = false))
    if (!close || tab.closed) return
  }
  // a host whose linked tabs have unsaved changes asks first (shell.md, Linked tabs)
  const unsavedLinks = workspace.tabs.filter(
    (other) => other.link?.hostId === tab.id && other.dirty,
  )
  if (unsavedLinks.length && !options.discard) {
    closing = true
    const close = await (
      await linkedTabs()
    )
      .confirmCloseHost(tab, unsavedLinks)
      .finally(() => (closing = false))
    if (!close || tab.closed) return
  }
  if (tab.dirty) {
    closing = true
    const answer = options.discard
      ? 'discard'
      : await askClose(tab.title).finally(() => (closing = false))
    closing = false
    if (
      answer === 'cancel' ||
      (answer === 'save' &&
        !(await saveBeforeClose(
          () => saveTab(tab),
          () => tab.dirty,
        )))
    )
      return
    if (answer === 'discard') {
      tab.closing = true
      try {
        // only this tab's copy: another window may hold newer work on the same file
        await tab.recovery.discard(async () => {
          const own = tab.recoveryFile
          if (own) await platform.autosave.remove(own.id, own)
        })
      } catch (error) {
        notify(() => t('removeRecoveryFailed', { error: messageForError(error) }), true)
        tab.closing = false
        return
      }
    }
  } else if (tab.file) {
    // Only this tab's last capture can be discarded; another window may have replaced it.
    tab.closing = true
    try {
      await tab.recovery.discard(async () => {
        const file = tab.recoveryFile
        if (file) await platform.autosave.remove(file.id, file)
      })
    } catch (error) {
      notify(() => t('removeRecoveryFailed', { error: messageForError(error) }), true)
    }
  }
  tab.closing = true
  await tab.agentMount?.dispose()
  removeTab(tab)
}

/** Teardown is best effort after the tab-list commit; it cannot undo removal. */
function finalizeRemovedTab(tab: Tab): void {
  const safely = (action: () => unknown) => {
    try {
      action()
    } catch {
      /* Continue disposing the other resources. */
    }
  }
  safely(() => tab.recovery.close())
  clearTimeout(tab.autosaveTimer)
  clearTimeout(tab.loadingTimer)
  safely(() => tab.send({ type: 'dispose' }))
  safely(() => tab.channel?.close())
  for (const [id, request] of requests) {
    if (request.tabId !== tab.id) continue
    clearTimeout(request.timer)
    request.reject(new Error(t('tabClosed')))
    requests.delete(id)
  }
}

/** Called after user close approval. */
function removeTab(tab: Tab): void {
  if (tab.closed) return
  tab.closed = true
  workspace.tabs = workspace.tabs.filter((other) => other !== tab)
  finalizeRemovedTab(tab)
  if (workspace.tabs.some((other) => other.link?.hostId === tab.id))
    void linkedTabs().then((linked) => linked.hostClosed(tab))
  if (workspace.active === tab.id) activate(workspace.tabs.at(-1)?.id ?? 'home')
  scheduleSession()
}

/**
 * Close a tab (asking about unsaved changes) and open its file again in its place;
 * `saved` when `from` is the file the tab just saved in another format.
 */
async function reopenTab(
  tab: Tab,
  kind: EditorKind,
  from?: OfficeFile,
  saved = false,
): Promise<void> {
  const file = from ?? tab.file
  if (!file) return
  const index = workspace.tabs.indexOf(tab)
  await closeTab(tab)
  if (findTab(tab.id)) return
  // after Discard the tab's file is its last recovery capture; the stored file wins
  const current = tab.file ?? file
  const next = createTab(
    kind,
    from ?? (await platform.files.get(current.id).catch(() => undefined)) ?? current,
  )
  next.reopenedOnSave = saved
  workspace.tabs.splice(workspace.tabs.indexOf(next), 1)
  workspace.tabs.splice(Math.min(index, workspace.tabs.length), 0, next)
}

/** Open a file in its format's other editor, and open that format there from now on. */
export async function reopenIn(tab: Tab, kind: EditorKind): Promise<void> {
  // the format is the file's as opened: an editor may keep it as something else (Sheets
  // keeps a CSV as a workbook), and the other editor gets the file as it was opened
  const opened = tab.source ?? tab.file
  const choice = opened && editorChoiceFor(opened.name)
  const keptAs = tab.file && choice && !choice.test(tab.file.name)
  const file = keptAs ? opened : tab.file
  await reopenTab(tab, kind, keptAs ? opened : undefined)
  if (choice && workspace.tabs.some((other) => other.kind === kind && other.file?.id === file?.id))
    rememberEditor(choice, kind)
}

/**
 * What a tab's File menu offers (docs/spec/shell.md, New and Open with): New from template…
 * in an editor with a template library, and the editors of the document's format as
 * opened, when more than one opens it.
 */
export function fileMenuState(
  tab: Tab,
): Omit<Extract<ShellToEditor, { type: 'file-menu' }>, 'type'> {
  const opened = tab.source ?? tab.file
  const editors = (opened && editorChoiceFor(opened.name)?.editors) || []
  return {
    fromTemplate: hasTemplates(tileKind(tab.kind, tab.docKind)),
    // the SVG Vector editor opens an SVG asset as a new document (svg-editor.md, SVG assets)
    ...(FEATURE_SVG && tab.kind === 'svg' ? { fromAsset: true } : {}),
    openWith: editors.includes(tab.kind)
      ? editors.map((kind) => ({ kind, label: t(`label_${kind}`), current: kind === tab.kind }))
      : [],
  }
}

/** File › Open with: the tab's document in another editor of its format, remembered. */
async function openWith(tab: Tab, kind: EditorKind): Promise<void> {
  const opened = tab.source ?? tab.file
  const choice = opened && editorChoiceFor(opened.name)
  if (!choice?.editors.includes(kind) || kind === tab.kind) return
  await reopenIn(tab, kind)
}

/**
 * Home's Open with on a recent file: the file in the chosen editor of its format, which
 * the format opens in from now on; a file already open in a tab reopens in its place.
 */
export async function openFileWith(file: OfficeFile, kind: EditorKind): Promise<void> {
  const choice = editorChoiceFor(file.name)
  if (!choice?.editors.includes(kind)) return
  const open = workspace.tabs.find((tab) => tab.file?.id === file.id)
  if (open) {
    if (open.kind === kind) activate(open.id)
    else await openWith(open, kind)
    return
  }
  rememberEditor(choice, kind)
  await openFile(file)
}

/** File › New and New from template… (new-link.svelte.ts, loaded with Home). */
export async function fileMenuNew(tab: Tab | undefined, fromTemplate: boolean): Promise<void> {
  // a viewer has no new document (docs/spec/viewers.md, The viewer frame)
  if (!tab || isViewer(tab.kind)) return
  const { newLike, newFromTemplateLike } = await import('./new-link.svelte')
  if (fromTemplate) newFromTemplateLike(tab)
  else newLike(tab)
}

/** File › Rename… or the tab menu's Rename: the tab's name becomes a field (Header.svelte). */
export function beginRename(tab: Tab): void {
  if (workspace.active !== tab.id) activate(tab.id)
  ui.renaming = tab.id
}

/**
 * Give the tab the name the user typed (docs/spec/shell.md, Header › Tabs › Names): the
 * tab, the editor, the session and the next save take it at once, and a stored file takes
 * it too, on disk where the browser can rename the file.
 */
export async function renameTab(tab: Tab, input: string): Promise<void> {
  const title = renamedTitle(tab.title, input, tab.named)
  if (!title || title === tab.title) return
  tab.title = title
  tab.renamed = true
  tab.send({ type: 'rename', name: stemOf(title, tab.named) })
  scheduleSession()
  const file = tab.file
  if (!file) return
  const name = fileNameFor(title, file.name, tab.named)
  tab.file = { ...file, name }
  try {
    const outcome = (await platform.files.rename?.(file.id, name)) ?? 'none'
    if (outcome === 'moved') notify(() => t('renamedOnDisk', { name }))
    else if (outcome === 'save-as') {
      tab.saveAsFirst = true
      notify(() => t('renameSavesAnew', { name }))
    }
  } catch (error) {
    notify(() => t('storageUnavailable', { error: messageForError(error) }), true)
  }
  void refreshRecent()
}

/**
 * The tab menu's Duplicate: the document as it is now, in a new unsaved tab beside it
 * named "… (copy)", with no file behind it (docs/spec/shell.md, Tab menu).
 */
export async function duplicateTab(tab: Tab): Promise<Tab | undefined> {
  let capture: OfficeFile
  try {
    const { notices: _notices, saveAsFormat: _format, ...file } = await captureTab(tab)
    capture = file
  } catch (error) {
    notify(() => t('duplicateFailed', { name: tab.title, error: messageForError(error) }), true)
    return
  }
  const title = copyTitle(tab.title, tab.named, (name) => t('copyName', { name }))
  const copy = createTab(tab.kind, {
    ...capture,
    id: crypto.randomUUID(),
    name: fileNameFor(title, capture.name, tab.named),
    lastModified: Date.now(),
  })
  copy.title = title
  copy.named = tab.named
  copy.renamed = true
  copy.dirty = true
  // never saved: its first save asks where and, in another format, makes the file its own
  copy.saveAsFirst = true
  copy.fromFile = tab.fromFile
  copy.docKind = tab.docKind
  copy.openedAs = undefined
  copy.source = undefined
  moveTab(copy, workspace.tabs.indexOf(tab) + 1)
  return copy
}

/** Close these tabs one after another, each asking about its changes; Cancel stops there. */
async function closeTabs(tabs: Tab[]): Promise<void> {
  for (const tab of tabs) {
    await closeTab(tab)
    if (findTab(tab.id)) return
  }
}
/** The tab menu's Close other tabs. */
export const closeOtherTabs = (tab: Tab): Promise<void> =>
  closeTabs(workspace.tabs.filter((other) => other !== tab))
/** The tab menu's Close tabs to the right (in the strip's order). */
export const closeTabsToTheRight = (tab: Tab): Promise<void> =>
  closeTabs(workspace.tabs.slice(workspace.tabs.indexOf(tab) + 1))

/** Close a tab that failed to start and open the same file again. */
export function retryTab(tab: Tab): void {
  const { file, kind, template, templateLang } = tab
  void closeTab(tab).then(() => {
    if (!findTab(tab.id)) createTab(kind, file, undefined, true, template, undefined, templateLang)
  })
}

export function createTab(
  kind: EditorKind,
  file?: OfficeFile,
  saved?: SessionTab,
  activateOnCreate = true,
  template?: string,
  blank?: DesignBlank,
  templateLang?: string,
): Tab {
  if (file) {
    const existing = workspace.tabs.find((tab) => tab.file?.id === file.id)
    if (existing) {
      if (activateOnCreate) activate(existing.id)
      return existing
    }
  }
  // the installed app's metered prefetch follows this browser's own use (shell.md, Home)
  if (!saved) recordEditorUse(kind)
  const tab = new Tab(
    saved?.id ?? crypto.randomUUID(),
    kind,
    // a viewer always holds a file (docs/spec/viewers.md, The viewer frame)
    saved?.title ?? file?.name ?? t(isViewer(kind) ? `label_${kind}` : `untitled_${kind}`),
    // A file from a reactive list (Home's recent files) is a $state proxy, which
    // postMessage cannot clone: the editor frame would never initialize.
    file && copyOfficeFile(file),
    saved?.dirty ?? false,
  )
  tab.renamed = !!saved?.renamed
  tab.template = template
  tab.templateLang = template ? templateLang : undefined
  // a new deck, however it was started, is named as its tab (docs/spec/editors.md)
  tab.blank =
    blank ??
    (kind === 'slides' && !file && !template
      ? { ...NEW_DECK, name: t('untitled_slides') }
      : undefined)
  if (tab.blank?.name && !saved) tab.title = tab.blank.name
  tab.docKind = tab.blank?.kind ?? (kind === 'design' && file ? gladKind(file.bytes) : undefined)
  // an opened file or a template has a real name; a blank document keeps "Untitled …", as
  // does the 3D editor's scene list until a scene is chosen
  tab.named = (!!file || (!!template && template !== SCENE_LIST)) && !saved
  tab.fromFile = !!file && !template
  if (file && !saved)
    tab.openedAs = {
      name: file.name,
      lastModified: file.lastModified,
      size: file.bytes.byteLength,
      digest: contentDigest(file.bytes),
    }
  // only formats two editors open need the original (a copy of each would double memory)
  if (file && !saved && editorChoiceFor(file.name)) tab.source = copyOfficeFile(file)
  workspace.tabs.push(tab)
  armLoading(tab)
  startDownload(tab)
  if (activateOnCreate) activate(tab.id)
  return tab
}

/** "Downloading the Spreadsheet editor… 45%", in the current language and number format. */
export function downloadCaption(tab: Tab): string {
  const share = new Intl.NumberFormat(currentLang(), { style: 'percent' }).format(tab.download ?? 0)
  return `${t('downloadingEditor', { name: t(`label_${tab.kind}`) })} ${share}`
}

/**
 * An editor not loaded in 15 s gets the failure panel. Each download progress report
 * restarts the limit (docs/spec/shell.md, Opening); it ends when the editor starts.
 * Any file the page finishes downloading restarts it too: on a slow connection the
 * editor's files can wait behind the page's own (docs/spec/quality.md, Bad networks).
 */
function armLoading(tab: Tab): void {
  watchPageDownloads()
  clearTimeout(tab.loadingTimer)
  tab.loadingTimer = window.setTimeout(() => {
    if (tab.closed) return
    tab.failure = true
    tab.failureLimit = false
    tab.failureStack = undefined
  }, 15_000)
}
let pageDownloads: PerformanceObserver | undefined
function watchPageDownloads(): void {
  if (pageDownloads || typeof PerformanceObserver === 'undefined') return
  try {
    pageDownloads = new PerformanceObserver(() => {
      for (const tab of workspace.tabs)
        if (tab.loadingTimer !== undefined && !tab.closed && tab.failure === undefined)
          armLoading(tab)
    })
    pageDownloads.observe({ type: 'resource' })
  } catch {
    /* without resource timing only the download's own progress restarts the limit */
  }
}
function stopLoading(tab: Tab): void {
  clearTimeout(tab.loadingTimer)
  tab.loadingTimer = undefined
}

/**
 * Download the editor's code. Its share shows once the download has run for 300 ms and,
 * at its pace since its first bytes, has more than a second to go (with no bytes yet,
 * after a second): an editor read from the browser's caches shows nothing.
 */
function startDownload(tab: Tab): void {
  const started = performance.now()
  let share = 0
  let first: { at: number; share: number } | undefined
  const update = () => {
    const now = performance.now()
    if (tab.download === undefined) {
      if (now - started < 300) return
      const moved = first && share > first.share
      if (moved && ((now - first!.at) * (1 - share)) / (share - first!.share) < 1000) return
      if (!moved && now - started < 1000) return
    }
    tab.download = share
  }
  const timers = [300, 1000].map((delay) => window.setTimeout(update, delay))
  tab.downloaded = downloadEditor(tab.kind, (next) => {
    if (!first && next > 0) first = { at: performance.now(), share: next }
    share = next
    update()
    if (tab.loadingTimer !== undefined) armLoading(tab)
  })
    .catch(() => {})
    .finally(() => {
      timers.forEach((timer) => clearTimeout(timer))
      tab.download = undefined
    })
}

/** Everything an editor tells the shell, whether it runs in an iframe or in the page. */
function receive(tab: Tab, data: EditorToShell): void {
  if (tab.closed) return
  if (tab.agentMount?.receive(data)) return
  if (data.type === 'opening-progress') {
    tab.openingProgress = data.shown
  } else if (data.type === 'stale-build') {
    window.dispatchEvent(new Event(STALE_BUILD_EVENT))
  } else if (data.type === 'mounted') {
    // an editor that already said its file cannot open keeps its failure panel
    if (typeof tab.failure === 'string') return
    tab.mounted = true
    // a slow editor that loads after all leaves no failure panel behind
    tab.failure = undefined
    void armFirstRecovery(tab)
    // its likely parts follow while idle (shell.md, No editor before the first open)
    void prefetchEditor(tab.kind)
    if (tab.renamed) tab.send({ type: 'rename', name: stemOf(tab.title, tab.named) })
    tab.send({ type: 'file-menu', ...fileMenuState(tab) })
    if (workspace.active === tab.id) tab.send({ type: 'focus' })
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
    if (tab.dirty || !tab.file) {
      clearTimeout(tab.autosaveTimer)
      tab.autosaveTimer = window.setTimeout(() => void autosave(tab), 200)
    }
  } else if (data.type === 'dirty') {
    // a tab whose file failed to open has nothing to save
    if (typeof tab.failure === 'string') return
    // Serialization can cause legacy renderers to emit a clean notification.
    // Only an explicit successful shell save clears the shell's dirty state.
    if (data.dirty) {
      tab.dirty = true
      tab.generation += 1
    }
    clearTimeout(tab.autosaveTimer)
    // a report with no edit since the last copy (a restored tab's first) asks for none
    if (tab.dirty && tab.generation !== tab.copiedGeneration)
      tab.autosaveTimer = window.setTimeout(() => void autosave(tab), 1200)
  } else if (data.type === 'title') {
    if (tab.named && !tab.renamed && !tab.link && data.title.trim()) tab.title = data.title
  } else if (data.type === 'doc-kind') {
    tab.docKind = data.kind
  } else if (data.type === 'playing') {
    tab.playing = data.playing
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
      tab.failure = isStaleChunkError(data.message) ? true : data.message
      tab.failureStack = data.stack
      tab.failureLimit = data.limit === true
      tab.mounted = false
      clearTimeout(tab.autosaveTimer)
    }
  } else if (data.type === 'export') {
    void exportForTab(tab, data.requestId, data.file)
  } else if (data.type === 'dropped-files') {
    void acceptDroppedFiles(data.files)
  } else if (data.type === 'new-document') {
    if (!editorKinds.includes(data.kind)) return
    // a derived file opens in its own editor (a design's generated HTML in Code & Text)
    // an AI output opens behind the tab whose conversation made it
    const kind = (data.file && kindForFile(data.file)) || data.kind
    // a viewer has no new document, and an entry no editor opens is not its viewer's
    if (isViewer(kind) && !(data.file && kindForFile(data.file))) return
    const created = createTab(kind, data.file, undefined, !data.background)
    // A derived copy exists nowhere yet: closing it asks to save (a viewer never edits it).
    if (data.file && !isViewer(kind)) created.dirty = true
  } else if (data.type === 'open-linked' || data.type === 'linked-saved') {
    void linkedTabs().then((linked) => linked.receive(tab, data))
  } else if (data.type === 'save-formats') {
    tab.saveFormats = saveFormatList(data.formats)
  } else if (data.type === 'composition-notes') {
    const id = tab.file?.id ?? ''
    notifyComposition(compositionNames.get(id) ?? tab.title, data.notes)
    compositionNames.delete(id)
  } else if (data.type === 'import-report') {
    tab.importSummary = data.summary
    // Slides rebuilds the file: the first save never overwrites it unasked, unless the
    // user just picked where it goes (a tab reopened after a cross-format Save As)
    if (tab.file && !tab.reopenedOnSave) tab.saveAsFirst = true
  } else if (data.type === 'open-with') {
    void openWith(tab, data.kind)
  } else if (data.type === 'command') {
    if (data.command === 'new' || data.command === 'new-from-template')
      void fileMenuNew(tab, data.command === 'new-from-template')
    else if (data.command === 'save' || data.command === 'save-as')
      void saveTab(tab, data.command === 'save-as')
    else if (data.command === 'open') void openFiles()
    else if (data.command === 'palette') ui.paletteOpen = true
    // the music editor's File › Music library (docs/spec/music-library.md, Shell)
    else if (data.command === 'music-library') openMusicLibrary()
    else if (data.command === 'rename') beginRename(tab)
    else activate('home')
  }
}

/**
 * A document that exists nowhere else (new, from a template, or already edited) gets a
 * recovery copy soon after it mounts. A clean stored file does not: editors re-zip or
 * stamp an untouched document, so its copy would come back as unsaved work.
 */
async function armFirstRecovery(tab: Tab): Promise<void> {
  if (isViewer(tab.kind)) return
  const stored =
    !tab.dirty && !!tab.file && !!(await platform.files.get(tab.file.id).catch(() => undefined))
  // a tab restored from its copy already has one (docs/spec/quality.md, Recovery copies)
  if (stored || tab.closed || tab.generation === tab.copiedGeneration) return
  clearTimeout(tab.autosaveTimer)
  tab.autosaveTimer = window.setTimeout(() => void autosave(tab), 1800)
}

/** Drop an unrouted editor launch and release its captured selection in the editor. */
function dropAgentLaunch(tab: Tab, request = tab.agentLaunch): void {
  if (request === tab.agentLaunch) tab.agentLaunch = undefined
  if (request?.selectionId) tab.agentMount?.releaseSelection(request.selectionId)
}

function attachAgent(tab: Tab): WorkspaceAgentMount {
  const sessionId = tab.agentSessionId
  tab.agentMount = createWorkspaceAgentMount({
    sessionId,
    send: (message) => tab.send(message),
    alive: () => !tab.closed && !tab.closing && tab.agentSessionId === sessionId,
    changed: (session) => {
      if (tab.agentSessionId === sessionId) tab.agentSession = session
    },
    launch: (request) => {
      if (workspace.active !== tab.id) return dropAgentLaunch(tab, request)
      const previous = tab.agentLaunch
      tab.agentLaunch = request
      if (previous) dropAgentLaunch(tab, previous)
    },
    getLang: currentLang,
    kind: tab.kind,
    // the workspace tools of the tab's dock (docs/spec/agent-rpc.md, Workspace control)
    workspace: () => import('./control-host.svelte').then((host) => host.dockWorkspace(tab.id)),
  })
  return tab.agentMount
}

/** An island editor finished loading in its iframe: give it its own channel. */
function connect(tab: Tab): void {
  const channel = new MessageChannel()
  tab.channel = channel.port1
  tab.playing = false
  tab.busy = null
  attachAgent(tab)
  channel.port1.onmessage = ({ data }: MessageEvent<EditorToShell>) => receive(tab, data)
  // typing in the editor keeps the idle preload waiting (shell.md, No editor before the first open)
  try {
    if (tab.frame?.contentWindow) watchActivity(tab.frame.contentWindow)
  } catch {
    /* a frame of another origin: its activity is not seen */
  }
  // The editor starts once the shell has its code, so each file downloads once.
  void tab.downloaded.then(() => {
    if (tab.closed || tab.channel !== channel.port1) return
    initialize(tab, channel.port2)
  })
}

function initialize(tab: Tab, port: MessagePort): void {
  stopLoading(tab)
  if (tab.failure === true) tab.failure = undefined
  tab.frame!.contentWindow!.postMessage(
    {
      type: 'initialize',
      agentSessionId: tab.agentSessionId,
      kind: tab.kind,
      file: tab.file,
      theme: theme.effective,
      lang: currentLang(),
      ...(tab.template && !tab.file ? { template: tab.template } : {}),
      ...(tab.template && tab.templateLang && !tab.file ? { templateLang: tab.templateLang } : {}),
      ...(tab.blank && !tab.file && !tab.template ? { blank: tab.blank } : {}),
      ...(tab.sources?.length && !tab.file ? { sources: tab.sources } : {}),
      ai: ai.available,
      aiPictures: ai.pictures,
      outsideAi: [...pageBridge.clients],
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
  await tab.downloaded
  if (tab.closed || tab.closing) return
  stopLoading(tab)
  // a new mount of this tab replaces an earlier editor's open failure
  if (typeof tab.failure === 'string') tab.failure = undefined
  let handle: EditorHandle | undefined
  let disposed = false
  const previousMount = tab.agentMount,
    previousChannel = tab.channel
  const sessionId = previousMount ? crypto.randomUUID() : tab.agentSessionId
  tab.agentSessionId = sessionId
  // a new editor starts silent and idle (docs/spec/shell.md, Tabs › Playing; Long actions)
  tab.playing = false
  tab.busy = null
  if (previousMount) {
    await previousMount.dispose()
    previousChannel?.postMessage({ type: 'dispose' })
    if (tab.closed || tab.agentSessionId !== sessionId) return
  }
  const receiveMounted = (message: EditorToShell) => {
    if (tab.agentSessionId === sessionId) receive(tab, message)
  }
  const endpoint = createEditorAgentEndpoint({
    sessionId,
    handle: () => handle,
    send: receiveMounted,
    setAvailability() {},
  })
  // the editor's side of linked tabs, loaded when it first opens one
  let links: Promise<ReturnType<typeof import('../linked-bridge').createLinkBridge>> | undefined
  const linkBridge = () =>
    (links ??= import('../linked-bridge').then(({ createLinkBridge }) =>
      createLinkBridge({ send: receiveMounted, undo: () => handle?.undo?.() }),
    ))
  tab.channel = {
    postMessage(message: ShellToEditor) {
      if (endpoint.receive(message)) return
      if (message.type === 'linked-save' || message.type === 'linked-undo')
        void linkBridge().then((bridge) => bridge.receive(message))
      else if (message.type === 'serialize') {
        void (async () => {
          try {
            if (!handle) throw new Error(t('editorNotReady'))
            receiveMounted({
              type: 'serialized',
              requestId: message.requestId,
              file: await captureEditor(handle, message, () =>
                receiveMounted({ type: 'capture-progress', requestId: message.requestId }),
              ),
            })
          } catch (error) {
            receiveMounted(captureFailure(error, message.requestId, messageForError(error)))
          }
        })()
      } else if (message.type === 'saved') handle?.saved?.(message.file)
      else if (message.type === 'rename') handle?.rename?.(message.name)
      else if (message.type === 'lang') handle?.setLang?.(message.lang)
      else if (message.type === 'ai') endpoint.setAi(message.available, message.pictures)
      else if (message.type === 'outside-ai') handle?.setOutsideAi?.(message.names)
      else if (message.type === 'theme') handle?.setTheme?.(theme.effective)
      else if (message.type === 'focus') handle?.focus?.()
      // the editor prints itself; printing this page would print the shell
      else if (message.type === 'print')
        container.dispatchEvent(new CustomEvent('gladoffice-print-request', { cancelable: true }))
      else if (message.type === 'dispose') {
        disposed = true
        endpoint.dispose()
        handle?.dispose()
      }
    },
    close() {},
  } as unknown as MessagePort
  const agentMount = attachAgent(tab)
  endpoint.setAi(ai.available, ai.pictures)
  try {
    const { mountEditor } = await load()
    if (disposed) return
    handle = await mountEditor(container, {
      agentSessionId: sessionId,
      agentHost: agentMount.host,
      file: tab.file,
      ...(tab.template && !tab.file ? { template: tab.template } : {}),
      ...(tab.file && (tab.saveAsFirst || tab.dirty) ? { unsaved: true } : {}),
      platform,
      lang: currentLang(),
      onDirty: (dirty) => receiveMounted({ type: 'dirty', dirty }),
      onTitle: (title) => receiveMounted({ type: 'title', title }),
      onDocKind: (kind) => receiveMounted({ type: 'doc-kind', kind }),
      onPlaying: (playing) => receiveMounted({ type: 'playing', playing }),
      onBusy: (message) => receiveMounted({ type: 'busy', message }),
      onOpeningProgress: (shown) => receiveMounted({ type: 'opening-progress', shown }),
      onOpenFailed: (message, limit) =>
        receiveMounted({ type: 'failed', message, ...(limit ? { limit } : {}) }),
      onImportReport: (summary) => receiveMounted({ type: 'import-report', summary }),
      onCompositionNotes: (notes) => receiveMounted({ type: 'composition-notes', notes }),
      request: (command) => receiveMounted({ type: 'command', command }),
      // a derived or example document opens in its own tab, as from an island
      openNew: (file, options) =>
        receiveMounted({
          type: 'new-document',
          kind: tab.kind,
          file,
          ...(options?.background ? { background: true } : {}),
        }),
      canOpen: (name, mimeType) => fileKind(name, mimeType) !== undefined,
      openLinked: (file, link) => void linkBridge().then((bridge) => bridge.open(file, link)),
      exportFile: (file) =>
        disposed || tab.agentSessionId !== sessionId
          ? Promise.resolve(false)
          : exportFromEditor(file),
    })
    if (disposed) return handle.dispose()
    handle.setTheme?.(theme.effective)
    endpoint.ready()
    if (pageBridge.clients.length) handle.setOutsideAi?.([...pageBridge.clients])
    const formats = handle.saveFormats?.()
    if (formats) receiveMounted({ type: 'save-formats', formats })
    receiveMounted({ type: 'mounted' })
  } catch (error) {
    if (isStaleChunkError(error)) receiveMounted({ type: 'stale-build' })
    const { stack } = errorDetails(error)
    receiveMounted({
      type: 'failed',
      message: messageForError(error),
      ...(stack ? { stack } : {}),
      ...(isBrowserLimit(error) ? { limit: true } : {}),
    })
  }
}

async function contentDigest(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * The tab already showing this file: the same platform id, or (without file handles a
 * second pick gets a new id) the same name, time, size and content as the file it opened.
 * Name, time and size alone never prove two files are one.
 */
async function findOpenTab(file: OfficeFile): Promise<Tab | undefined> {
  const byId = workspace.tabs.find((tab) => tab.file?.id === file.id)
  if (byId) return byId
  const alike = workspace.tabs.filter(
    (tab) =>
      tab.openedAs?.name === file.name &&
      tab.openedAs.lastModified === file.lastModified &&
      tab.openedAs.size === file.bytes.byteLength,
  )
  if (!alike.length) return undefined
  const digest = await contentDigest(file.bytes)
  for (const tab of alike) if ((await tab.openedAs!.digest) === digest) return tab
  return undefined
}

/** what a composition's import left out, in a notice (docs/spec/video.md, 5, Import) */
/** the name a composition had, by the id of the video file it opened as (its notice names it) */
const compositionNames = new Map<string, string>()

function notifyComposition(name: string, notes: CompositionNote[]): void {
  const text = (n: CompositionNote): string =>
    n.kind === 'script'
      ? t(n.gsap ? 'compositionScriptedMotion' : 'compositionScripts')
      : n.kind === 'lottie'
        ? t('compositionLottie', { name: n.name })
        : n.kind === 'canvas'
          ? t('compositionCanvas', { name: n.name })
          : n.kind === 'remote'
            ? t('compositionRemote', { count: String(n.count) })
            : n.kind === 'cut'
              ? t('compositionRepeats', { name: n.name })
              : `${n.name}: ${n.what}`
  notify(() => {
    const items = [...new Set(notes.map(text))]
    return items.length
      ? t('compositionLeftOut', { name, items: items.join(', ') })
      : t('compositionOpened', { name })
  })
}

/** Open a file in a tab, or show the tab it is in; `background` leaves the active tab. */
export async function openFile(
  opened: OfficeFile,
  options: { background?: boolean } = {},
): Promise<Tab | undefined> {
  const show = !options.background
  // a template opens as a new, unnamed document; so does a HyperFrames composition, as a
  // new video (docs/spec/video.md, 5, Import)
  let template = isTemplate(opened.name)
  let file = opened
  try {
    if (template) file = await fromTemplate(opened)
    // a composition opens as a new video only with Video on (video.md, Feature switch)
    else if (FEATURE_VIDEO && (await isComposition(opened))) {
      template = true
      // the design editor imports it as it opens and reports what it left out
      file = asComposition(opened)
      compositionNames.set(file.id, opened.name)
    }
  } catch (error) {
    notify(() => t('openNamedFailed', { name: opened.name, error: messageForError(error) }), true)
    return
  }
  const existing = await findOpenTab(file)
  if (existing) {
    if (show) activate(existing.id)
    return existing
  }
  const route = await routeFile(file)
  if (!route) {
    notify(() => t('unsupportedType', { name: file.name }), true)
    return
  }
  const { kind, sniffed } = route
  // the bytes, not the name, chose the editor (docs/spec/conversions.md, Unknown files)
  if (sniffed)
    notify(() =>
      t('looksLike', { name: file.name, format: sniffed.label, app: t(`label_${kind}`) }),
    )
  try {
    const recovery = await platform.autosave.get(file.id)
    if (hasRecoveryChanges(file, recovery)) {
      const recover = await platform.dialogs.confirm(t('newerRecovery', { name: file.name }))
      if (recover) {
        const restored = createTab(
          kind,
          recovery!,
          {
            id: crypto.randomUUID(),
            kind,
            fileId: file.id,
            title: recovery!.name,
            dirty: true,
          },
          show,
        )
        restoredFrom(restored, recovery!)
        return restored
      }
      // declined: the copy goes, unless another window has replaced it meanwhile
      await platform.autosave.remove(file.id, recovery)
    }
    const tab = createTab(kind, file, undefined, show)
    if (template) {
      tab.named = false
      tab.saveAsFirst = true
    }
    // a composition is a video before the editor has imported it (its tile and colour)
    if (compositionNames.has(file.id)) tab.docKind = 'video'
    return tab
  } catch (error) {
    notify(() => t('openNamedFailed', { name: file.name, error: messageForError(error) }), true)
  }
}

export async function openFiles(accept = supportedExtensions): Promise<void> {
  if (opening) return
  opening = true
  try {
    const files = await platform.files.open({ accept, multiple: true })
    for (const file of files) await openFile(file)
    await refreshRecent()
  } catch (error) {
    if (!isPlatformCancellation(error))
      notify(() => t('openFailed', { error: messageForError(error) }), true)
  } finally {
    opening = false
  }
}

/**
 * A viewer chosen on the Other viewers page or by its new link (docs/spec/viewers.md,
 * Shell): the picker asks for that viewer's formats and the files open in it. Cancelling
 * leaves everything as it was.
 */
export async function openFilesIn(kind: ViewerKind): Promise<void> {
  if (opening) return
  opening = true
  try {
    const files = await platform.files.open({
      accept: editors[kind].extensions.map((extension) => `.${extension}`),
      multiple: true,
    })
    for (const file of files)
      if (editorChoiceFor(file.name)?.editors.includes(kind)) await openFileWith(file, kind)
      else await openFile(file)
    await refreshRecent()
  } catch (error) {
    if (!isPlatformCancellation(error))
      notify(() => t('openFailed', { error: messageForError(error) }), true)
  } finally {
    opening = false
  }
}

export async function acceptDroppedFiles(files: File[]): Promise<void> {
  for (const file of files) {
    let kind = fileKind(file.name, file.type)
    if (!kind) {
      const bytes = new Uint8Array(await file.arrayBuffer().catch(() => new ArrayBuffer(1)))
      kind = (await routeFile({ name: file.name, mimeType: file.type, bytes }))?.kind
    }
    if (!kind) {
      notify(() => t('unsupportedType', { name: file.name }), true)
      continue
    }
    try {
      await openFile(await platform.files.fromFile(file))
    } catch (error) {
      notify(() => t('readFailed', { name: file.name, error: messageForError(error) }), true)
    }
  }
  await refreshRecent()
}

let recentPrefsLoaded = false
export async function refreshRecent(): Promise<void> {
  try {
    const files = await platform.files.recent()
    if (!recentPrefsLoaded) {
      recentPrefsLoaded = true
      const [starred, sort] = await Promise.all([
        platform.settings.get<string[]>('shell.starred', []),
        platform.settings.get<RecentSort>('shell.recentSort', 'date'),
      ])
      recent.starred = starred
      recent.sort = sort === 'name' ? 'name' : 'date'
    }
    recent.files = files
    recent.unavailable = false
    const kept = keptStars(recent.starred, files)
    if (kept.length !== recent.starred.length) await saveStars(kept)
  } catch (error) {
    recent.unavailable = true
    notify(() => t('storageUnavailable', { error: messageForError(error) }), true)
  } finally {
    recent.loaded = true
  }
}

/**
 * Clear history (docs/spec/shell.md, Recent files): after the reader confirms, forget
 * every recent file except those an open tab shows, which reopen from them.
 */
export async function clearRecent(): Promise<void> {
  const keep = new Set([...workspace.tabs.map((tab) => tab.file?.id), ...recent.starred])
  const ids = recent.files.map((file) => file.id).filter((id) => !keep.has(id))
  if (!ids.length) return
  const confirmed = await askConfirm({
    title: t('clearHistoryTitle'),
    message: t('clearHistoryText'),
    confirm: t('clearHistory'),
  })
  if (!confirmed) return
  try {
    await platform.files.forget(ids)
  } catch (error) {
    notify(() => t('storageUnavailable', { error: messageForError(error) }), true)
  }
  await refreshRecent()
}

function saveStars(starred: string[]): Promise<void> {
  recent.starred = starred
  return platform.settings
    .set('shell.starred', starred)
    .catch((error) =>
      notify(() => t('storageUnavailable', { error: messageForError(error) }), true),
    )
}

/** Star a recent file, or take its star away (docs/spec/shell.md, Recent files). */
export function toggleStar(file: OfficeFile): Promise<void> {
  return saveStars(
    recent.starred.includes(file.id)
      ? recent.starred.filter((id) => id !== file.id)
      : [...recent.starred, file.id],
  )
}

/** Remove one file from Recent files, with the copy kept of it; the file itself stays. */
export async function forgetRecent(file: OfficeFile): Promise<void> {
  if (workspace.tabs.some((tab) => tab.file?.id === file.id)) return
  try {
    await platform.files.forget([file.id])
  } catch (error) {
    notify(() => t('storageUnavailable', { error: messageForError(error) }), true)
  }
  await refreshRecent()
}

export function setRecentSort(sort: RecentSort): void {
  recent.sort = sort
  void platform.settings.set('shell.recentSort', sort).catch(() => {
    /* The order is a convenience; it is not worth a notice. */
  })
}

/** Capture unsaved work before a reload the reader has confirmed. */
export async function prepareReload(): Promise<void> {
  await Promise.allSettled(workspace.tabs.filter((tab) => tab.dirty).map(autosave))
  // A new document joins the session only once its first recovery copy exists.
  if (restoreFinished) await saveSession()
  reloading = true
}

export function confirmReload(): boolean {
  return !hasUnsavedWork() || window.confirm(t('reloadConfirm'))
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
    if (!reloading && hasUnsavedWork()) {
      event.preventDefault()
      event.returnValue = ''
    }
  })
  // Editors report each edit, so a tab with none since its last copy is not serialized
  // again (docs/spec/quality.md, Data safety); a hidden page still captures every one.
  window.setInterval(() => {
    for (const tab of workspace.tabs)
      if (tab.dirty && tab.generation !== tab.copiedGeneration) void autosave(tab)
  }, 15_000)
  // File › Rename… in an editor in this page (an editor in a frame sends the command)
  window.addEventListener('gladoffice-rename-request', () => {
    const tab = activeTab()
    if (tab) beginRename(tab)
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
    if (document.hidden) for (const tab of workspace.tabs) if (tab.dirty) void autosave(tab)
  })
}

/** Safari outside the installed app drops the copies after 7 days (docs/spec/quality.md). */
const withCopiesLimit = (text: string): string =>
  install.copiesExpire ? `${text} ${t('safariKeepsCopies')}` : text

/**
 * Recovery copies no restored tab claims, offered once in one notice (docs/spec/shell.md,
 * Recovery): Restore opens them all, Discard removes each one no window rewrote since.
 */
function offerRecovery(unclaimed: { recovery: OfficeFile; kind: EditorKind }[]): void {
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
        run: () => {
          for (const { recovery, kind } of unclaimed)
            restoredFrom(
              createTab(kind, recovery, {
                id: crypto.randomUUID(),
                kind,
                fileId: recovery.id,
                title: recovery.name,
                dirty: true,
              }),
              recovery,
            )
        },
      },
      {
        label: () => t('discardRecovery'),
        run: () => {
          for (const { recovery } of unclaimed)
            void platform.autosave.remove(recovery.id, recovery).catch(() => {})
        },
      },
    ],
  )
}

/** Restore the previous session after the home page has painted. */
export async function restoreSession(startupRoute: string): Promise<void> {
  const navigationAtStart = navigationVersion
  await refreshRecent()
  try {
    const session = await platform.settings.get<SavedSession>('shell.session', {
      tabs: [],
      active: 'home',
    })
    // Even a warm cached document must not start an editor or WASM request
    // before the home page has painted.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    )
    let recovered = 0
    for (const stored of session.tabs) {
      // a tab an older version saved under a renamed kind id (shell.md, Stored data)
      const saved = { ...stored, kind: currentKind(stored.kind) }
      if (!editorKinds.includes(saved.kind)) continue
      const original = await platform.files.get(saved.fileId)
      const recovery = await platform.autosave.get(saved.fileId)
      const file = recovery ?? original
      if (!file) continue
      // a document that was never saved is unsaved work only if the session says so
      const dirty = saved.dirty || (!!original && hasRecoveryChanges(original, recovery))
      const tab = createTab(saved.kind, file, { ...saved, dirty }, false)
      if (recovery) restoredFrom(tab, recovery)
      if (dirty) recovered += 1
    }
    const unclaimed: { recovery: OfficeFile; kind: EditorKind }[] = []
    for (const recovery of await platform.autosave.list()) {
      if (workspace.tabs.some((tab) => tab.file?.id === recovery.id)) continue
      const original = await platform.files.get(recovery.id)
      const kind = kindForFile(recovery)
      if (!kind || !hasRecoveryChanges(original, recovery)) continue
      unclaimed.push({ recovery, kind })
    }
    if (unclaimed.length) offerRecovery(unclaimed)
    if (navigationVersion === navigationAtStart)
      activate(
        findTab(startupRoute) || startupRoute === 'home' ? startupRoute : session.active,
        false,
      )
    if (recovered) notify(() => withCopiesLimit(t('restored', { n: recovered })))
  } catch (error) {
    notify(() => t('restoreTabsFailed', { error: messageForError(error) }), true)
  } finally {
    restoreFinished = true
    scheduleSession()
  }
}
