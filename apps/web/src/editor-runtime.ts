// SPDX-License-Identifier: Apache-2.0
import '@gladoffice/platform/trusted-types-default'
// next, before any request: the page's connect-src (architecture.md, Connections narrowed at startup)
import './connect-meta'
// next, before any editor module: zod must not probe for code from strings when an editor defines its schemas
import '@gladoffice/platform/zod-jitless'
import { focusStatusBar, isRegionKey, leaveStatusBar } from '@gladoffice/ui/region-keys'
import { letterKey } from '@gladoffice/ui/letter-key'
import {
  isBrowserLimit,
  platform,
  setDialogHost,
  type EditorContext,
  type EditorHandle,
  type EditorKind,
  type LibraryApply,
} from '@gladoffice/platform'
import { messageForError } from './file-kind'
import { shouldDeferBackgroundCapture } from './capture-state'
import { captureEditor, createCaptureKeeper } from './capture-editor'
import { focusClickedEditable } from './editable-focus'
import { installFocusGuard } from './focus-guard'
import { isLang, type Lang } from '@gladoffice/i18n'
import {
  captureFailure,
  newerField,
  setAiAvailable,
  setAiDirect,
  setTheme,
  type EditorToShell,
  type ShellToEditor,
} from './protocol'
import { applyDocumentLanguage } from './language'
import { createAgentHostClient } from './agent-host-client'
import { createAgentWriterClient } from './agent-writer-client'
import { createEditorAgentEndpoint } from './agent-endpoint'
import { createEditorFileBridge } from './editor-file-bridge'
import { designService, stylePickerService } from './style-service'
import { isStaleChunkError, watchFailedChunks } from './stale-build'
import { setAiMakes } from '@gladoffice/platform/ai-makes'
import { createFront } from '@gladoffice/platform/front'
import { isProtectedPackage } from '@gladoffice/platform/protected-package'
import {
  errorDetails,
  isInputError,
  lastUncaughtError,
  loadReportPage,
  openErrorReport,
  setEditorErrorHandler,
  setReportFileNames,
  watchUncaughtErrors,
  type ErrorReport,
} from '@gladoffice/platform/error-report'
import type { FontEmbedState } from '@gladoffice/platform/font-embed'
import { prepareLibraryStep, runLibraryStep } from '@gladoffice/platform/library-insert'
import { version } from './brand'
import type {} from '@gladoffice/ui/file-menu-host'
import type { DesignService } from '@gladoffice/artboard/style-service'
import type { StylePickerService } from '@gladoffice/artboard/style-picker'
import './ai-gate.css'
import './editor-fonts.css'
import '@gladoffice/ui/reduced-motion.css'

const focusGuard = installFocusGuard(window)
// middle, Ctrl and ⌘ clicks on links inside the editor follow the shell's setting; the rule
// loads after the first paint, so it is in no first open (config/shared-helpers.ts, middleClick)
setTimeout(() => void import('./middle-click').then((module) => module.followMiddleClicks()), 0)
// the libraries' search in any language for this frame's agents too (libraries.md, 9; the
// same chunk): the lexicon itself loads on the first search
setTimeout(() => void import('./library-search').then((module) => module.provideLibrarySearch()), 0)
// a bug report's text, from the same chunk: its click must open the issue page at once
setTimeout(() => void loadReportPage(), 0)
// File › New lists Ctrl+N only where the page receives it (docs/spec/shell.md)
globalThis.gladofficeFileMenu = { app: !!platform.app, fromTemplate: false, openWith: [] }
// uncaught errors in this frame show nothing; the next report names the last one
watchUncaughtErrors(window)

interface EditorModule {
  mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle>
}
// Each renderer has its own browser global types and is typechecked by its app.
// This typed boundary avoids merging the iframe editors' Window namespaces in shell tsc.
// Vite expands these explicit globs into independent dynamic imports.
const entries = import.meta.glob<EditorModule>([
  '../../docs/src/web/index.ts',
  '../../sheets/src/web/index.ts',
  '../../pdf/src/web/index.ts',
  './artboard-island.ts',
])
interface ProtectedModule {
  mountProtected(
    container: HTMLElement,
    context: EditorContext,
    mountEditor: EditorModule['mountEditor'],
    asDocument: (bytes: Uint8Array) => Promise<Uint8Array>,
  ): Promise<EditorHandle>
}
/** the password prompt around Sheets and Slides (docs/spec/docs-encrypted-files.md) */
const protectedFile = import.meta.glob<ProtectedModule>('../../docs/src/web/protected-file.ts')[
  '../../docs/src/web/protected-file.ts'
]!
const sources: Partial<Record<EditorKind, string>> = {
  docs: '../../docs/src/web/index.ts',
  sheets: '../../sheets/src/web/index.ts',
  // Slides is the artboard editor on a deck (docs/spec/editors.md)
  slides: './artboard-island.ts',
  pdf: '../../pdf/src/web/index.ts',
  design: './artboard-island.ts',
}
const loaders = Object.fromEntries(
  Object.entries(sources).map(([kind, source]) => [
    kind,
    async (): Promise<EditorModule> => {
      const load = entries[source]
      if (!load) throw new Error(`The ${kind} editor is missing from this build.`)
      return load()
    },
  ]),
) as Record<EditorKind, () => Promise<EditorModule>>

let handle: EditorHandle | undefined
let files: ReturnType<typeof createEditorFileBridge> | undefined
let port: MessagePort | undefined
let disposed = false
const captures = createCaptureKeeper()
/** the shell asked for the focus before the editor was mounted (see 'focus') */
let focusAsked = false
let disposedHandle: EditorHandle | undefined
function disposeHandle(): void {
  files?.dispose()
  if (!handle || handle === disposedHandle) return
  disposedHandle = handle
  handle.dispose()
}
let captureDeferred = false
const activePointers = new Set<number>()
const resumeCapture = () => {
  if (captureDeferred) {
    captureDeferred = false
    send({ type: 'capture-ready' })
  }
}
window.addEventListener(
  'pointerdown',
  (event) => {
    if (event.isTrusted) activePointers.add(event.pointerId)
    focusClickedEditable(event)
  },
  { capture: true },
)
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
  window.addEventListener(
    name,
    (event) => {
      activePointers.delete(event.pointerId)
      if (!activePointers.size) setTimeout(resumeCapture, 0)
    },
    { capture: true },
  )
window.addEventListener('focusout', () => setTimeout(resumeCapture, 0), { capture: true })
window.addEventListener('blur', () => {
  activePointers.clear()
  setTimeout(resumeCapture, 0)
})
window.addEventListener('gladoffice-edit-finished', () => setTimeout(resumeCapture, 0))
/** The bridge's client names from the shell: short strings, at most a few. */
function outsideNames(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .filter((name): name is string => typeof name === 'string' && name.length <= 64)
        .slice(0, 8)
    : []
}
function send(message: EditorToShell): void {
  const pdf = message.type === 'new-document' && message.kind === 'pdf' && message.file
  port?.postMessage(message, pdf ? [pdf.bytes.buffer as ArrayBuffer] : [])
}
// linked tabs (docs/spec/shell.md, Linked tabs): loaded when the editor first opens one
let links: Promise<ReturnType<typeof import('./linked-bridge').createLinkBridge>> | undefined
const linkBridge = () =>
  (links ??= import('./linked-bridge').then(({ createLinkBridge }) =>
    createLinkBridge({ send, undo: () => handle?.undo?.() }),
  ))

// Hidden from the first paint; the shell reports whether a provider is set up.
setAiAvailable(false)

// Only the owning frame may establish the dedicated channel. Subsequent payloads
// never use global message events, preventing documents from spoofing tab actions.
window.addEventListener('message', async (event: MessageEvent<ShellToEditor>) => {
  if (event.origin !== location.origin || event.source !== window.parent || port) return
  const message = event.data
  if (message?.type !== 'initialize' || !Object.hasOwn(loaders, message.kind) || !event.ports[0])
    return
  const sessionId = message.agentSessionId
  if (typeof sessionId !== 'string' || !sessionId.length || sessionId.length > 256) return
  port = event.ports[0]
  files = createEditorFileBridge({ kind: message.kind, send })
  const asks = files
  setDialogHost({
    confirm: (text, labels) => asks.ask(text, false, labels?.title, labels?.confirm, labels?.fonts),
    alert: async (text, title) => void (await asks.ask(text, true, title)),
  })
  let currentTheme = message.theme
  let currentLang: Lang = isLang(message.lang) ? message.lang : 'en'
  /** the shell said the file is edited in another window: library items are refused */
  let readOnly = false
  /** library items prepared and waiting for the shell's `library-commit`, by id */
  const prepared = new Map<string, LibraryApply>()
  // whether the tab is in front (docs/spec/shell.md, Background tabs rest)
  const front = createFront(message.front !== false)
  applyDocumentLanguage(currentLang)
  setTheme(currentTheme)
  const agentEndpoint = createEditorAgentEndpoint({
    sessionId,
    handle: () => handle,
    root: () => document,
    send,
    setAvailability: setAiAvailable,
  })
  const agentHost = createAgentHostClient({ sessionId, send })
  const agentWriter = createAgentWriterClient({ sessionId, send })
  agentEndpoint.setAi(message.ai, message.aiPictures)
  setAiDirect(message.aiDirect !== false, message.aiPrompt === true)
  setAiMakes(message.aiMakes ?? 'none')
  // the editor's Report on GitHub (docs/spec/quality.md, Bug reports): the click is in
  // this frame, so the issue page opens here, before anything awaits, and the copy runs
  // here too; the shell says where else to send it. The frame's own file names stay out.
  const fileNames = [message.file?.name, ...(message.sources ?? []).map((file) => file.name)]
  setReportFileNames(() => fileNames.filter((name): name is string => !!name))
  setEditorErrorHandler(async (error) => {
    const report: ErrorReport = {
      version,
      userAgent: navigator.userAgent,
      language: currentLang,
      editor: error.editor ?? message.kind,
      message: error.message,
      ...(error.stack ? { stack: error.stack } : {}),
      lastUncaught: lastUncaughtError(),
    }
    send({ type: 'error-details-copied', ...(await openErrorReport(report)) })
  })
  let outsideAi = outsideNames(message.outsideAi)
  port.onmessage = async ({ data }: MessageEvent<ShellToEditor>) => {
    if (data.type === 'linked-save' || data.type === 'linked-undo') {
      void linkBridge().then((bridge) => bridge.receive(data))
      return
    }
    if (data.type === 'detached') return handle?.detached?.()
    if (
      files?.receive(data) ||
      agentHost?.receive(data) ||
      agentWriter?.receive(data) ||
      agentEndpoint.receive(data)
    )
      return
    if (data.type === 'capture-dropped') captures.drop(data.requestId)
    else if (data.type === 'stop-recovery-copy') handle?.stopRecoveryCopy?.()
    else if (data.type === 'serialize') {
      captures.ask(data.requestId, data.background)
      if (data.background) {
        const active = document.activeElement
        let editing: boolean | undefined
        try {
          editing = (
            window as Window & { gladofficeWeb?: { isEditing?: () => boolean } }
          ).gladofficeWeb?.isEditing?.()
        } catch {
          /* Fall back to the visible edit widget. */
        }
        if (
          shouldDeferBackgroundCapture(message.kind, {
            pointerActive: activePointers.size > 0,
            focused: document.hasFocus(),
            editableActive:
              active instanceof HTMLElement &&
              (active.isContentEditable || active.matches('input, textarea')),
            editing,
          })
        ) {
          captureDeferred = true
          send({ type: 'capture-deferred', requestId: data.requestId })
          return
        }
      }
      // the shell words it in the user's language
      if (!handle) {
        send({ type: 'failed', requestId: data.requestId, message: '', notReady: true })
        return
      }
      try {
        const file = await captureEditor(handle, data, () =>
          send({ type: 'capture-progress', requestId: data.requestId }),
        )
        captures.keep(data.requestId, data.background, file)
        send({ type: 'serialized', requestId: data.requestId, file })
      } catch (error) {
        send(captureFailure(error, data.requestId, messageForError(error)))
      }
    } else if (data.type === 'font-embedding') {
      // Save As's Embed fonts row (docs/spec/font-embedding.md, 2)
      let state: FontEmbedState | undefined
      try {
        state = await handle?.fontEmbedding?.()
      } catch {
        // no list: the shell hides the row and the stored setting holds
      }
      send({ type: 'font-embedding', requestId: data.requestId, ...(state ? { state } : {}) })
    } else if (data.type === 'saved') {
      const file = captures.savedFile(data)
      if (!file) return
      // The event first: Docs listens for it with `clean`, and its handle call that
      // follows finds the save already adopted.
      window.dispatchEvent(
        new CustomEvent('gladoffice-save-complete', { detail: { file, clean: data.clean } }),
      )
      handle?.saved?.(file, data.rev)
    } else if (data.type === 'saving') {
      // a long save: editors with a status line show it (docs/spec/shell.md, Saving shows
      // on the tab)
      window.dispatchEvent(
        new CustomEvent('gladoffice-saving', {
          detail: data.status ? { status: data.status } : {},
        }),
      )
    } else if (data.type === 'rename') {
      fileNames.push(data.name)
      handle?.rename?.(data.name)
    } else if (data.type === 'compare') {
      // Version history's Compare with current (docs/spec/version-history.md)
      handle?.compareWith?.(data.file)
    } else if (data.type === 'library-insert') {
      // an item an insert-mode library chose for this tab (libraries.md, 3 and 5): prepared
      // here, then the shell decides on its own file lock (`library-commit`); an item the
      // editor cannot take is refused and the shell opens it as a new file
      const { item, id } = data
      const editor = handle
      const refuse = () => send({ type: 'library-refused', id })
      if (!editor || readOnly) refuse()
      else
        void prepareLibraryStep(editor, item).then((step) => {
          if (!step || handle !== editor) {
            step?.cancel?.()
            return refuse()
          }
          prepared.set(id, step)
          send({ type: 'library-ready', id })
        })
    } else if (data.type === 'library-commit') {
      // the shell's lock, as it stood when it answered: its port delivers this before any
      // later read-only message, so the step runs before the tab can become read-only here
      const step = prepared.get(data.id)
      prepared.delete(data.id)
      if (step)
        send({
          type: runLibraryStep(step, data.run && handle !== undefined)
            ? 'library-taken'
            : 'library-refused',
          id: data.id,
        })
    } else if (data.type === 'theme') {
      currentTheme = data.theme
      setTheme(currentTheme)
      handle?.setTheme?.(currentTheme)
      window.dispatchEvent(
        new CustomEvent('gladoffice-theme-changed', { detail: { theme: data.theme } }),
      )
    } else if (data.type === 'front') {
      front.set(data.front)
    } else if (data.type === 'read-only') {
      readOnly = data.readOnly
      // an editor with no read-only state of its own takes no input at all (shell.md)
      if (handle?.setReadOnly) handle.setReadOnly(data.readOnly)
      else document.body.inert = data.readOnly
    } else if (data.type === 'lang') {
      currentLang = data.lang
      applyDocumentLanguage(data.lang)
      handle?.setLang?.(data.lang)
      // GenOffice renderers listen through their desktop-API language hooks.
      window.dispatchEvent(
        new CustomEvent('gladoffice-lang-changed', { detail: { lang: data.lang } }),
      )
    } else if (data.type === 'ai') {
      agentEndpoint.setAi(data.available, data.pictures)
      setAiDirect(data.direct !== false, data.prompt === true)
      setAiMakes(data.makes ?? 'none')
    } else if (data.type === 'outside-ai') {
      outsideAi = outsideNames(data.names)
      handle?.setOutsideAi?.(outsideAi)
    } else if (data.type === 'file-menu') {
      globalThis.gladofficeFileMenu = {
        app: !!platform.app,
        fromTemplate: data.fromTemplate,
        ...(data.newFrom ? { newFrom: data.newFrom } : {}),
        openWith: data.openWith,
        ...(data.versionHistory ? { versionHistory: data.versionHistory } : {}),
        ...(data.saveWithNote ? { saveWithNote: data.saveWithNote } : {}),
        ...(data.openFolder ? { openFolder: data.openFolder } : {}),
        ...(data.cloud ? { cloud: data.cloud } : {}),
        ...(data.saveTypes ? { saveTypes: data.saveTypes } : {}),
        ...(data.inspectDocument ? { inspectDocument: data.inspectDocument } : {}),
        ...(data.publishArticle ? { publishArticle: data.publishArticle } : {}),
      }
    } else if (data.type === 'print') requestPrint()
    else if (data.type === 'document-properties') handle?.documentProperties?.()
    // the tab's playback control (docs/spec/shell.md, Playback control on the tab)
    else if (data.type === 'playback') handle?.playback?.(data.command)
    else if (data.type === 'annotate') handle?.annotate?.()
    else if (data.type === 'focus') {
      // asked while the editor loads, it takes the focus as it mounts: a hand-over after
      // 'mounted' would come a round trip and the editor's first tasks late, and the first
      // key pressed on the shown editor would go to the shell
      if (handle) focusGuard.handOver(() => handle?.focus?.())
      else focusAsked = true
    } else if (data.type === 'dispose') {
      disposed = true
      agentWriter?.dispose()
      agentHost?.dispose()
      agentEndpoint.dispose()
      disposeHandle()
      port?.close()
    }
  }
  try {
    const slides = message.kind === 'slides'
    const root = document.querySelector<HTMLElement>('#editor-root')!
    const blank = message.blank
    // the Design and Slides editors' design items, loaded on the first change
    const design = slides || message.kind === 'design' ? designService() : undefined
    // the Design panel's picker data (docs/spec/editors.md, Design panel)
    const stylePicker = design ? await stylePickerService() : undefined
    const context: EditorContext & {
      design?: DesignService
      stylePicker?: StylePickerService
    } = {
      agentSessionId: sessionId,
      agentHost: agentHost.host,
      agentWriter: agentWriter.port,
      file: message.file,
      unsaved: message.unsaved,
      conversion: message.conversion,
      platform,
      lang: currentLang,
      front: front.signal,
      ...(message.template ? { template: message.template } : {}),
      ...(message.template && message.templateLang ? { templateLang: message.templateLang } : {}),
      ...(blank ? { blank } : {}),
      ...(message.sources?.length ? { sources: message.sources } : {}),
      ...(design ? { design } : {}),
      ...(stylePicker ? { stylePicker } : {}),
      // a Visio or Publisher file opens as a design with the same report (viewers.md)
      ...(design ? { onImportReport: (summary) => send({ type: 'import-report', summary }) } : {}),
      onFontReport: (fonts) => send({ type: 'font-report', fonts }),
      onSaveAsFirst: () => send({ type: 'save-as-first' }),
      onSigned: () => send({ type: 'signed' }),
      onOpenedAsCopy: () => send({ type: 'opened-as-copy' }),
      onSaveFormats: (formats) => send({ type: 'save-formats', formats }),
      onNewerFormat: (newer) => send({ type: 'newer-format', newer }),
      ...(design
        ? { onCompositionNotes: (notes) => send({ type: 'composition-notes', notes }) }
        : {}),
      onDirty: (dirty: boolean) => send({ type: 'dirty', dirty }),
      onEdit: (rev: number) => send({ type: 'edit', rev }),
      onReverted: () => send({ type: 'reverted' }),
      onTitle: (title: string, named?: boolean) =>
        send({ type: 'title', title, ...(named ? { named: true as const } : {}) }),
      onDocKind: (kind) => send({ type: 'doc-kind', kind }),
      onPlaying: (playing, detail) =>
        send({ type: 'playing', playing, ...(detail ? { detail } : {}) }),
      onAnnotate: (state) => send({ type: 'annotate', ...state }),
      onBusy: (message: string | null) => send({ type: 'busy', message }),
      onOpeningProgress: (shown: boolean) => send({ type: 'opening-progress', shown }),
      onOpenFailed: (message: string, limit?: boolean) =>
        send({ type: 'failed', message, ...(limit ? { limit } : {}) }),
      request: (command) => send({ type: 'command', command }),
      openLibrary: (library, options) =>
        send({
          type: 'open-library',
          library,
          ...(options?.insert ? { insert: true } : {}),
          ...(options?.into ? { into: options.into } : {}),
        }),
      openNew: files.openNew,
      openLinked: (file, link) => void linkBridge().then((bridge) => bridge.open(file, link)),
      exportFile: files.exportFile,
      // Word, Excel or PowerPoint to PDF in a nested editor; its code loads on first use
      convertToPdf: (file, options) =>
        import('./office-pdf').then(({ convertOfficeToPdf }) =>
          convertOfficeToPdf(file, options, { lang: currentLang }),
        ),
      chartFilm: (...film) => import('./chart-film').then(({ chartFilm }) => chartFilm(...film)),
      readChartFilm: (file) =>
        import('./chart-film').then(({ readChartFilm }) => readChartFilm(file)),
    }
    const { mountEditor } = await loaders[message.kind]()
    if (disposed) return
    // a switch while the editor's code was loading
    context.lang = currentLang
    // Docs asks for the password of its own files
    handle =
      message.kind !== 'docs' && context.file && isProtectedPackage(context.file)
        ? await (
            await protectedFile()
          ).mountProtected(root, context, mountEditor, async (bytes) =>
            (await import('./templates')).asDocument(bytes),
          )
        : await mountEditor(root, context)
    if (disposed) {
      disposeHandle()
      return
    }
    setTheme(currentTheme)
    agentEndpoint.ready()
    if (outsideAi.length) handle?.setOutsideAi?.(outsideAi)
    handle?.setTheme?.(currentTheme)
    window.dispatchEvent(
      new CustomEvent('gladoffice-theme-changed', { detail: { theme: currentTheme } }),
    )
    // A switch during mounting found no handle, and Docs and Sheets start listening
    // partway through; the editor may also have set the page language from its context.
    if (currentLang !== context.lang) {
      applyDocumentLanguage(currentLang)
      handle?.setLang?.(currentLang)
      window.dispatchEvent(
        new CustomEvent('gladoffice-lang-changed', { detail: { lang: currentLang } }),
      )
    }
    // Save As › Save as type (docs/spec/shell.md)
    const formats = handle?.saveFormats?.()
    if (formats) send({ type: 'save-formats', formats })
    const compare = handle?.compareExtensions?.()
    if (compare) send({ type: 'compare-formats', extensions: compare })
    if (focusAsked) focusGuard.handOver(() => handle?.focus?.())
    // from here on a part that does not arrive can be asked for again (config/whole-imports.ts)
    Object.assign(globalThis, { gladofficeArrived: new Set<string>() })
    send({ type: 'mounted' })
  } catch (error) {
    files?.dispose()
    if (isStaleChunkError(error)) send({ type: 'stale-build' })
    const { stack } = errorDetails(error)
    send({
      type: 'failed',
      message: messageForError(error),
      ...(stack ? { stack } : {}),
      ...(isBrowserLimit(error) ? { limit: true } : {}),
      ...(isInputError(error) ? { input: true } : {}),
      ...(await newerField(error)),
    })
  }
})

// A lazy chunk of this frame failed to load (Present, an export): the shell decides
// whether to reload for a new release; a lazy module that threw is not one, nor a decorative
// part's failed load (the AI mark). The editor still handles its own failure.
watchFailedChunks(window, () => send({ type: 'stale-build' }))

// Capture before the upstream renderer shortcuts so a browser save always uses
// the shell's file handle, and never a legacy desktop IPC action.
window.addEventListener(
  'keydown',
  (event) => {
    // F6 leaves the editor for the top bar (docs/spec/accessibility.md, No trap): at once, as
    // no editor takes F6 and a surface that keeps its keys (a sheet's cell editor) may stop
    // the event before it bubbles. An open modal dialog keeps it: the shell behind is dimmed
    // and must not take the keys (shell.md, Editor dialogs over the whole window)
    if (isRegionKey(event)) {
      event.preventDefault()
      // Sheets takes Shift+F6 in its grid for the sheet tabs
      const back = new Event('gladoffice-previous-region', { cancelable: true })
      if (event.shiftKey && !window.dispatchEvent(back)) return
      if (document.querySelector('dialog[aria-modal="true"][open]')) return
      if (!(event.shiftKey ? focusStatusBar : leaveStatusBar)(document))
        send({ type: 'command', command: 'leave-editor' })
      return
    }
    // the shell's open popover closes too (shell.md, Playback control on the tab)
    if (event.key === 'Escape') send({ type: 'escape' })
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return
    const key = letterKey(event)
    const command =
      key === 's' ? (event.shiftKey ? 'save-as' : 'save') : key === 'o' ? 'open' : undefined
    if (key === 'k' && !event.shiftKey) {
      // An editor's own Ctrl/⌘K (Docs and Sheets insert a link, Design opens its
      // commands) wins. Added now, this listener runs after every other one on
      // the way back up, and opens the shell palette only if nobody took the key.
      window.addEventListener(
        'keydown',
        (late) => {
          if (late !== event || event.defaultPrevented) return
          event.preventDefault()
          send({ type: 'command', command: 'palette' })
        },
        { once: true },
      )
      return
    }
    if (key === 'n' && !event.shiftKey && platform.app) {
      // File › New in the app; an editor's own New (PDF's) wins (docs/spec/shell.md)
      window.addEventListener(
        'keydown',
        (late) => {
          if (late !== event || event.defaultPrevented) return
          event.preventDefault()
          send({ type: 'command', command: 'new' })
        },
        { once: true },
      )
      return
    }
    if (key === 'p' && !event.shiftKey) {
      // An editor's own print wins; otherwise this frame prints, never the shell.
      window.addEventListener(
        'keydown',
        (late) => {
          if (late !== event || event.defaultPrevented) return
          event.preventDefault()
          requestPrint()
        },
        { once: true },
      )
      return
    }
    if (!command) return
    event.preventDefault()
    event.stopImmediatePropagation()
    send({ type: 'command', command })
  },
  { capture: true },
)

/** Ask the editor to print (its own dialog, when it listens); else print this frame. */
function requestPrint(): void {
  const request = new CustomEvent('gladoffice-print-request', { cancelable: true })
  if (window.dispatchEvent(request)) window.print()
}

window.parent.postMessage({ type: 'ready' } satisfies EditorToShell, location.origin)

window.addEventListener('gladoffice-save-request', (event) => {
  send({
    type: 'command',
    command: (event as CustomEvent<{ saveAs?: boolean }>).detail?.saveAs ? 'save-as' : 'save',
  })
})
window.addEventListener('gladoffice-open-request', () => send({ type: 'command', command: 'open' }))
// A command search entry "Save as <type>": Save As, its type list starting on that type
window.addEventListener('gladoffice-save-as-request', (event) => {
  const format = (event as CustomEvent<{ format?: string } | null>).detail?.format
  send({ type: 'command', command: 'save-as', ...(format ? { format } : {}) })
})
// File › Rename… of the shared File menu: the shell renames the tab (shell.md, Tabs › Names)
window.addEventListener('gladoffice-rename-request', () =>
  send({ type: 'command', command: 'rename' }),
)
// File › Version history…: the shell's dialog (docs/spec/version-history.md)
window.addEventListener('gladoffice-version-history-request', () =>
  send({ type: 'command', command: 'version-history' }),
)
// File › Save with note…, in a git folder: the shell saves and asks (git-folder.md)
window.addEventListener('gladoffice-save-with-note-request', () =>
  send({ type: 'command', command: 'save-with-note' }),
)
// File › Open folder…, in the desktop app: the shell picks and opens it (shell.md)
window.addEventListener('gladoffice-open-folder-request', () =>
  send({ type: 'command', command: 'open-folder' }),
)
// File › Open from and Save to Google Drive: the shell's (docs/spec/cloud-storage.md)
for (const command of ['open-from-cloud', 'save-to-cloud'] as const)
  window.addEventListener(`gladoffice-${command}-request`, () => send({ type: 'command', command }))
// File › Inspect document…: the shell's dialog (docs/spec/office-hidden-data.md, Editors)
window.addEventListener('gladoffice-inspect-document-request', () =>
  send({ type: 'command', command: 'inspect-document' }),
)
// File › Publish as article…: the content manager's (docs/spec/site-content.md, 12)
window.addEventListener('gladoffice-publish-article-request', () =>
  send({ type: 'command', command: 'publish-article' }),
)
// File › New without a kind: a new document like this one (docs/spec/shell.md)
window.addEventListener('gladoffice-new-request', (event) => {
  const kind = (event as CustomEvent<{ kind?: EditorKind } | null>).detail?.kind
  if (!kind) send({ type: 'command', command: 'new' })
  else if (Object.hasOwn(loaders, kind)) send({ type: 'new-document', kind })
})
window.addEventListener('gladoffice-new-template-request', () =>
  send({ type: 'command', command: 'new-from-template' }),
)
// File › Open with: only an editor the shell offered for this document
window.addEventListener('gladoffice-open-with-request', (event) => {
  const kind = (event as CustomEvent<{ kind?: string } | null>).detail?.kind
  const choice = globalThis.gladofficeFileMenu?.openWith.find((offered) => offered.kind === kind)
  if (choice && !choice.current) send({ type: 'open-with', kind: choice.kind as EditorKind })
})
/** A zone takes every drop, or with types named (`data-file-drop="image/png …"`) only those. */
function zoneTakes(zone: Element, files: { type: string }[]): boolean {
  const types = (zone.getAttribute('data-file-drop') ?? '').split(/\s+/).filter(Boolean)
  return !types.length || (files.length > 0 && files.every((file) => types.includes(file.type)))
}
window.addEventListener(
  'dragover',
  (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
  },
  { capture: true },
)
window.addEventListener(
  'drop',
  (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return
    // an element marked as a file drop zone takes the files itself (docs/spec/shell.md)
    const target = event.target instanceof Node ? event.target : null
    const element = target instanceof Element ? target : target?.parentElement
    const zone = element?.closest('[data-file-drop]')
    if (zone && zoneTakes(zone, [...event.dataTransfer.files])) return
    event.preventDefault()
    event.stopImmediatePropagation()
    send({ type: 'dropped-files', files: [...event.dataTransfer.files] })
  },
  { capture: true },
)
