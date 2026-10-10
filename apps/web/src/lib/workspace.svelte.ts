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
  type SlidesMode,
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
import type { EditorToShell, ShellToEditor } from '../protocol'
import {
  RecoveryQueue,
  hasRecoveryChanges,
  persistentStorageRequest,
  saveBeforeClose,
} from '../recovery'
import { needsFreshSaveGesture } from '../save-intent'
import { BackgroundCaptureDeferred } from '../capture-state'
import { currentLang, t } from '../i18n/runtime.svelte'
import { notify } from './notices.svelte'
import { theme } from './theme.svelte'
import { askClose, askGesture, askSaveGesture } from './dialogs.svelte'
import { ui } from './ui.svelte'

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
  dirty = $state(false)
  mounted = $state(false)
  saving = $state(false)
  saveMethod = $state<'file-system' | 'download' | undefined>()
  /** Set when the editor could not start; the panel offers a retry. */
  failure = $state<string | undefined>()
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
  /** Slides: how a .pptx opens (the new Slides or compatibility mode) */
  slidesMode: SlidesMode = 'auto'
  /** Slides: what opening a .pptx found, shown above the editor */
  importSummary = $state<ImportSummary | undefined>()
  /** the next save asks where, even for an opened file (a rebuilt .pptx) */
  saveAsFirst = false

  constructor(
    readonly id: string,
    readonly kind: EditorKind,
    title: string,
    public file: OfficeFile | undefined,
    dirty: boolean,
  ) {
    this.title = title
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

function serialize(tab: Tab, background = false): Promise<OfficeFile> {
  if (tab.serialization) return tab.serialization
  if (!tab.mounted || !tab.channel || tab.closed)
    return Promise.reject(new Error(t('editorNotReady')))
  const requestId = crypto.randomUUID()
  const promise = new Promise<OfficeFile>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      requests.delete(requestId)
      reject(new Error(t('editorTimeout')))
    }, 120_000)
    requests.set(requestId, { tabId: tab.id, resolve, reject, timer })
    tab.send({ type: 'serialize', requestId, background })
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
  if (tab.closed || tab.closing || !tab.mounted || tab.saving) return Promise.resolve()
  return tab.recovery.run(() => persistRecovery(tab))
}

async function persistRecovery(tab: Tab): Promise<void> {
  try {
    const file = await serialize(tab, true)
    if (tab.closed) return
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

function saveWithUserGesture(file: OfficeFile, saveAs: boolean): Promise<OfficeFile> {
  const nativePicker =
    typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  if (!needsFreshSaveGesture(nativePicker, navigator.userActivation))
    return platform.files.save(file, { saveAs })
  return askSaveGesture(file, saveAs)
}

function exportWithUserGesture(file: OfficeFile): Promise<'file-system' | 'download'> {
  const nativePicker =
    typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  if (!needsFreshSaveGesture(nativePicker, navigator.userActivation))
    return platform.files.export(file)
  return askGesture(file.name, () => platform.files.export(file))
}

/** An editor's export: saved by the shell, which tells the editor how it went. */
async function exportForTab(tab: Tab, requestId: string, file: OfficeFile): Promise<void> {
  try {
    const method = await exportWithUserGesture(file)
    notify(
      method === 'download'
        ? t('downloadStartedFor', { name: file.name })
        : t('savedName', { name: file.name }),
    )
    tab.send({ type: 'exported', requestId, outcome: 'saved' })
  } catch (error) {
    tab.send(
      isPlatformCancellation(error)
        ? { type: 'exported', requestId, outcome: 'canceled' }
        : { type: 'exported', requestId, outcome: 'failed', message: messageForError(error) },
    )
  }
}

export async function saveTab(tab: Tab, saveAs = false): Promise<boolean> {
  if (!tab.mounted || tab.saving) return false
  tab.saving = true
  try {
    await tab.recovery.pause()
    if (tab.serialization) await tab.serialization
    const generation = tab.generation
    const file = await serialize(tab)
    const saved = await saveWithUserGesture(file, saveAs || tab.saveAsFirst)
    tab.saveAsFirst = false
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
  }
}

let closing = false
export async function closeTab(tab: Tab): Promise<void> {
  if (tab.closed || tab.saving || closing) return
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
          if (tab.file) await platform.autosave.remove(tab.file.id)
        })
      } catch (error) {
        notify(t('removeRecoveryFailed', { error: messageForError(error) }), true)
        tab.closing = false
        return
      }
    }
  }
  tab.closed = true
  tab.recovery.close()
  clearTimeout(tab.autosaveTimer)
  clearTimeout(tab.loadingTimer)
  tab.send({ type: 'dispose' })
  tab.channel?.close()
  for (const [id, request] of requests) {
    if (request.tabId !== tab.id) continue
    clearTimeout(request.timer)
    request.reject(new Error(t('tabClosed')))
    requests.delete(id)
  }
  const index = workspace.tabs.indexOf(tab)
  workspace.tabs.splice(index, 1)
  if (workspace.active === tab.id) activate(workspace.tabs.at(-1)?.id ?? 'home')
  scheduleSession()
}

/**
 * Open a Slides tab's file again in the other Slides editor, in the same place in the
 * tab bar. Closing asks about unsaved changes first.
 */
/** Close a tab (asking about unsaved changes) and open its file again in its place. */
async function reopenTab(
  tab: Tab,
  kind: EditorKind,
  setup?: (next: Tab) => void,
  from?: OfficeFile,
): Promise<void> {
  const file = from ?? tab.file
  if (!file) return
  const index = workspace.tabs.indexOf(tab)
  await closeTab(tab)
  if (findTab(tab.id)) return
  const next = createTab(kind, from ?? tab.file ?? file)
  setup?.(next)
  workspace.tabs.splice(workspace.tabs.indexOf(next), 1)
  workspace.tabs.splice(Math.min(index, workspace.tabs.length), 0, next)
}

export const reopenSlides = (tab: Tab, mode: 'new' | 'compat') =>
  reopenTab(tab, 'slides', (next) => (next.slidesMode = mode))

/** Open a file in its format's other editor, and open that format there from now on. */
export async function reopenIn(tab: Tab, kind: EditorKind): Promise<void> {
  // the format is the file's as opened: an editor may keep it as something else (Sheets
  // keeps a CSV as a workbook), and the other editor gets the file as it was opened
  const opened = tab.source ?? tab.file
  const choice = opened && editorChoiceFor(opened.name)
  const keptAs = tab.file && choice && !choice.test(tab.file.name)
  const file = keptAs ? opened : tab.file
  await reopenTab(tab, kind, undefined, keptAs ? opened : undefined)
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
  if (data.type === 'mounted') {
    tab.mounted = true
    tab.autosaveTimer = window.setTimeout(() => void autosave(tab), 1800)
    if (workspace.active === tab.id) tab.send({ type: 'focus' })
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
        else request.reject(new Error(data.message))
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
  } else if (data.type === 'import-report') {
    tab.importSummary = data.summary
    // the new Slides rebuilds the file: the first save never overwrites it unasked
    if (data.summary.mode === 'new' && tab.file) tab.saveAsFirst = true
  } else if (data.type === 'command') {
    if (data.command === 'save' || data.command === 'save-as')
      void saveTab(tab, data.command === 'save-as')
    else if (data.command === 'open') void openFiles()
    else if (data.command === 'palette') ui.paletteOpen = true
    else activate('home')
  }
}

/** An island editor finished loading in its iframe: give it its own channel. */
function connect(tab: Tab): void {
  clearTimeout(tab.loadingTimer)
  const channel = new MessageChannel()
  tab.channel = channel.port1
  channel.port1.onmessage = ({ data }: MessageEvent<EditorToShell>) => receive(tab, data)
  tab.frame!.contentWindow!.postMessage(
    {
      type: 'initialize',
      kind: tab.kind,
      file: tab.file,
      theme: theme.effective,
      lang: currentLang(),
      ...(tab.template && !tab.file ? { template: tab.template } : {}),
      ...(tab.blank && !tab.file && !tab.template ? { blank: tab.blank } : {}),
      ...(tab.kind === 'slides' ? { slidesMode: tab.slidesMode } : {}),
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
  clearTimeout(tab.loadingTimer)
  let handle: EditorHandle | undefined
  let disposed = false
  tab.channel = {
    postMessage(message: ShellToEditor) {
      if (message.type === 'serialize')
        void (async () => {
          try {
            if (!handle) throw new Error(t('editorNotReady'))
            receive(tab, {
              type: 'serialized',
              requestId: message.requestId,
              file: await handle.save(),
            })
          } catch (error) {
            receive(tab, {
              type: 'failed',
              requestId: message.requestId,
              message: messageForError(error),
            })
          }
        })()
      else if (message.type === 'saved') handle?.saved?.(message.file)
      else if (message.type === 'lang') handle?.setLang?.(message.lang)
      else if (message.type === 'ai') handle?.setAi?.(message.available)
      else if (message.type === 'theme') handle?.setTheme?.(theme.effective)
      else if (message.type === 'focus') handle?.focus?.()
      else if (message.type === 'dispose') {
        disposed = true
        handle?.dispose()
      }
    },
    close() {},
  } as unknown as MessagePort
  try {
    const { mountEditor } = await load()
    if (disposed) return
    handle = await mountEditor(container, {
      file: tab.file,
      platform,
      lang: currentLang(),
      onDirty: (dirty) => receive(tab, { type: 'dirty', dirty }),
      onTitle: (title) => receive(tab, { type: 'title', title }),
      request: (command) => receive(tab, { type: 'command', command }),
    })
    if (disposed) return handle.dispose()
    handle.setTheme?.(theme.effective)
    handle.setAi?.(ai.available)
    receive(tab, { type: 'mounted' })
  } catch (error) {
    receive(tab, { type: 'failed', message: messageForError(error) })
  }
}

export async function openFile(opened: OfficeFile): Promise<void> {
  // a template opens as a new, unnamed document
  const template = isTemplate(opened.name)
  const file = template ? await fromTemplate(opened) : opened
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
