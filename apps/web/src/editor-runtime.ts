// SPDX-License-Identifier: Apache-2.0
import {
  platform,
  type DesignBlank,
  type EditorContext,
  type EditorHandle,
  type EditorKind,
  type ImportSummary,
} from '@gladoffice/platform'
import { messageForError } from './file-kind'
import { shouldDeferBackgroundCapture } from './capture-state'
import { captureEditor } from './capture-editor'
import { focusClickedEditable } from './editable-focus'
import { installFocusGuard } from './focus-guard'
import { isLang } from '@gladoffice/i18n'
import {
  captureFailure,
  setAiAvailable,
  setTheme,
  type EditorToShell,
  type ShellToEditor,
} from './protocol'
import { applyDocumentLanguage } from './language'
import { createAgentOutputReservation } from './agent-output-reservation'
import { createAgentOutputDiscard } from './agent-output-discard'
import { createAgentHostClient } from './agent-host-rpc'
import { createAgentWriterClient } from './agent-writer-rpc'
import { createEditorAgentEndpoint } from './agent-endpoint'
import { createEditorFileBridge } from './editor-file-bridge'
import './ai-gate.css'

const focusGuard = installFocusGuard(window)
/** a new Slides deck: 16:9 at the PowerPoint scale (docs/spec/pptx-mapping.md) */
const NEW_DECK: DesignBlank = { width: 1920, height: 1080, kind: 'deck' }

interface EditorModule {
  mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle>
}
// Each renderer has its own browser global types and is typechecked by its app.
// This typed boundary avoids merging six iframe Window namespaces in shell tsc.
// Vite expands these explicit globs into six independent dynamic imports.
const entries = import.meta.glob<EditorModule>([
  '../../docs/src/web/index.ts',
  '../../sheets/src/web/index.ts',
  '../../slides/src/web/index.ts',
  '../../pdf/src/web/index.ts',
  '../../../packages/artboard/src/island.ts',
])
const sources: Partial<Record<EditorKind, string>> = {
  docs: '../../docs/src/web/index.ts',
  sheets: '../../sheets/src/web/index.ts',
  slides: '../../slides/src/web/index.ts',
  pdf: '../../pdf/src/web/index.ts',
  design: '../../../packages/artboard/src/island.ts',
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
function send(message: EditorToShell): void {
  port?.postMessage(message)
}

/** Editors with their own theme switch take light or dark; 'system' follows this frame's OS setting. */
const darkScheme = window.matchMedia('(prefers-color-scheme: dark)')
const effectiveTheme = (theme: string): 'light' | 'dark' =>
  theme === 'dark' || (theme !== 'light' && darkScheme.matches) ? 'dark' : 'light'

// Hidden from the first paint; the shell reports whether a provider is set up.
setAiAvailable(false)

// Only the owning frame may establish the dedicated channel. Subsequent payloads
// never use global message events, preventing documents from spoofing tab actions.
window.addEventListener('message', async (event: MessageEvent<ShellToEditor>) => {
  if (event.origin !== location.origin || event.source !== window.parent || port) return
  const message = event.data
  if (message?.type !== 'initialize' || !Object.hasOwn(loaders, message.kind) || !event.ports[0])
    return
  if (
    message.agentSessionId !== undefined &&
    (typeof message.agentSessionId !== 'string' ||
      !message.agentSessionId.length ||
      message.agentSessionId.length > 256)
  )
    return
  port = event.ports[0]
  files = createEditorFileBridge({ kind: message.kind, send })
  let currentTheme = message.theme
  const lang = isLang(message.lang) ? message.lang : 'en'
  applyDocumentLanguage(lang)
  setTheme(currentTheme)
  const agentEndpoint = createEditorAgentEndpoint({
    ...(message.agentSessionId ? { sessionId: message.agentSessionId } : {}),
    handle: () => handle,
    send,
    setAvailability: setAiAvailable,
  })
  const agentHost = message.agentSessionId
    ? createAgentHostClient({ sessionId: message.agentSessionId, send })
    : undefined
  const agentWriter = message.agentSessionId
    ? createAgentWriterClient({ sessionId: message.agentSessionId, send })
    : undefined
  const outputReservation = createAgentOutputReservation({
    ...(message.agentSessionId ? { sessionId: message.agentSessionId } : {}),
    reserve: () => handle?.reserveAgentOutput?.(),
    send,
  })
  const outputDiscard = createAgentOutputDiscard({
    ...(message.agentSessionId ? { sessionId: message.agentSessionId } : {}),
    send,
    dispose() {
      disposed = true
      outputReservation.dispose()
      agentWriter?.dispose()
      agentHost?.dispose()
      agentEndpoint.dispose()
      disposeHandle()
      // Keep the owned port alive so a lost discard acknowledgement can replay.
    },
  })
  agentEndpoint.setAi(message.ai)
  port.onmessage = async ({ data }: MessageEvent<ShellToEditor>) => {
    if (outputReservation.receive(data) || outputDiscard.receive(data)) return
    if (
      files?.receive(data) ||
      agentHost?.receive(data) ||
      agentWriter?.receive(data) ||
      agentEndpoint.receive(data)
    )
      return
    if (data.type === 'serialize') {
      if (!data.background) {
        outputDiscard.changed()
        outputReservation.changed()
      }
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
      try {
        if (!handle) throw new Error('The editor is still loading. Please try again in a moment.')
        send({
          type: 'serialized',
          requestId: data.requestId,
          file: await captureEditor(handle, data, () =>
            send({ type: 'capture-progress', requestId: data.requestId }),
          ),
        })
      } catch (error) {
        send(captureFailure(error, data.requestId, messageForError(error)))
      }
    } else if (data.type === 'saved')
      window.dispatchEvent(
        new CustomEvent('gladoffice-save-complete', {
          detail: { file: data.file, result: data.result, clean: data.clean },
        }),
      )
    else if (data.type === 'theme') {
      currentTheme = data.theme
      setTheme(currentTheme)
      handle?.setTheme?.(effectiveTheme(currentTheme))
      window.dispatchEvent(
        new CustomEvent('gladoffice-theme-changed', { detail: { theme: data.theme } }),
      )
    } else if (data.type === 'lang') {
      applyDocumentLanguage(data.lang)
      handle?.setLang?.(data.lang)
      // GenOffice renderers listen through their desktop-API language hooks.
      window.dispatchEvent(new CustomEvent('gladoffice-lang-changed', { detail: { lang: data.lang } }))
    } else if (data.type === 'ai') agentEndpoint.setAi(data.available)
    else if (data.type === 'print') requestPrint()
    else if (data.type === 'focus') {
      focusGuard.handOver(() => handle?.focus?.())
    } else if (data.type === 'dispose') {
      disposed = true
      outputDiscard.dispose()
      outputReservation.dispose()
      agentWriter?.dispose()
      agentHost?.dispose()
      agentEndpoint.dispose()
      disposeHandle()
      port?.close()
    }
  }
  try {
    // Slides is the new Slides (the artboard editor on a deck) unless a .pptx needs
    // compatibility mode, which is GenOffice Slides (docs/spec/editors.md).
    const slides = message.kind === 'slides'
    const slidesMode = message.slidesMode ?? 'auto'
    const newSlides = slides && slidesMode !== 'compat'
    const root = document.querySelector<HTMLElement>('#editor-root')!
    const blank =
      message.blank ?? (newSlides && !message.file && !message.template ? NEW_DECK : undefined)
    const makeContext = (bridge: ReturnType<typeof createEditorFileBridge>): EditorContext => ({
      ...(message.agentSessionId ? { agentSessionId: message.agentSessionId } : {}),
      ...(agentHost ? { agentHost: agentHost.host } : {}),
      ...(agentWriter ? { agentWriter: agentWriter.port } : {}),
      file: message.file,
      platform,
      lang,
      ...(message.template ? { template: message.template } : {}),
      ...(blank ? { blank } : {}),
      ...(slides
        ? {
            slidesMode,
            onImportReport: (summary) => send({ type: 'import-report', summary }),
          }
        : {}),
      onDirty: (dirty: boolean) => {
        if (dirty) {
          outputDiscard.changed()
          outputReservation.changed()
        }
        send({ type: 'dirty', dirty })
      },
      onTitle: (title: string) => send({ type: 'title', title }),
      onOpeningProgress: (shown: boolean) => send({ type: 'opening-progress', shown }),
      request: (command) => send({ type: 'command', command }),
      openNew: bridge.openNew,
      exportFile: bridge.exportFile,
    })
    let context = makeContext(files)

    try {
      const { mountEditor } = await loaders[newSlides ? 'design' : message.kind]()
      if (disposed) return
      handle = await mountEditor(root, context)
      if (slides && !newSlides && message.file)
        send({ type: 'import-report', summary: { mode: 'compat', compat: [], items: [] } })
    } catch (error) {
      if (!newSlides || (error as Error | undefined)?.name !== 'NeedsCompatibility') throw error
      files.dispose()
      if (disposed) return
      files = createEditorFileBridge({ kind: message.kind, send })
      context = makeContext(files)
      const compat = (error as Error & { compat: ImportSummary['compat'] }).compat
      send({ type: 'import-report', summary: { mode: 'compat', compat, items: [] } })
      root.replaceChildren()
      const { mountEditor } = await loaders.slides()
      if (disposed) return
      handle = await mountEditor(root, context)
    }
    if (disposed) {
      disposeHandle()
      return
    }
    setTheme(currentTheme)
    agentEndpoint.ready()
    handle?.setTheme?.(effectiveTheme(currentTheme))
    darkScheme.addEventListener('change', () => {
      if (currentTheme !== 'light' && currentTheme !== 'dark')
        handle?.setTheme?.(effectiveTheme(currentTheme))
    })
    window.dispatchEvent(
      new CustomEvent('gladoffice-theme-changed', { detail: { theme: currentTheme } }),
    )
    // Save As › Save as type (docs/spec/shell.md)
    const formats = handle?.saveFormats?.()
    if (formats) send({ type: 'save-formats', formats })
    send({ type: 'mounted' })
  } catch (error) {
    files?.dispose()
    send({ type: 'failed', message: messageForError(error) })
  }
})

// Capture before the upstream renderer shortcuts so a browser save always uses
// the shell's file handle, and never a legacy desktop IPC action.
window.addEventListener(
  'keydown',
  (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return
    const key = event.key.toLowerCase()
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
window.addEventListener('gladoffice-home-request', () => send({ type: 'command', command: 'home' }))
window.addEventListener('gladoffice-new-request', (event) => {
  const kind = (event as CustomEvent<{ kind?: EditorKind }>).detail?.kind
  if (kind && Object.hasOwn(loaders, kind)) send({ type: 'new-document', kind })
})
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
    event.preventDefault()
    event.stopImmediatePropagation()
    send({ type: 'dropped-files', files: [...event.dataTransfer.files] })
  },
  { capture: true },
)
