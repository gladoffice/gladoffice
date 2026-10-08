// SPDX-License-Identifier: Apache-2.0
import {
  platform,
  isPlatformCancellation,
  SavePersistenceError,
  type EditorKind,
  type OfficeFile,
} from '@gladoffice/platform'
import '../../../packages/ui/src/tokens.css'
import './styles.css'
import {
  editors,
  editorKinds,
  fileKind,
  formatBytes,
  messageForError,
  supportedExtensions,
  readHashRoute,
} from './file-kind'
import { fileTile, githubMark, icon } from './icons'
import { prefetchEditor, startIdlePrefetch } from './prefetch'
import { setTheme, type EditorToShell } from './protocol'
import { registerServiceWorker } from './service-worker'
import { RecoveryQueue, hasRecoveryChanges, saveBeforeClose } from './recovery'
import { needsFreshSaveGesture } from './save-intent'
import { BackgroundCaptureDeferred } from './capture-state'

interface Tab {
  id: string
  kind: EditorKind
  title: string
  file?: OfficeFile
  dirty: boolean
  generation: number
  mounted: boolean
  closed: boolean
  closing: boolean
  recovery: RecoveryQueue
  saveMethod?: 'file-system' | 'download'
  saving: boolean
  frame: HTMLIFrameElement
  panel: HTMLElement
  button: HTMLButtonElement
  channel?: MessagePort
  serialization?: Promise<OfficeFile>
  autosaveTimer?: number
  loadingTimer?: number
  lastAutosaveError?: string
}
interface SessionTab {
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
const tabs = new Map<string, Tab>()
const requests = new Map<
  string,
  {
    tabId: string
    resolve: (file: OfficeFile) => void
    reject: (reason: Error) => void
    timer: number
  }
>()
let active = 'home'
let navigationVersion = 0
// The reader's explicit choice lives in localStorage so it applies before the
// first paint. Until they choose, GladOffice follows the system setting.
const themeKey = 'gladoffice-theme'
function storedTheme(): string {
  try {
    const value = localStorage.getItem(themeKey)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}
const darkScheme = window.matchMedia('(prefers-color-scheme: dark)')
let theme = storedTheme()
const effectiveTheme = () =>
  theme === 'dark' || (theme !== 'light' && darkScheme.matches) ? 'dark' : 'light'
setTheme(theme)
const userAgentPlatform = (navigator as Navigator & { userAgentData?: { platform?: string } })
  .userAgentData?.platform
const openShortcut = /Mac|iPhone|iPad|iPod/.test(userAgentPlatform || navigator.platform)
  ? '⌘ O'
  : 'Ctrl+O'
let opening = false
let recentFiles: OfficeFile[] = []
let restoreFinished = false
let aiDispose: (() => void) | undefined
// Whether an AI provider is configured; editor frames hide AI until it is.
let aiAvailable = false
function setAiAvailableEverywhere(available: boolean): void {
  if (available === aiAvailable) return
  aiAvailable = available
  for (const tab of tabs.values()) tab.channel?.postMessage({ type: 'ai', available })
}
let aiGeneration = 0
let sessionTimer: number | undefined
let dragDepth = 0
const startupRoute = readHashRoute(location.hash)
const root = document.querySelector<HTMLDivElement>('#app')!
root.innerHTML = `
  <header class="shell-bar">
    <button class="brand" data-action="home" aria-label="GladOffice home"><span class="brand-mark">${icon('docs')}</span><span>GladOffice</span></button>
    <div class="tab-strip" role="tablist" aria-label="Open files"></div>
    <div class="shell-tools"><span class="connection" id="connection" role="status" aria-label="Connection status"></span><button class="icon-button" id="theme-button" aria-label="Theme: ${effectiveTheme()}" title="Switch to ${effectiveTheme() === 'dark' ? 'light' : 'dark'} theme">${icon(effectiveTheme() === 'dark' ? 'moon' : 'sun')}</button><button class="icon-button" id="ai-button" aria-label="AI settings" title="AI with your own API key">${icon('ai')}</button><a class="icon-button" id="github-link" href="https://github.com/gladoffice/gladoffice" target="_blank" rel="noopener noreferrer" aria-label="GladOffice on GitHub" title="GladOffice on GitHub">${githubMark()}</a></div>
  </header>
  <div class="document-toolbar" id="document-toolbar" hidden><span id="document-kind"></span><span id="document-status" role="status"></span><div class="toolbar-spacer"></div><button class="quiet-button" data-action="open">${icon('open')}Open</button><button class="quiet-button" id="save-as">${icon('saveAs')}Save as</button><button class="primary-button compact" id="save">${icon('save')}Save</button></div>
  <main id="panels">
    <section id="home-panel" aria-label="Home" class="home-panel">
      <div class="home-heading"><div><p class="eyebrow">YOUR WORKSPACE</p><h1>What will you make today?</h1><p class="subtitle">Your files, your browser. Make yourself at home.</p></div><button class="primary-button" data-action="open">${icon('open')}Open file<span class="keyboard-hint" aria-hidden="true">${openShortcut}</span></button></div>
      <section aria-labelledby="new-heading"><div class="section-heading"><h2 id="new-heading">Start something new</h2><span>Six tools. One place.</span></div><div class="create-grid">${editorKinds.map((kind) => `<button class="create-card ${kind}" data-kind="${kind}" aria-label="${editors[kind].action}"><span class="file-icon">${fileTile(kind)}</span><span class="card-title">${editors[kind].label}</span><span class="card-description">${editors[kind].description}</span><span class="card-action">${editors[kind].action}<span aria-hidden="true">↗</span></span></button>`).join('')}</div></section>
      <section class="recent-section" aria-labelledby="recent-heading"><div class="section-heading"><h2 id="recent-heading">Recent files <span id="recent-count" class="count"></span></h2><label class="search-field">${icon('search')}<input id="recent-search" type="search" placeholder="Find a recent file" aria-label="Find a recent file" /></label></div><div id="recent-list" aria-live="polite"><p class="loading-recents">Loading your files…</p></div></section>
      <div class="drop-hint">${icon('open')}<div><strong>A place for all your files</strong><span>Drop a document anywhere to open it. DOCX, XLSX, PPTX, PDF, Markdown and HTML.</span></div><button class="quiet-button" data-action="open">Browse files</button></div>
      <footer class="home-footer"><span class="privacy-indicator"><span aria-hidden="true">◉</span> Local files. No account. No tracking.</span><span id="storage-note">Recent files and recovery copies stay in this browser.</span><span class="license-links"><a href="./licenses/LICENSE" target="_blank" rel="noopener noreferrer">Licenses</a><a href="./licenses/NOTICE" target="_blank" rel="noopener noreferrer">Attribution</a></span></footer>
    </section>
  </main>
  <div id="notices" class="notices" aria-live="polite"></div>
  <div id="drop-overlay" class="drop-overlay" hidden><div>${icon('open')}<h2>Drop your files here</h2><p>They stay on your device.</p></div></div>
  <dialog id="close-dialog" class="shell-dialog"><form method="dialog"><h2>Save your changes?</h2><p id="close-message"></p><div class="dialog-actions"><button value="cancel" class="quiet-button">Cancel</button><button value="discard" class="quiet-button">Discard changes</button><button value="save" class="primary-button">Save</button></div></form></dialog>
  <dialog id="save-dialog" class="shell-dialog"><form method="dialog"><h2>Your file is ready</h2><p id="save-ready-message"></p><div class="dialog-actions"><button value="cancel" class="quiet-button">Cancel</button><button type="button" id="continue-save" class="primary-button" autofocus>Continue saving</button></div></form></dialog>
  <dialog id="ai-dialog" class="shell-dialog ai-dialog"><div class="ai-dialog-heading"><h2>AI with your own key</h2><button id="ai-close" class="icon-button" aria-label="Close AI settings">${icon('close')}</button></div><div id="ai-panel"></div></dialog>`

const home = document.querySelector<HTMLElement>('#home-panel')!
const strip = document.querySelector<HTMLElement>('.tab-strip')!
const toolbar = document.querySelector<HTMLElement>('#document-toolbar')!
const status = document.querySelector<HTMLElement>('#document-status')!
const saveButton = document.querySelector<HTMLButtonElement>('#save')!
const saveAsButton = document.querySelector<HTMLButtonElement>('#save-as')!
const closeDialog = document.querySelector<HTMLDialogElement>('#close-dialog')!
const aiDialog = document.querySelector<HTMLDialogElement>('#ai-dialog')!
const recentList = document.querySelector<HTMLElement>('#recent-list')!
const search = document.querySelector<HTMLInputElement>('#recent-search')!

function notice(message: string, error = false, action?: { label: string; run(): void }): void {
  const item = document.createElement('div')
  item.className = `notice${error ? ' notice-error' : ''}`
  item.setAttribute('role', error ? 'alert' : 'status')
  const content = document.createElement('span')
  content.textContent = message
  item.append(content)
  if (action) {
    const button = document.createElement('button')
    button.textContent = action.label
    button.className = 'quiet-button'
    button.onclick = () => {
      action.run()
      item.remove()
    }
    item.append(button)
  }
  const dismiss = document.createElement('button')
  dismiss.className = 'icon-button'
  dismiss.innerHTML = icon('close')
  dismiss.setAttribute('aria-label', 'Dismiss notification')
  dismiss.onclick = () => item.remove()
  item.append(dismiss)
  document.querySelector('#notices')!.append(item)
  if (!error && !action) setTimeout(() => item.remove(), 7000)
}

function updateNetwork(): void {
  const element = document.querySelector<HTMLElement>('#connection')!
  element.textContent = navigator.onLine ? '' : 'Offline'
  element.classList.toggle('is-offline', !navigator.onLine)
}
window.addEventListener('online', updateNetwork)
window.addEventListener('offline', updateNetwork)
updateNetwork()

function updateTab(tab: Tab): void {
  const title = tab.button.querySelector<HTMLElement>('.tab-title')!
  title.textContent = tab.title
  tab.button.title = tab.title
  tab.button.classList.toggle('is-dirty', tab.dirty)
  tab.button.querySelector('.tab-close')!.setAttribute('aria-label', `Close ${tab.title}`)
  if (active === tab.id) {
    document.title = `${tab.dirty ? '• ' : ''}${tab.title} · GladOffice`
    document.querySelector('#document-kind')!.textContent = editors[tab.kind].label
    status.textContent = !tab.mounted
      ? 'Opening…'
      : tab.saving
        ? 'Saving…'
        : tab.dirty
          ? 'Unsaved changes · local recovery on'
          : tab.saveMethod === 'download'
            ? 'Download started · check Downloads'
            : tab.saveMethod === 'file-system'
              ? 'Saved to file'
              : 'No unsaved changes'
    saveButton.disabled = !tab.mounted || tab.saving
    saveAsButton.disabled = !tab.mounted || tab.saving
  }
}

function activate(id: string, updateRoute = true): void {
  if (updateRoute) navigationVersion += 1
  if (id !== 'home' && !tabs.has(id)) id = 'home'
  active = id
  home.hidden = id !== 'home'
  toolbar.hidden = id === 'home'
  // The GladOffice mark is the way home now that Home has no tab.
  const brand = document.querySelector('.brand')!
  if (id === 'home') brand.setAttribute('aria-current', 'page')
  else brand.removeAttribute('aria-current')
  for (const tab of tabs.values()) {
    const selected = tab.id === id
    tab.panel.hidden = !selected
    tab.button.setAttribute('aria-selected', String(selected))
    tab.button.tabIndex = selected ? 0 : -1
    if (selected) {
      updateTab(tab)
      tab.channel?.postMessage({ type: 'focus' })
    }
  }
  if (id === 'home') {
    document.title = 'GladOffice'
    void refreshRecent()
  }
  if (updateRoute && location.hash !== `#/${id}`) history.pushState(null, '', `#/${id}`)
  scheduleSession()
}

function scheduleSession(): void {
  if (!restoreFinished) return
  clearTimeout(sessionTimer)
  sessionTimer = window.setTimeout(() => {
    const session: SavedSession = {
      tabs: [...tabs.values()]
        .filter((tab) => tab.file)
        .map((tab) => ({
          id: tab.id,
          kind: tab.kind,
          fileId: tab.file!.id,
          title: tab.title,
          dirty: tab.dirty,
        })),
      active,
    }
    void platform.settings
      .set('shell.session', session)
      .catch((error) => notice(`Could not remember open tabs: ${messageForError(error)}`, true))
  }, 250)
}

function serialize(tab: Tab, background = false): Promise<OfficeFile> {
  if (tab.serialization) return tab.serialization
  if (!tab.mounted || !tab.channel || tab.closed)
    return Promise.reject(new Error('The editor is not ready.'))
  const requestId = crypto.randomUUID()
  const promise = new Promise<OfficeFile>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      requests.delete(requestId)
      reject(
        new Error('The editor took too long to save. Your tab is still open; please try again.'),
      )
    }, 120_000)
    requests.set(requestId, { tabId: tab.id, resolve, reject, timer })
    tab.channel!.postMessage({ type: 'serialize', requestId, background })
  })
  tab.serialization = promise
  void promise
    .finally(() => {
      tab.serialization = undefined
    })
    .catch(() => {})
  return promise
}

function autosave(tab: Tab): Promise<void> {
  if (tab.closed || tab.closing || !tab.mounted || tab.saving) return Promise.resolve()
  return tab.recovery.run(() => persistRecovery(tab))
}

async function persistRecovery(tab: Tab): Promise<void> {
  try {
    const file = await serialize(tab, true)
    if (tab.closed) return
    await platform.autosave.put(file)
    tab.file = file
    tab.lastAutosaveError = undefined
    scheduleSession()
  } catch (error) {
    if (error instanceof BackgroundCaptureDeferred) return
    const message = messageForError(error)
    if (message !== tab.lastAutosaveError)
      notice(
        `Local recovery for “${tab.title}” failed: ${message}. Save a copy to keep your work.`,
        true,
      )
    tab.lastAutosaveError = message
  }
}

function saveWithUserGesture(file: OfficeFile, saveAs: boolean): Promise<OfficeFile> {
  const nativePicker =
    typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  if (!needsFreshSaveGesture(nativePicker, navigator.userActivation))
    return platform.files.save(file, { saveAs })
  const dialog = document.querySelector<HTMLDialogElement>('#save-dialog')!
  const button = document.querySelector<HTMLButtonElement>('#continue-save')!
  document.querySelector('#save-ready-message')!.textContent =
    `“${file.name}” is ready. Continue to let your browser choose a location or confirm file access.`
  return new Promise<OfficeFile>((resolve, reject) => {
    let started = false
    const cleanup = () => {
      dialog.removeEventListener('close', cancel)
      button.removeEventListener('click', save)
    }
    const cancel = () => {
      if (!started) {
        cleanup()
        reject(new DOMException('Save canceled', 'AbortError'))
      }
    }
    const save = () => {
      started = true
      cleanup()
      // Invoke directly inside this trusted click, before any await. This is a
      // fresh browser user gesture, not an automatic retry of a denied picker.
      const result = platform.files.save(file, { saveAs })
      dialog.close()
      result.then(resolve, reject)
    }
    dialog.addEventListener('close', cancel)
    button.addEventListener('click', save)
    dialog.showModal()
  })
}

async function saveTab(tab: Tab, saveAs = false): Promise<boolean> {
  if (!tab.mounted || tab.saving) return false
  tab.saving = true
  updateTab(tab)
  try {
    await tab.recovery.pause()
    if (tab.serialization) await tab.serialization
    const generation = tab.generation
    const file = await serialize(tab)
    const saved = await saveWithUserGesture(file, saveAs)
    tab.file = saved
    tab.title = saved.name
    if (tab.generation === generation) tab.dirty = false
    const result = platform.files.lastSaveResult(saved.id)
    tab.saveMethod = result?.method
    tab.channel?.postMessage({ type: 'saved', file: saved, result, clean: !tab.dirty })
    notice(
      result?.method === 'download'
        ? `Download started for “${saved.name}”. Check your browser's downloads to keep the file.`
        : `Saved “${saved.name}”.`,
    )
    scheduleSession()
    void refreshRecent()
    return true
  } catch (error) {
    if (error instanceof SavePersistenceError) {
      notice(
        `${error.result.method === 'download' ? 'The download started' : 'The file was saved'}, but the browser recovery copy could not be updated: ${error.message}`,
        true,
      )
    } else if (!isPlatformCancellation(error))
      notice(`Could not save “${tab.title}”: ${messageForError(error)}`, true)
    return false
  } finally {
    tab.saving = false
    tab.recovery.resume()
    updateTab(tab)
    if (tab.dirty && !tab.closed) void autosave(tab)
  }
}

async function closeTab(tab: Tab): Promise<void> {
  if (tab.closed || tab.saving || closeDialog.open) return
  if (tab.dirty) {
    document.querySelector('#close-message')!.textContent =
      `“${tab.title}” has changes that haven't been saved to a file.`
    closeDialog.returnValue = 'cancel'
    const choice = new Promise<string>((resolve) =>
      closeDialog.addEventListener('close', () => resolve(closeDialog.returnValue), { once: true }),
    )
    closeDialog.showModal()
    const answer = await choice
    if (
      answer === 'cancel' ||
      !answer ||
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
        notice(`Could not remove the recovery copy: ${messageForError(error)}`, true)
        tab.closing = false
        return
      }
    }
  }
  tab.closed = true
  tab.recovery.close()
  clearTimeout(tab.autosaveTimer)
  clearTimeout(tab.loadingTimer)
  tab.channel?.postMessage({ type: 'dispose' })
  tab.channel?.close()
  for (const [id, request] of requests) {
    if (request.tabId !== tab.id) continue
    clearTimeout(request.timer)
    request.reject(new Error('The tab was closed.'))
    requests.delete(id)
  }
  tab.panel.remove()
  tab.button.remove()
  tabs.delete(tab.id)
  if (active === tab.id) activate([...tabs.keys()].at(-1) ?? 'home')
  scheduleSession()
}

function editorFailure(tab: Tab, message: string): void {
  const loading = tab.panel.querySelector<HTMLElement>('.editor-loading')!
  loading.classList.add('editor-error')
  loading.replaceChildren()
  const heading = document.createElement('h2')
  heading.textContent = `Could not open ${tab.title}`
  const text = document.createElement('p')
  text.textContent = message
  const retry = document.createElement('button')
  retry.className = 'primary-button'
  retry.textContent = 'Try again'
  retry.onclick = () => {
    const file = tab.file
    const kind = tab.kind
    void closeTab(tab).then(() => {
      if (!tabs.has(tab.id)) createTab(kind, file)
    })
  }
  loading.append(heading, text, retry)
}

function createTab(
  kind: EditorKind,
  file?: OfficeFile,
  saved?: SessionTab,
  activateOnCreate = true,
): Tab {
  if (file) {
    const existing = [...tabs.values()].find((tab) => tab.file?.id === file.id)
    if (existing) {
      if (activateOnCreate) activate(existing.id)
      return existing
    }
  }
  const id = saved?.id ?? crypto.randomUUID()
  const title = saved?.title ?? file?.name ?? `Untitled ${editors[kind].label.toLowerCase()}`
  const panel = document.createElement('section')
  panel.id = `panel-${id}`
  panel.className = 'editor-panel'
  panel.setAttribute('role', 'tabpanel')
  panel.setAttribute('aria-labelledby', `tab-${id}`)
  panel.innerHTML =
    '<div class="editor-loading" role="status"><span class="spinner" aria-hidden="true"></span><span>Opening your workspace…</span></div>'
  const frame = document.createElement('iframe')
  frame.className = 'editor-frame'
  frame.allowFullscreen = true
  frame.allow = 'clipboard-read; clipboard-write; fullscreen'
  frame.dataset.editorKind = kind
  frame.title = `${editors[kind].label} editor: ${title}`
  frame.src = new URL('editor.html', document.baseURI).href
  const button = document.createElement('button')
  button.id = `tab-${id}`
  button.className = `tab ${kind}`
  button.setAttribute('role', 'tab')
  button.setAttribute('aria-controls', panel.id)
  button.innerHTML = `${fileTile(kind)}<span class="tab-title"></span><span class="dirty-dot" aria-label="Unsaved changes"></span><span class="tab-close" role="button" tabindex="-1">${icon('close')}</span>`
  const tab: Tab = {
    id,
    kind,
    title,
    file,
    dirty: saved?.dirty ?? false,
    generation: 0,
    mounted: false,
    closed: false,
    closing: false,
    recovery: new RecoveryQueue(),
    saving: false,
    frame,
    panel,
    button,
  }
  tabs.set(id, tab)
  tab.loadingTimer = window.setTimeout(() => {
    if (!tab.closed && !tab.channel)
      editorFailure(
        tab,
        'The editor could not load. Check your connection and try again. An editor must be loaded once online before it can open offline.',
      )
  }, 15_000)
  button.onclick = (event) => {
    if ((event.target as Element).closest('.tab-close')) void closeTab(tab)
    else activate(id)
  }
  button.addEventListener('auxclick', (event) => {
    if (event.button === 1) {
      event.preventDefault()
      void closeTab(tab)
    }
  })
  button.addEventListener('keydown', (event) => {
    if (event.key === 'Delete') {
      event.preventDefault()
      void closeTab(tab)
    }
  })
  strip.append(button)
  panel.append(frame)
  document.querySelector('#panels')!.append(panel)
  updateTab(tab)
  if (activateOnCreate) activate(id)
  else panel.hidden = true
  return tab
}

window.addEventListener('message', (event: MessageEvent<EditorToShell>) => {
  if (event.origin !== location.origin || event.data?.type !== 'ready') return
  const tab = [...tabs.values()].find((candidate) => candidate.frame.contentWindow === event.source)
  if (!tab || tab.channel || tab.closed) return
  clearTimeout(tab.loadingTimer)
  const channel = new MessageChannel()
  tab.channel = channel.port1
  channel.port1.onmessage = ({ data }: MessageEvent<EditorToShell>) => {
    if (tab.closed) return
    if (data.type === 'mounted') {
      tab.mounted = true
      tab.panel.querySelector('.editor-loading')?.remove()
      updateTab(tab)
      tab.autosaveTimer = window.setTimeout(() => void autosave(tab), 1800)
      if (active === tab.id) tab.channel?.postMessage({ type: 'focus' })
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
      updateTab(tab)
      clearTimeout(tab.autosaveTimer)
      if (tab.dirty) tab.autosaveTimer = window.setTimeout(() => void autosave(tab), 1200)
    } else if (data.type === 'title') {
      if (data.title.trim()) tab.title = data.title
      updateTab(tab)
    } else if (data.type === 'serialized' || data.type === 'failed') {
      if (data.requestId) {
        const request = requests.get(data.requestId)
        if (request?.tabId === tab.id) {
          clearTimeout(request.timer)
          requests.delete(data.requestId)
          if (data.type === 'serialized') request.resolve(data.file)
          else request.reject(new Error(data.message))
        }
      } else if (data.type === 'failed') editorFailure(tab, data.message)
    } else if (data.type === 'dropped-files') {
      void acceptDroppedFiles(data.files)
    } else if (data.type === 'new-document') {
      if (editorKinds.includes(data.kind)) createTab(data.kind)
    } else if (data.type === 'command') {
      if (data.command === 'save' || data.command === 'save-as')
        void saveTab(tab, data.command === 'save-as')
      else if (data.command === 'open') void openFiles()
      else activate('home')
    }
  }
  tab.frame.contentWindow!.postMessage(
    { type: 'initialize', kind: tab.kind, file: tab.file, theme, ai: aiAvailable },
    location.origin,
    [channel.port2],
  )
})

async function openFile(file: OfficeFile): Promise<void> {
  const existing = [...tabs.values()].find((tab) => tab.file?.id === file.id)
  if (existing) {
    activate(existing.id)
    return
  }
  const kind = fileKind(file.name, file.mimeType)
  if (!kind) {
    notice(
      `“${file.name}” is not a supported file type. Open DOCX, XLSX, PPTX, PDF, Markdown or HTML.`,
      true,
    )
    return
  }
  void prefetchEditor(kind, true)
  try {
    const recovery = await platform.autosave.get(file.id)
    if (hasRecoveryChanges(file, recovery)) {
      const recover = await platform.dialogs.confirm(
        `A newer local recovery copy of “${file.name}” is available. Restore it?`,
      )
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
    createTab(kind, file)
  } catch (error) {
    notice(`Could not open “${file.name}”: ${messageForError(error)}`, true)
  }
}

async function openFiles(accept = supportedExtensions): Promise<void> {
  if (opening) return
  opening = true
  try {
    const files = await platform.files.open({ accept, multiple: true })
    for (const file of files) await openFile(file)
    await refreshRecent()
  } catch (error) {
    if (!isPlatformCancellation(error))
      notice(`Could not open the file: ${messageForError(error)}`, true)
  } finally {
    opening = false
  }
}

function renderRecent(): void {
  const query = search.value.trim().toLowerCase()
  const filtered = recentFiles.filter((file) => file.name.toLowerCase().includes(query))
  document.querySelector('#recent-count')!.textContent = recentFiles.length
    ? String(recentFiles.length)
    : ''
  recentList.replaceChildren()
  if (!filtered.length) {
    const empty = document.createElement('div')
    empty.className = 'empty-recents'
    empty.innerHTML = `${icon(query ? 'search' : 'docs')}<strong></strong><span></span>`
    empty.querySelector('strong')!.textContent = query
      ? 'No matching files'
      : 'Your next project starts here'
    empty.querySelector('span')!.textContent = query
      ? 'Try another name.'
      : 'Create something new or open a file. Your recent work will appear here.'
    recentList.append(empty)
    return
  }
  const list = document.createElement('ul')
  list.className = 'recent-files'
  for (const file of filtered) {
    const kind = fileKind(file.name, file.mimeType) ?? 'docs'
    const li = document.createElement('li')
    const button = document.createElement('button')
    button.className = `recent-file ${kind}`
    button.innerHTML = `${fileTile(kind)}<span class="recent-file-name"></span><span class="recent-file-meta"></span><span class="recent-file-date"></span>`
    button.querySelector('.recent-file-name')!.textContent = file.name
    button.querySelector('.recent-file-meta')!.textContent =
      `${editors[kind].label} · ${formatBytes(file.bytes.byteLength)}`
    button.querySelector('.recent-file-date')!.textContent = new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
    }).format(file.lastModified)
    button.onclick = () => void openFile(file)
    button.onpointerenter = () => void prefetchEditor(kind, true)
    li.append(button)
    list.append(li)
  }
  recentList.append(list)
}

async function refreshRecent(): Promise<void> {
  try {
    recentFiles = await platform.files.recent()
    renderRecent()
  } catch (error) {
    recentList.textContent = 'Recent files are unavailable. You can still create or open a file.'
    notice(`Browser storage is unavailable: ${messageForError(error)}`, true)
  }
}
search.addEventListener('input', renderRecent)

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-action]')) {
  button.onclick = () => (button.dataset.action === 'home' ? activate('home') : void openFiles())
}
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-kind]')) {
  const kind = button.dataset.kind as EditorKind
  button.onclick = () => (kind === 'pdf' ? void openFiles(['.pdf']) : createTab(kind))
  button.onpointerenter = button.onfocus = () => void prefetchEditor(kind, true)
}
saveButton.onclick = () => {
  const tab = tabs.get(active)
  if (tab) void saveTab(tab)
}
saveAsButton.onclick = () => {
  const tab = tabs.get(active)
  if (tab) void saveTab(tab, true)
}
window.addEventListener('hashchange', () => activate(readHashRoute(location.hash), false))
window.addEventListener('keydown', (event) => {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return
  const key = event.key.toLowerCase()
  if (key === 'o') {
    event.preventDefault()
    void openFiles()
  }
  if (key === 's' && tabs.has(active)) {
    event.preventDefault()
    void saveTab(tabs.get(active)!, event.shiftKey)
  }
})
strip.addEventListener('keydown', (event) => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  const buttons = [...strip.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  if (index < 0) return
  event.preventDefault()
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? buttons.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length
  buttons[next].focus()
  buttons[next].click()
})

// Use a full-screen overlay on drag so file drops over editor frames remain in
// the shell. In-frame drops are additionally forwarded by the runtime.
const overlay = document.querySelector<HTMLElement>('#drop-overlay')!
const isFileDrag = (event: DragEvent) => event.dataTransfer?.types.includes('Files')
window.addEventListener('dragenter', (event) => {
  if (isFileDrag(event)) {
    event.preventDefault()
    dragDepth += 1
    overlay.hidden = false
  }
})
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1)
  if (!dragDepth) overlay.hidden = true
})
window.addEventListener('dragover', (event) => {
  if (isFileDrag(event)) {
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  }
})
window.addEventListener('drop', (event) => {
  if (!isFileDrag(event)) return
  event.preventDefault()
  dragDepth = 0
  overlay.hidden = true
  void acceptDroppedFiles([...event.dataTransfer!.files])
})
window.addEventListener('blur', () => {
  dragDepth = 0
  overlay.hidden = true
})
async function acceptDroppedFiles(files: File[]): Promise<void> {
  for (const file of files) {
    const kind = fileKind(file.name, file.type)
    if (!kind) {
      notice(
        `“${file.name}” is not a supported file type. Open DOCX, XLSX, PPTX, PDF, Markdown or HTML.`,
        true,
      )
      continue
    }
    void prefetchEditor(kind, true)
    try {
      await openFile(await platform.files.fromFile(file))
    } catch (error) {
      notice(`Could not read “${file.name}”: ${messageForError(error)}`, true)
    }
  }
  await refreshRecent()
}

window.addEventListener('beforeunload', (event) => {
  if ([...tabs.values()].some((tab) => tab.dirty)) {
    event.preventDefault()
    event.returnValue = ''
  }
})
window.setInterval(() => {
  for (const tab of tabs.values()) if (tab.dirty) void autosave(tab)
}, 15_000)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) for (const tab of tabs.values()) if (tab.dirty) void autosave(tab)
})

function updateThemeButton(): void {
  const current = effectiveTheme()
  const button = document.querySelector<HTMLButtonElement>('#theme-button')!
  button.innerHTML = icon(current === 'dark' ? 'moon' : 'sun')
  button.setAttribute('aria-label', `Theme: ${current}`)
  button.title = `Switch to ${current === 'dark' ? 'light' : 'dark'} theme`
}
function applyTheme(next: string): void {
  theme = next
  setTheme(theme)
  updateThemeButton()
  for (const tab of tabs.values()) tab.channel?.postMessage({ type: 'theme', theme })
}
darkScheme.addEventListener('change', () => {
  if (theme === 'system') updateThemeButton()
})
document.querySelector<HTMLButtonElement>('#theme-button')!.onclick = () => {
  applyTheme(effectiveTheme() === 'dark' ? 'light' : 'dark')
  try {
    localStorage.setItem(themeKey, theme)
  } catch {
    /* Private modes may refuse storage; the choice still applies to this visit. */
  }
  // Editor frames read the setting when they start.
  void platform.settings
    .set('theme', theme)
    .catch((error) => notice(`Could not save theme: ${messageForError(error)}`, true))
}
document.querySelector<HTMLButtonElement>('#ai-close')!.onclick = () => aiDialog.close()
aiDialog.addEventListener('close', () => {
  aiGeneration += 1
  aiDispose?.()
  aiDispose = undefined
  document.querySelector('#ai-panel')!.replaceChildren()
})
document.querySelector<HTMLButtonElement>('#ai-button')!.onclick = async () => {
  if (aiDialog.open) return
  aiDialog.showModal()
  const generation = ++aiGeneration
  const container = document.querySelector<HTMLElement>('#ai-panel')!
  container.textContent = 'Loading local AI settings…'
  try {
    const { mountAiPanel } = await import('@gladoffice/ai-web')
    if (!aiDialog.open || generation !== aiGeneration) return
    container.replaceChildren()
    const handle = await mountAiPanel(container)
    if (!aiDialog.open || generation !== aiGeneration) {
      handle.dispose()
      return
    }
    aiDispose = () => handle.dispose()
  } catch (error) {
    container.textContent = `AI settings could not load: ${messageForError(error)}`
  }
}

async function initialize(): Promise<void> {
  const navigationAtStart = navigationVersion
  // Loaded after first paint: the shell bundle never carries the AI client.
  void import('@gladoffice/ai-web/settings')
    .then(({ getConfiguration, onConfigurationChange }) => {
      const refresh = () =>
        void getConfiguration()
          .then((configuration) => setAiAvailableEverywhere(configuration !== null))
          .catch(() => setAiAvailableEverywhere(false))
      onConfigurationChange(refresh)
      refresh()
    })
    .catch(() => {
      /* AI stays hidden if its settings cannot load. */
    })
  try {
    // Earlier releases kept the choice only in browser settings storage.
    if (theme === 'system') {
      const saved = await platform.settings.get('theme', 'system')
      if (saved === 'light' || saved === 'dark') {
        applyTheme(saved)
        try {
          localStorage.setItem(themeKey, saved)
        } catch {
          /* Storage refused: keep the theme for this visit only. */
        }
      }
    }
  } catch (error) {
    notice(`Preferences could not load: ${messageForError(error)}`, true)
  }
  await refreshRecent()
  try {
    const session = await platform.settings.get<SavedSession>('shell.session', {
      tabs: [],
      active: 'home',
    })
    // Session restoration is also lazy: even a warm cached document must not
    // start an editor or WASM request before the home page has painted.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    )
    let recovered = 0
    for (const saved of session.tabs) {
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
      if ([...tabs.values()].some((tab) => tab.file?.id === recovery.id)) continue
      const original = await platform.files.get(recovery.id)
      const kind = fileKind(recovery.name, recovery.mimeType)
      if (!kind || !hasRecoveryChanges(original, recovery)) continue
      notice(`A local recovery copy of “${recovery.name}” is available.`, false, {
        label: 'Restore',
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
    const routed = startupRoute
    if (navigationVersion === navigationAtStart)
      activate(tabs.has(routed) || routed === 'home' ? routed : session.active, false)
    if (recovered)
      notice(
        `Restored ${recovered} ${recovered === 1 ? 'file' : 'files'} from local recovery. Save a copy to keep your work outside this browser.`,
      )
  } catch (error) {
    notice(`Open tabs could not be restored: ${messageForError(error)}`, true)
  } finally {
    restoreFinished = true
    scheduleSession()
  }
}

registerServiceWorker(
  (apply) =>
    notice('An GladOffice update is ready.', false, {
      label: 'Reload',
      run: () => {
        if (
          ![...tabs.values()].some((tab) => tab.dirty) ||
          window.confirm(
            'Some files have unsaved changes. Save your work before reloading. Reload anyway?',
          )
        )
          apply()
      },
    }),
  (message) => notice(message, true),
)
startIdlePrefetch()
void initialize()
