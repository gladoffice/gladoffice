// SPDX-License-Identifier: Apache-2.0
// Tabs, files, saving, recovery and the session: everything the shell does with
// documents. Components only render this state and call these functions.
import {
  platform,
  copyOfficeFile,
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
  editorKinds,
  fileKind,
  kindForFile,
  editorChoiceFor,
  rememberEditor,
  messageForError,
  supportedExtensions,
} from '../file-kind'
import { fromTemplate, isTemplate } from '../templates'
import { prefetchEditor } from '../prefetch'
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
import { captureEditor } from '../capture-editor'
import { currentLang, t } from '../i18n/runtime.svelte'
import { notify } from './notices.svelte'
import { theme } from './theme.svelte'
import { askClose, askGesture, askSaveFormat, askSaveGesture } from './dialogs.svelte'
import { ui } from './ui.svelte'
import { createEditorAgentEndpoint } from '../agent-endpoint'
import { createWorkspaceAgentMount, type WorkspaceAgentMount } from '../workspace-agent'
import type { AgentSession } from '@gladoffice/ai-web/agent-session'
import type { AgentLaunchRequest, EditorCapture, Reply } from '@gladoffice/platform'
import type { AgentOutputTarget } from '../agent-output-host'
import {
  createAgentOutputReservation,
  createAgentOutputReservationClient,
} from '../agent-output-reservation'
import { createAgentCommandReservation } from '../agent-command-reservation'

export interface SessionTab {
  id: string
  kind: EditorKind
  fileId: string
  title: string
  dirty: boolean
}
interface SavedSession {
  tabs: SessionTab[]
  active: string
}

export class Tab {
  title = $state('')
  /** Raw: a proxy could not be posted to an editor frame. */
  file = $state.raw<OfficeFile | undefined>()
  dirty = $state(false)
  mounted = $state(false)
  /** The editor shows its own opening progress, which the loading screen must not cover. */
  openingProgress = $state(false)
  saving = $state(false)
  saveMethod = $state<'file-system' | 'download' | undefined>()
  /** Set when the editor could not start; the panel offers a retry. */
  failure = $state<string | undefined>()
  /** Mount identity is never saved or restored with a tab. */
  agentSessionId = crypto.randomUUID()
  agentSession = $state<AgentSession | undefined>()
  agentLaunch = $state<AgentLaunchRequest | undefined>()
  agentMount?: WorkspaceAgentMount
  /** Agent-derived documents remain memory-only until the reader explicitly saves. */
  agentOutput = false
  agentCommands = createAgentCommandReservation()
  outputReservations?: ReturnType<typeof createAgentOutputReservationClient>
  saveVersion = 0
  generation = 0
  closed = false
  closing = false
  recovery = new RecoveryQueue()
  frame?: HTMLIFrameElement
  channel?: MessagePort
  serialization?: Promise<OfficeFile>
  autosaveTimer?: number
  loadingTimer?: number
  lastAutosaveError?: string
  /** A new document starts from this template (editors with a template library). */
  template?: string
  /**
   * The tab shows a real file's name: opened from disk or saved at least once.
   * Until then the shell's localized "Untitled …" wins over names editors invent.
   */
  named = false
  /** the canvas of a new blank design (Home's Web & App card) */
  blank?: DesignBlank
  /** name, time and size of the file as opened: a second pick of it is this tab */
  openedAs?: { name: string; lastModified: number; size: number }
  /** the file as opened, before an editor converted it (a CSV Sheets keeps as a workbook) */
  source?: OfficeFile
  /** Slides: what opening a .pptx found, shown above the editor */
  importSummary = $state<ImportSummary | undefined>()
  /** the next save asks where, even for an opened file (a rebuilt .pptx) */
  saveAsFirst = false
  /** the formats Save As offers, when the editor writes more than its own */
  saveFormats?: SaveFormat[]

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
    if (!this.mounted) return t('statusOpening')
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
export const recent = $state<{ files: OfficeFile[]; loaded: boolean; unavailable: boolean }>({
  files: [],
  loaded: false,
  unavailable: false,
})
/** Whether an AI provider is configured; editors hide all AI until it is. */
export const ai = $state({ available: false })

const outputDiscards = new Map<
  string,
  {
    tab: Tab
    sessionId: string
    settle(reply: Reply<boolean>): void
    promise: Promise<Reply<boolean>>
    timer: ReturnType<typeof setTimeout>
  }
>()

const requests = new Map<
  string,
  {
    tabId: string
    resolve: (file: OfficeFile) => void
    reject: (reason: Error) => void
    timer: number
  }
>()
let navigationVersion = 0
let restoreFinished = false
let sessionTimer: number | undefined
let opening = false
// Set once the reader has confirmed a reload, so the browser does not ask again.
let reloading = false

export const findTab = (id: string) => workspace.tabs.find((tab) => tab.id === id)
export const activeTab = () => findTab(workspace.active)
export const hasUnsavedWork = () => workspace.tabs.some((tab) => tab.dirty)

export function broadcast(message: ShellToEditor): void {
  for (const tab of workspace.tabs) tab.send(message)
}

export function activate(id: string, updateRoute = true): void {
  if (updateRoute) navigationVersion += 1
  if (id !== 'home' && !findTab(id)) id = 'home'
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
      .filter((tab) => tab.file && !tab.agentOutput)
      .map((tab) => ({
        id: tab.id,
        kind: tab.kind,
        fileId: tab.file!.id,
        title: tab.title,
        dirty: tab.dirty,
      })),
    active: workspace.active,
  }
  return platform.settings
    .set('shell.session', session)
    .catch((error) => notify(t('rememberTabsFailed', { error: messageForError(error) }), true))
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

function serialize(tab: Tab, background = false, format?: string): Promise<OfficeFile> {
  // a capture in a chosen format is never shared with another request
  if (tab.serialization && !format) return tab.serialization
  if (!tab.mounted || !tab.channel || tab.closed)
    return Promise.reject(new Error(t('editorNotReady')))
  const requestId = crypto.randomUUID()
  const promise = new Promise<OfficeFile>((resolve, reject) => {
    requests.set(requestId, { tabId: tab.id, resolve, reject, timer: 0 })
    armCaptureTimeout(requestId)
    tab.send({ type: 'serialize', requestId, background, ...(format ? { format } : {}) })
  })
  tab.serialization = promise
  void promise
    .finally(() => {
      tab.serialization = undefined
    })
    .catch(() => {})
  return promise
}

const keepStorage = persistentStorageRequest(globalThis.navigator?.storage)

export function autosave(tab: Tab): Promise<void> {
  if (tab.closed || tab.closing || !tab.mounted || tab.saving || tab.agentOutput)
    return Promise.resolve()
  return tab.recovery.run(() => persistRecovery(tab))
}

async function persistRecovery(tab: Tab): Promise<void> {
  try {
    const file = await serialize(tab, true)
    if (tab.closed || tab.agentOutput) return
    await platform.autosave.put(file)
    void keepStorage()
    tab.file = file
    tab.lastAutosaveError = undefined
    scheduleSession()
  } catch (error) {
    if (error instanceof BackgroundCaptureDeferred) return
    const message = messageForError(error)
    if (message !== tab.lastAutosaveError)
      notify(t('recoveryFailed', { name: tab.title, error: message }), true)
    tab.lastAutosaveError = message
  }
}

function saveWithUserGesture(file: OfficeFile, options: SaveOptions): Promise<OfficeFile> {
  const nativePicker =
    typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  if (!needsFreshSaveGesture(nativePicker, navigator.userActivation))
    return platform.files.save(file, options)
  return askSaveGesture(file, options)
}

function exportWithUserGesture(file: OfficeFile): Promise<'file-system' | 'download'> {
  const nativePicker =
    typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  if (!needsFreshSaveGesture(nativePicker, navigator.userActivation))
    return platform.files.export(file)
  return askGesture(file.name, () => platform.files.export(file))
}

/**
 * An editor's export, written by the shell (docs/spec/shell.md, Exports): true when
 * written, false when the user closed the dialog; never a save or a recent file.
 */
async function exportFromEditor(file: OfficeFile): Promise<boolean> {
  try {
    const method = await exportWithUserGesture(file)
    notify(
      method === 'download'
        ? t('downloadStartedFor', { name: file.name })
        : t('savedName', { name: file.name }),
    )
    return true
  } catch (error) {
    if (isPlatformCancellation(error)) return false
    throw error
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

/** Remove a recovery copy nothing needs any more; a failure is reported, never thrown. */
async function removeRecovery(id: string): Promise<void> {
  try {
    await platform.autosave.remove(id)
  } catch (error) {
    notify(t('removeRecoveryFailed', { error: messageForError(error) }), true)
  }
}

export async function saveTab(tab: Tab, saveAs = false): Promise<boolean> {
  while (tab.agentCommands.wait()) await tab.agentCommands.wait()
  if (tab.closed || tab.closing || !tab.mounted || tab.saving) return false
  tab.outputReservations?.cancel()
  tab.saving = true
  // A write can succeed even if the subsequent local recovery update fails.
  tab.saveVersion += 1
  let reopen: OfficeFile | undefined
  try {
    // Save As › Save as type: chosen before the editor serializes (docs/spec/shell.md)
    // an unsaved document is in the editor's first (default) format
    const current =
      tab.saveFormats && (currentSaveFormat(tab.saveFormats, tab.file?.name) ?? tab.saveFormats[0])
    const format = needsSaveFormatChoice(saveAs, tab.saveFormats)
      ? await askSaveFormat(tab.title, tab.saveFormats!, current)
      : undefined
    await tab.recovery.pause()
    if (tab.serialization) await tab.serialization
    const generation = tab.generation
    // what a Save As in another format changed, in the user's language; not file data
    const { notices = [], ...file } = (await serialize(tab, false, format?.id)) as EditorCapture
    const saved = await saveWithUserGesture(file, {
      saveAs: saveAs || tab.saveAsFirst,
      ...(format ? { extensions: format.extensions } : {}),
    })
    tab.saveAsFirst = false
    // Every recovery copy predates this save (the queue is paused), so none may come
    // back over the saved file; an edit made since is copied again in `finally`.
    if (tab.generation === generation) await removeRecovery(saved.id)
    // another format: the tab now edits the saved file, reopened in its place
    if (format && current && format.id !== current.id) {
      if (tab.generation === generation) reopen = saved
      else tab.saveAsFirst = true
    }
    tab.agentOutput = false
    tab.file = saved
    tab.title = saved.name
    tab.named = true
    if (tab.generation === generation) tab.dirty = false
    const result = platform.files.lastSaveResult(saved.id)
    tab.saveMethod = result?.method
    tab.send({ type: 'saved', file: saved, result, clean: !tab.dirty })
    notify(
      result?.method === 'download'
        ? t('downloadStartedFor', { name: saved.name })
        : t('savedName', { name: saved.name }),
    )
    for (const notice of notices) notify(notice)
    scheduleSession()
    void refreshRecent()
    return true
  } catch (error) {
    if (error instanceof SavePersistenceError) {
      notify(
        t(error.result.method === 'download' ? 'downloadedButNoRecovery' : 'savedButNoRecovery', {
          error: error.message,
        }),
        true,
      )
    } else if (!isPlatformCancellation(error))
      notify(t('saveFailed', { name: tab.title, error: messageForError(error) }), true)
    return false
  } finally {
    tab.saving = false
    tab.recovery.resume()
    if (tab.dirty && !tab.closed) void autosave(tab)
    if (reopen) void reopenTab(tab, tab.kind, reopen)
  }
}

let closing = false
export async function closeTab(tab: Tab): Promise<void> {
  while (tab.agentCommands.wait()) await tab.agentCommands.wait()
  if (tab.closed || tab.closing || tab.saving || closing) return
  if (tab.outputReservations?.cancel()) tab.saveVersion++
  if (tab.dirty) {
    closing = true
    const answer = await askClose(tab.title).finally(() => (closing = false))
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
        await tab.recovery.discard(async () => {
          if (tab.file && !tab.agentOutput) await platform.autosave.remove(tab.file.id)
        })
      } catch (error) {
        notify(t('removeRecoveryFailed', { error: messageForError(error) }), true)
        tab.closing = false
        return
      }
    }
  } else if (tab.file && !tab.agentOutput) {
    // A clean document that was never saved (a new one, or a converted copy under a
    // new id) has nothing to recover: its copy would only be offered on the next start.
    const { id } = tab.file
    tab.closing = true
    try {
      if (!(await platform.files.get(id)))
        await tab.recovery.discard(() => platform.autosave.remove(id))
    } catch (error) {
      notify(t('removeRecoveryFailed', { error: messageForError(error) }), true)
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
  safely(() => tab.outputReservations?.dispose())
  safely(() => {
    void tab.agentMount?.dispose().catch(() => {})
  })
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

/** One authoritative assignment removes the complete set before any teardown callback. */
function removeTabs(tabs: Tab[], onCommitted?: () => void): void {
  const removed = new Set(tabs)
  for (const tab of tabs) tab.closed = true
  workspace.tabs = workspace.tabs.filter((tab) => !removed.has(tab))
  onCommitted?.()
  for (const tab of tabs) finalizeRemovedTab(tab)
  // Notifications/navigation are downstream of the established resource commit.
  try {
    if (tabs.some((tab) => workspace.active === tab.id))
      activate(workspace.tabs.at(-1)?.id ?? 'home')
    scheduleSession()
  } catch {
    /* A view notification cannot reverse an acknowledged resource commit. */
  }
}

/** Only called after user close approval or an unchanged-output preflight. */
function removeTab(tab: Tab): void {
  if (!tab.closed) removeTabs([tab])
}

const outputTabs = new WeakMap<AgentOutputTarget, Tab>()
function commitAgentOutputs(targets: AgentOutputTarget[], onCommitted?: () => void): boolean {
  const tabs = targets.map((target) => outputTabs.get(target))
  if (
    new Set(targets).size !== targets.length ||
    tabs.some((tab) => !tab || tab.closed || !workspace.tabs.includes(tab))
  )
    return false
  // No await, editor callback, I/O or teardown occurs before this one list commit.
  removeTabs(tabs as Tab[], onCommitted)
  return true
}

/** Close a tab (asking about unsaved changes) and open its file again in its place. */
async function reopenTab(tab: Tab, kind: EditorKind, from?: OfficeFile): Promise<void> {
  const file = from ?? tab.file
  if (!file) return
  const index = workspace.tabs.indexOf(tab)
  await closeTab(tab)
  if (findTab(tab.id)) return
  const next = createTab(kind, from ?? tab.file ?? file)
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

/** Close a tab that failed to start and open the same file again. */
export function retryTab(tab: Tab): void {
  const { file, kind, template } = tab
  void closeTab(tab).then(() => {
    if (!findTab(tab.id)) createTab(kind, file, undefined, true, template)
  })
}

export function createTab(
  kind: EditorKind,
  file?: OfficeFile,
  saved?: SessionTab,
  activateOnCreate = true,
  template?: string,
  blank?: DesignBlank,
): Tab {
  if (file) {
    const existing = workspace.tabs.find((tab) => tab.file?.id === file.id)
    if (existing) {
      if (activateOnCreate) activate(existing.id)
      return existing
    }
  }
  const tab = new Tab(
    saved?.id ?? crypto.randomUUID(),
    kind,
    saved?.title ?? file?.name ?? t(`untitled_${kind}`),
    // A file from a reactive list (Home's recent files) is a $state proxy, which
    // postMessage cannot clone: the editor frame would never initialize.
    file && copyOfficeFile(file),
    saved?.dirty ?? false,
  )
  tab.template = template
  tab.blank = blank
  if (blank?.name && !saved) tab.title = blank.name
  // an opened file or a template has a real name; a blank document keeps "Untitled …"
  tab.named = (!!file || !!template) && !saved
  if (file && !saved)
    tab.openedAs = { name: file.name, lastModified: file.lastModified, size: file.bytes.byteLength }
  // only formats two editors open need the original (a copy of each would double memory)
  if (file && !saved && editorChoiceFor(file.name)) tab.source = copyOfficeFile(file)
  workspace.tabs.push(tab)
  tab.loadingTimer = window.setTimeout(() => {
    if (!tab.closed && !tab.channel) tab.failure = t('editorLoadFailed')
  }, 15_000)
  if (activateOnCreate) activate(tab.id)
  return tab
}

/** Everything an editor tells the shell, whether it runs in an iframe or in the page. */
function receive(tab: Tab, data: EditorToShell): void {
  if (tab.closed) return
  if (tab.outputReservations?.receive(data) || tab.agentMount?.receive(data)) return
  if (data.type === 'agent-output-discarded') {
    const pending = outputDiscards.get(data.requestId)
    if (pending?.tab === tab && pending.sessionId === data.sessionId) {
      clearTimeout(pending.timer)
      outputDiscards.delete(data.requestId)
      pending.settle(
        data.outcome === 'discarded'
          ? { ok: true, value: true }
          : data.outcome === 'conflict'
            ? { ok: true, value: false }
            : {
                ok: false,
                code: 'indeterminate',
                message: 'The output discard must be reconciled',
              },
      )
    }
  } else if (data.type === 'opening-progress') {
    tab.openingProgress = data.shown
  } else if (data.type === 'mounted') {
    tab.mounted = true
    tab.autosaveTimer = window.setTimeout(() => void autosave(tab), 1800)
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
  } else if (data.type === 'capture-ready') {
    if (tab.dirty || !tab.file) {
      clearTimeout(tab.autosaveTimer)
      tab.autosaveTimer = window.setTimeout(() => void autosave(tab), 200)
    }
  } else if (data.type === 'dirty') {
    // Serialization can cause legacy renderers to emit a clean notification.
    // Only an explicit successful shell save clears the shell's dirty state.
    if (data.dirty) {
      tab.dirty = true
      tab.generation += 1
    }
    clearTimeout(tab.autosaveTimer)
    if (tab.dirty) tab.autosaveTimer = window.setTimeout(() => void autosave(tab), 1200)
  } else if (data.type === 'title') {
    if (tab.named && data.title.trim()) tab.title = data.title
  } else if (data.type === 'serialized' || data.type === 'failed') {
    if (data.requestId) {
      const request = requests.get(data.requestId)
      if (request?.tabId === tab.id) {
        clearTimeout(request.timer)
        requests.delete(data.requestId)
        if (data.type === 'serialized') request.resolve(data.file)
        else request.reject(captureFailureError(data))
      }
    } else if (data.type === 'failed') tab.failure = data.message
  } else if (data.type === 'export') {
    void exportForTab(tab, data.requestId, data.file)
  } else if (data.type === 'dropped-files') {
    void acceptDroppedFiles(data.files)
  } else if (data.type === 'new-document') {
    if (!editorKinds.includes(data.kind)) return
    // a derived file opens in its own editor (a design's generated HTML in Code & Text)
    const created = createTab((data.file && kindForFile(data.file)) || data.kind, data.file)
    // A derived copy exists nowhere yet: closing it asks to save.
    if (data.file) created.dirty = true
  } else if (data.type === 'save-formats') {
    tab.saveFormats = saveFormatList(data.formats)
  } else if (data.type === 'import-report') {
    tab.importSummary = data.summary
    // Slides rebuilds the file: the first save never overwrites it unasked
    if (tab.file) tab.saveAsFirst = true
  } else if (data.type === 'command') {
    if (data.command === 'save' || data.command === 'save-as')
      void saveTab(tab, data.command === 'save-as')
    else if (data.command === 'open') void openFiles()
    else if (data.command === 'palette') ui.paletteOpen = true
    else activate('home')
  }
}

/** The output receipt owns this in-memory tab, never a file-system handle. */
function adoptAgentOutput(file: OfficeFile): AgentOutputTarget {
  const kind = kindForFile(file)
  if (!kind) throw new Error('Unsupported output format')
  const created = createTab(
    kind,
    { ...copyOfficeFile(file), id: crypto.randomUUID() },
    undefined,
    false,
  )
  created.agentOutput = true
  created.dirty = true
  const generation = created.generation,
    saveVersion = created.saveVersion
  const sessionId = created.agentSessionId,
    fileId = created.file!.id
  const discardId = crypto.randomUUID()
  const target: AgentOutputTarget = {
    reserved: () => !!created.agentCommands.wait(),
    async reserve(signal) {
      if (!target.unchanged())
        return { ok: false, code: 'conflict', message: 'Output changed before reservation' }
      const commands = created.agentCommands.reserve()
      if (!commands.ok) return commands
      if (!created.channel) return commands
      if (!created.outputReservations) {
        commands.value.release()
        return {
          ok: false,
          code: 'unsupported',
          message: 'The output has no mutation reservation endpoint',
        }
      }
      const locked = await created.outputReservations.reserve(signal)
      const editorLock = locked.ok ? locked.value : locked.cleanup
      if (!editorLock) {
        commands.value.release()
        return locked
      }
      const combined = {
        release() {
          try {
            editorLock.release()
          } finally {
            commands.value.release()
          }
        },
        async releaseConfirmed() {
          const released = editorLock.releaseConfirmed
            ? await editorLock.releaseConfirmed()
            : (editorLock.release(), true)
          if (released) commands.value.release()
          return released
        },
      }
      if (!locked.ok) return { ...locked, cleanup: combined }
      if (!target.unchanged())
        return {
          ok: false,
          code: 'conflict',
          message: 'Output changed during reservation',
          cleanup: combined,
        }
      return { ok: true, value: combined }
    },
    stamp: { sessionId, sourceGeneration: 0, revision: `adopted:${generation}` },
    unchanged: () =>
      !created.closed &&
      !created.closing &&
      !created.saving &&
      created.agentOutput &&
      created.agentSessionId === sessionId &&
      created.generation === generation &&
      created.saveVersion === saveVersion &&
      created.file?.id === fileId,
    discard: () => removeTab(created),
    get reserveRemote() {
      if (!created.frame || !created.channel || !created.outputReservations) return undefined
      return (signal: AbortSignal) => created.outputReservations!.reserve(signal)
    },
    get discardRemote() {
      if (!created.frame || !created.channel) return undefined
      return async () => {
        const result = await discardOutputFrame(created, sessionId, discardId)
        if (result.ok && result.value) removeTab(created)
        return result
      }
    },
  }
  outputTabs.set(target, created)
  return target
}

/** Keep the exact discard identity across timeouts; the frame keeps its reply ledger. */
function discardOutputFrame(
  tab: Tab,
  sessionId: string,
  requestId: string,
): Promise<Reply<boolean>> {
  const previous = outputDiscards.get(requestId)
  if (previous) return previous.promise
  if (tab.closed || tab.agentSessionId !== sessionId)
    return Promise.resolve({
      ok: false,
      code: 'conflict',
      message: 'The output was closed or replaced',
    })
  let settle!: (reply: Reply<boolean>) => void
  const promise = new Promise<Reply<boolean>>((resolve) => {
    settle = resolve
  })
  const timer = setTimeout(() => {
    outputDiscards.delete(requestId)
    settle({
      ok: false,
      code: 'indeterminate',
      message: 'Output discard acknowledgement was lost; reconcile before retrying',
    })
  }, 30000)
  outputDiscards.set(requestId, { tab, sessionId, settle, promise, timer })
  tab.send({ type: 'agent-output-discard', sessionId, requestId, expectedGeneration: 0 })
  return promise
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
    sourceEpoch: () => tab.generation,
    reserveSource: () =>
      !tab.closed && !tab.closing && !tab.saving && tab.agentSessionId === sessionId
        ? tab.agentCommands.reserve()
        : { ok: false, code: 'conflict', message: 'The source tab is saving closing or replaced' },
    adopt: adoptAgentOutput,
    commitOutputs: commitAgentOutputs,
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
  })
  return tab.agentMount
}

/** An island editor finished loading in its iframe: give it its own channel. */
function connect(tab: Tab): void {
  const barrier = tab.agentCommands.wait()
  if (barrier) {
    void barrier.then(() => {
      if (!tab.closed && !tab.channel) connect(tab)
    })
    return
  }
  clearTimeout(tab.loadingTimer)
  const channel = new MessageChannel()
  tab.channel = channel.port1
  tab.outputReservations?.dispose()
  tab.outputReservations = createAgentOutputReservationClient({
    sessionId: tab.agentSessionId,
    expectedGeneration: 0,
    send: (message) => tab.send(message),
  })
  attachAgent(tab)
  channel.port1.onmessage = ({ data }: MessageEvent<EditorToShell>) => receive(tab, data)
  tab.frame!.contentWindow!.postMessage(
    {
      type: 'initialize',
      agentSessionId: tab.agentSessionId,
      kind: tab.kind,
      file: tab.file,
      theme: theme.effective,
      lang: currentLang(),
      ...(tab.template && !tab.file ? { template: tab.template } : {}),
      ...(tab.blank && !tab.file && !tab.template ? { blank: tab.blank } : {}),
      ai: ai.available,
    } satisfies ShellToEditor,
    location.origin,
    [channel.port2],
  )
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
  while (tab.agentCommands.wait()) await tab.agentCommands.wait()
  if (tab.closed || tab.closing) return
  clearTimeout(tab.loadingTimer)
  let handle: EditorHandle | undefined
  let disposed = false
  tab.outputReservations?.dispose()
  tab.outputReservations = undefined
  const previousMount = tab.agentMount,
    previousChannel = tab.channel
  const sessionId = previousMount ? crypto.randomUUID() : tab.agentSessionId
  tab.agentSessionId = sessionId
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
  const outputReservation = createAgentOutputReservation({
    sessionId,
    reserve: () => handle?.reserveAgentOutput?.(),
    send: receiveMounted,
  })
  tab.channel = {
    postMessage(message: ShellToEditor) {
      if (outputReservation.receive(message) || endpoint.receive(message)) return
      if (message.type === 'serialize') {
        if (!message.background) outputReservation.changed()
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
      else if (message.type === 'lang') handle?.setLang?.(message.lang)
      else if (message.type === 'ai') endpoint.setAi(message.available)
      else if (message.type === 'theme') handle?.setTheme?.(theme.effective)
      else if (message.type === 'focus') handle?.focus?.()
      else if (message.type === 'dispose') {
        disposed = true
        outputReservation.dispose()
        endpoint.dispose()
        handle?.dispose()
      }
    },
    close() {},
  } as unknown as MessagePort
  tab.outputReservations = createAgentOutputReservationClient({
    sessionId,
    expectedGeneration: 0,
    send: (message) => tab.send(message),
  })
  const agentMount = attachAgent(tab)
  endpoint.setAi(ai.available)
  try {
    const { mountEditor } = await load()
    if (disposed) return
    handle = await mountEditor(container, {
      agentSessionId: sessionId,
      agentHost: agentMount.host,
      file: tab.file,
      platform,
      lang: currentLang(),
      onDirty: (dirty) => {
        if (dirty) outputReservation.changed()
        receiveMounted({ type: 'dirty', dirty })
      },
      onTitle: (title) => receiveMounted({ type: 'title', title }),
      onOpeningProgress: (shown) => receiveMounted({ type: 'opening-progress', shown }),
      request: (command) => receiveMounted({ type: 'command', command }),
      exportFile: (file) =>
        disposed || tab.agentSessionId !== sessionId
          ? Promise.resolve(false)
          : exportFromEditor(file),
    })
    if (disposed) return handle.dispose()
    handle.setTheme?.(theme.effective)
    endpoint.ready()
    const formats = handle.saveFormats?.()
    if (formats) receiveMounted({ type: 'save-formats', formats })
    receiveMounted({ type: 'mounted' })
  } catch (error) {
    receiveMounted({ type: 'failed', message: messageForError(error) })
  }
}

export async function openFile(opened: OfficeFile): Promise<void> {
  // a template opens as a new, unnamed document
  const template = isTemplate(opened.name)
  let file = opened
  try {
    if (template) file = await fromTemplate(opened)
  } catch (error) {
    notify(t('openNamedFailed', { name: opened.name, error: messageForError(error) }), true)
    return
  }
  const existing = workspace.tabs.find(
    (tab) =>
      tab.file?.id === file.id ||
      (tab.openedAs?.name === file.name &&
        tab.openedAs.lastModified === file.lastModified &&
        tab.openedAs.size === file.bytes.byteLength),
  )
  if (existing) {
    activate(existing.id)
    return
  }
  const kind = kindForFile(file)
  if (!kind) {
    notify(t('unsupportedType', { name: file.name }), true)
    return
  }
  void prefetchEditor(kind, true)
  try {
    const recovery = await platform.autosave.get(file.id)
    if (hasRecoveryChanges(file, recovery)) {
      const recover = await platform.dialogs.confirm(t('newerRecovery', { name: file.name }))
      if (recover) {
        createTab(kind, recovery!, {
          id: crypto.randomUUID(),
          kind,
          fileId: file.id,
          title: recovery!.name,
          dirty: true,
        })
        return
      }
    }
    const tab = createTab(kind, file)
    if (template) {
      tab.named = false
      tab.saveAsFirst = true
    }
  } catch (error) {
    notify(t('openNamedFailed', { name: file.name, error: messageForError(error) }), true)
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
      notify(t('openFailed', { error: messageForError(error) }), true)
  } finally {
    opening = false
  }
}

export async function acceptDroppedFiles(files: File[]): Promise<void> {
  for (const file of files) {
    let kind = fileKind(file.name, file.type)
    if (!kind) {
      const bytes = new Uint8Array(await file.arrayBuffer().catch(() => new ArrayBuffer(1)))
      kind = kindForFile({ name: file.name, mimeType: file.type, bytes })
    }
    if (!kind) {
      notify(t('unsupportedType', { name: file.name }), true)
      continue
    }
    void prefetchEditor(kind, true)
    try {
      await openFile(await platform.files.fromFile(file))
    } catch (error) {
      notify(t('readFailed', { name: file.name, error: messageForError(error) }), true)
    }
  }
  await refreshRecent()
}

export async function refreshRecent(): Promise<void> {
  try {
    recent.files = await platform.files.recent()
    recent.unavailable = false
  } catch (error) {
    recent.unavailable = true
    notify(t('storageUnavailable', { error: messageForError(error) }), true)
  } finally {
    recent.loaded = true
  }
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
  window.setInterval(() => {
    for (const tab of workspace.tabs) if (tab.dirty) void autosave(tab)
  }, 15_000)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) for (const tab of workspace.tabs) if (tab.dirty) void autosave(tab)
  })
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
    for (const saved of session.tabs) {
      if (['markdown', 'html'].includes(saved.kind)) saved.kind = 'code'
      if (!editorKinds.includes(saved.kind)) continue
      const original = await platform.files.get(saved.fileId)
      const recovery = await platform.autosave.get(saved.fileId)
      const file = recovery ?? original
      if (!file) continue
      const dirty = saved.dirty || hasRecoveryChanges(original, recovery)
      createTab(saved.kind, file, { ...saved, dirty }, false)
      if (dirty) recovered += 1
    }
    for (const recovery of await platform.autosave.list()) {
      if (workspace.tabs.some((tab) => tab.file?.id === recovery.id)) continue
      const original = await platform.files.get(recovery.id)
      const kind = kindForFile(recovery)
      if (!kind || !hasRecoveryChanges(original, recovery)) continue
      notify(t('recoveryAvailable', { name: recovery.name }), false, {
        label: t('restore'),
        run: () => {
          createTab(kind, recovery, {
            id: crypto.randomUUID(),
            kind,
            fileId: recovery.id,
            title: recovery.name,
            dirty: true,
          })
        },
      })
    }
    if (navigationVersion === navigationAtStart)
      activate(
        findTab(startupRoute) || startupRoute === 'home' ? startupRoute : session.active,
        false,
      )
    if (recovered) notify(t('restored', { n: recovered }))
  } catch (error) {
    notify(t('restoreTabsFailed', { error: messageForError(error) }), true)
  } finally {
    restoreFinished = true
    scheduleSession()
  }
}
