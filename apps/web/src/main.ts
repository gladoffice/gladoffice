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
  editorKinds,
  fileKind,
  formatBytes,
  messageForError,
  supportedExtensions,
  readHashRoute,
} from './file-kind'
import { htmlLang, LANGS, type Lang } from '@gladoffice/i18n'
import { gladofficeLogo } from './brand'
import { fileTile, githubMark, icon } from './icons'
import { loadShellStrings, t } from './i18n'
import {
  applyDocumentLanguage,
  nativeLanguageNames,
  resolveLanguage,
  storeLanguage,
} from './language'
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
// Strings load before anything renders; English needs no extra request.
const lang: Lang = await loadShellStrings(resolveLanguage())
applyDocumentLanguage(lang)
const kindLabel = (kind: EditorKind) => t(`label_${kind}`)
const kindAction = (kind: EditorKind) => t(`action_${kind}`)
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
    <button class="brand" data-action="home" aria-label="${t('brandHome')}">${gladofficeLogo}</button>
    <div class="tab-strip" role="tablist" aria-label="${t('openTabs')}"></div>
    <div class="shell-tools"><span class="connection" id="connection" role="status" aria-label="${t('connectionStatus')}"></span><label class="icon-button language-picker" title="${t('language')}">${icon('language')}<select id="language-select" aria-label="${t('language')}">${LANGS.map((code) => `<option value="${code}" lang="${htmlLang(code)}"${code === lang ? ' selected' : ''}>${nativeLanguageNames[code]}</option>`).join('')}</select></label><button class="icon-button" id="theme-button" aria-label="${t(effectiveTheme() === 'dark' ? 'themeIsDark' : 'themeIsLight')}" title="${t(effectiveTheme() === 'dark' ? 'switchToLight' : 'switchToDark')}">${icon(effectiveTheme() === 'dark' ? 'moon' : 'sun')}</button><button class="icon-button" id="ai-button" aria-label="${t('aiSettings')}" title="${t('aiSettingsTip')}">${icon('ai')}</button><a class="icon-button" id="github-link" href="https://github.com/gladoffice/gladoffice" target="_blank" rel="noopener noreferrer" aria-label="${t('github')}" title="${t('github')}">${githubMark()}</a></div>
  </header>
  <main id="panels">
    <section id="home-panel" aria-label="${t('home')}" class="home-panel">
      <div class="home-heading"><div><p class="eyebrow">${t('eyebrow')}</p><h1>${t('heading')}</h1><p class="subtitle">${t('slogan')}</p><p class="subtitle-note">${t('sloganNote')}</p></div><button class="primary-button" data-action="open">${icon('open')}${t('openFile')}<span class="keyboard-hint" aria-hidden="true">${openShortcut}</span></button></div>
      <section aria-labelledby="new-heading"><div class="section-heading"><h2 id="new-heading">${t('startNew')}</h2><span>${t('sixTools')}</span></div><div class="create-grid">${editorKinds.map((kind) => `<button class="create-card ${kind}" data-kind="${kind}" aria-label="${kindAction(kind)}"><span class="file-icon">${fileTile(kind)}</span><span class="card-title">${kindLabel(kind)}</span><span class="card-description">${t(`description_${kind}`)}</span><span class="card-action">${kindAction(kind)}<span aria-hidden="true">↗</span></span></button>`).join('')}</div></section>
      <section class="recent-section" aria-labelledby="recent-heading"><div class="section-heading"><h2 id="recent-heading">${t('recentFiles')} <span id="recent-count" class="count"></span></h2><label class="search-field">${icon('search')}<input id="recent-search" type="search" placeholder="${t('findRecent')}" aria-label="${t('findRecent')}" /></label></div><div id="recent-list" aria-live="polite"><p class="loading-recents">${t('loadingFiles')}</p></div></section>
      <div class="drop-hint">${icon('open')}<div><strong>${t('dropTitle')}</strong><span>${t('dropText')}</span></div><button class="quiet-button" data-action="open">${t('browseFiles')}</button></div>
      <footer class="home-footer"><span class="privacy-indicator"><span aria-hidden="true">◉</span> ${t('footerPrivacy')}</span><span id="storage-note">${t('footerStorage')}</span><span class="license-links"><a href="./licenses/LICENSE" target="_blank" rel="noopener noreferrer">${t('licenses')}</a><a href="./licenses/NOTICE" target="_blank" rel="noopener noreferrer">${t('attribution')}</a></span></footer>
    </section>
  </main>
  <div id="notices" class="notices" aria-live="polite"></div>
  <div id="drop-overlay" class="drop-overlay" hidden><div>${icon('open')}<h2>${t('dropOverlayTitle')}</h2><p>${t('dropOverlayText')}</p></div></div>
  <dialog id="close-dialog" class="shell-dialog"><form method="dialog"><h2>${t('closeTitle')}</h2><p id="close-message"></p><div class="dialog-actions"><button value="cancel" class="quiet-button">${t('cancel')}</button><button value="discard" class="quiet-button">${t('discard')}</button><button value="save" class="primary-button">${t('save')}</button></div></form></dialog>
  <dialog id="save-dialog" class="shell-dialog"><form method="dialog"><h2>${t('saveReadyTitle')}</h2><p id="save-ready-message"></p><div class="dialog-actions"><button value="cancel" class="quiet-button">${t('cancel')}</button><button type="button" id="continue-save" class="primary-button" autofocus>${t('continueSaving')}</button></div></form></dialog>
  <dialog id="ai-dialog" class="shell-dialog ai-dialog"><div class="ai-dialog-heading"><h2>${t('aiDialogTitle')}</h2><button id="ai-close" class="icon-button" aria-label="${t('closeAiSettings')}">${icon('close')}</button></div><div id="ai-panel"></div></dialog>`

const home = document.querySelector<HTMLElement>('#home-panel')!
const strip = document.querySelector<HTMLElement>('.tab-strip')!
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
  dismiss.setAttribute('aria-label', t('dismiss'))
  dismiss.onclick = () => item.remove()
  item.append(dismiss)
  document.querySelector('#notices')!.append(item)
  if (!error && !action) setTimeout(() => item.remove(), 7000)
}

function updateNetwork(): void {
  const element = document.querySelector<HTMLElement>('#connection')!
  element.textContent = navigator.onLine ? '' : t('offline')
  element.classList.toggle('is-offline', !navigator.onLine)
}
window.addEventListener('online', updateNetwork)
window.addEventListener('offline', updateNetwork)
updateNetwork()

function tabStatus(tab: Tab): string {
  if (!tab.mounted) return t('statusOpening')
  if (tab.saving) return t('statusSaving')
  if (tab.dirty) return t('statusUnsaved')
  if (tab.saveMethod === 'download') return t('statusDownloaded')
  if (tab.saveMethod === 'file-system') return t('statusSaved')
  return t('statusClean')
}

function updateTab(tab: Tab): void {
  const title = tab.button.querySelector<HTMLElement>('.tab-title')!
  title.textContent = tab.title
  // The document's save state lives in the tab tooltip; the dot marks unsaved work.
  tab.button.title = `${tab.title} — ${tabStatus(tab)}`
  tab.button.classList.toggle('is-dirty', tab.dirty)
  tab.button
    .querySelector('.tab-close')!
    .setAttribute('aria-label', t('closeTab', { name: tab.title }))
  if (active === tab.id) document.title = `${tab.dirty ? '• ' : ''}${tab.title} · GladOffice`
}

function activate(id: string, updateRoute = true): void {
  if (updateRoute) navigationVersion += 1
  if (id !== 'home' && !tabs.has(id)) id = 'home'
  active = id
  home.hidden = id !== 'home'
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
    document.title = t('pageTitle')
    void refreshRecent()
  }
  if (updateRoute && location.hash !== `#/${id}`) history.pushState(null, '', `#/${id}`)
  scheduleSession()
}

function saveSession(): Promise<void> {
  clearTimeout(sessionTimer)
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
  return platform.settings
    .set('shell.session', session)
    .catch((error) => notice(t('rememberTabsFailed', { error: messageForError(error) }), true))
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
      notice(t('recoveryFailed', { name: tab.title, error: message }), true)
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
  document.querySelector('#save-ready-message')!.textContent = t('saveReadyMessage', {
    name: file.name,
  })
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
        ? t('downloadStartedFor', { name: saved.name })
        : t('savedName', { name: saved.name }),
    )
    scheduleSession()
    void refreshRecent()
    return true
  } catch (error) {
    if (error instanceof SavePersistenceError) {
      notice(
        t(error.result.method === 'download' ? 'downloadedButNoRecovery' : 'savedButNoRecovery', {
          error: error.message,
        }),
        true,
      )
    } else if (!isPlatformCancellation(error))
      notice(t('saveFailed', { name: tab.title, error: messageForError(error) }), true)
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
    document.querySelector('#close-message')!.textContent = t('closeMessage', { name: tab.title })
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
        notice(t('removeRecoveryFailed', { error: messageForError(error) }), true)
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
    request.reject(new Error(t('tabClosed')))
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
  heading.textContent = t('couldNotOpenTitle', { name: tab.title })
  const text = document.createElement('p')
  text.textContent = message
  const retry = document.createElement('button')
  retry.className = 'primary-button'
  retry.textContent = t('tryAgain')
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
  const title = saved?.title ?? file?.name ?? t(`untitled_${kind}`)
  const panel = document.createElement('section')
  panel.id = `panel-${id}`
  panel.className = 'editor-panel'
  panel.setAttribute('role', 'tabpanel')
  panel.setAttribute('aria-labelledby', `tab-${id}`)
  panel.innerHTML = `<div class="editor-loading" role="status"><span class="spinner" aria-hidden="true"></span><span>${t('openingWorkspace')}</span></div>`
  const frame = document.createElement('iframe')
  frame.className = 'editor-frame'
  frame.allowFullscreen = true
  frame.allow = 'clipboard-read; clipboard-write; fullscreen'
  frame.dataset.editorKind = kind
  frame.title = t('editorFrameTitle', { kind: kindLabel(kind), name: title })
  frame.src = new URL('editor.html', document.baseURI).href
  const button = document.createElement('button')
  button.id = `tab-${id}`
  button.className = `tab ${kind}`
  button.setAttribute('role', 'tab')
  button.setAttribute('aria-controls', panel.id)
  button.innerHTML = `${fileTile(kind)}<span class="tab-title"></span><span class="dirty-dot" aria-label="${t('unsavedChanges')}"></span><span class="tab-close" role="button" tabindex="-1">${icon('close')}</span>`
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
    if (!tab.closed && !tab.channel) editorFailure(tab, t('editorLoadFailed'))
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
    { type: 'initialize', kind: tab.kind, file: tab.file, theme, lang, ai: aiAvailable },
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
    notice(t('unsupportedType', { name: file.name }), true)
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
    createTab(kind, file)
  } catch (error) {
    notice(t('openNamedFailed', { name: file.name, error: messageForError(error) }), true)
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
      notice(t('openFailed', { error: messageForError(error) }), true)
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
    empty.querySelector('strong')!.textContent = t(query ? 'noMatches' : 'emptyTitle')
    empty.querySelector('span')!.textContent = t(query ? 'tryAnotherName' : 'emptyText')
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
      `${kindLabel(kind)} · ${formatBytes(file.bytes.byteLength)}`
    button.querySelector('.recent-file-date')!.textContent = new Intl.DateTimeFormat(
      htmlLang(lang),
      {
        month: 'short',
        day: 'numeric',
      },
    ).format(file.lastModified)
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
    recentList.textContent = t('recentUnavailable')
    notice(t('storageUnavailable', { error: messageForError(error) }), true)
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
      notice(t('unsupportedType', { name: file.name }), true)
      continue
    }
    void prefetchEditor(kind, true)
    try {
      await openFile(await platform.files.fromFile(file))
    } catch (error) {
      notice(t('readFailed', { name: file.name, error: messageForError(error) }), true)
    }
  }
  await refreshRecent()
}

// Set once the reader has already confirmed a reload, so the browser does not ask again.
let reloading = false
window.addEventListener('beforeunload', (event) => {
  if (!reloading && [...tabs.values()].some((tab) => tab.dirty)) {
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
  button.setAttribute('aria-label', t(current === 'dark' ? 'themeIsDark' : 'themeIsLight'))
  button.title = t(current === 'dark' ? 'switchToLight' : 'switchToDark')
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
    .catch((error) => notice(t('themeSaveFailed', { error: messageForError(error) }), true))
}
// Reloading applies the new language everywhere; open tabs come back from the
// session and recovery copies, so unsaved work is captured first.
function confirmReload(): boolean {
  return ![...tabs.values()].some((tab) => tab.dirty) || window.confirm(t('reloadConfirm'))
}
async function prepareReload(): Promise<void> {
  await Promise.allSettled([...tabs.values()].filter((tab) => tab.dirty).map(autosave))
  // A new document joins the session only once its first recovery copy exists.
  if (restoreFinished) await saveSession()
  reloading = true
}
const languageSelect = document.querySelector<HTMLSelectElement>('#language-select')!
languageSelect.onchange = async () => {
  const next = languageSelect.value as Lang
  if (!confirmReload()) {
    languageSelect.value = lang
    return
  }
  if (!storeLanguage(next)) {
    languageSelect.value = lang
    notice(t('languageSaveFailed'), true)
    return
  }
  await prepareReload()
  location.reload()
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
  container.textContent = t('aiLoading')
  try {
    const { mountAiPanel } = await import('@gladoffice/ai-web')
    if (!aiDialog.open || generation !== aiGeneration) return
    container.replaceChildren()
    const handle = await mountAiPanel(container, { lang })
    if (!aiDialog.open || generation !== aiGeneration) {
      handle.dispose()
      return
    }
    aiDispose = () => handle.dispose()
  } catch (error) {
    container.textContent = t('aiLoadFailed', { error: messageForError(error) })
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
    notice(t('prefsFailed', { error: messageForError(error) }), true)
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
      notice(t('recoveryAvailable', { name: recovery.name }), false, {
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
    const routed = startupRoute
    if (navigationVersion === navigationAtStart)
      activate(tabs.has(routed) || routed === 'home' ? routed : session.active, false)
    if (recovered) notice(t('restored', { n: recovered }))
  } catch (error) {
    notice(t('restoreTabsFailed', { error: messageForError(error) }), true)
  } finally {
    restoreFinished = true
    scheduleSession()
  }
}

registerServiceWorker(
  (apply) =>
    notice(t('updateReady'), false, {
      label: t('reload'),
      run: () => {
        if (confirmReload()) void prepareReload().then(apply)
      },
    }),
  (error) =>
    notice(error === undefined ? t('offlineCacheFull') : t('offlineCacheFailed', { error }), true),
)
startIdlePrefetch()
void initialize()
