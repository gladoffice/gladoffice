// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import type { DesktopApi, OpenDocxResult } from '@gladoffice/docs-core/shared/ipc'
import { App } from '../renderer/App'
import { LocaleProvider, setModuleLang } from '../renderer/i18n/locale'
import { applyAiPanelPrefs, installScreenTips } from '@gladoffice/ui'
import {
  commonApi,
  createSession,
  applyBrowserPreferences,
  failure,
  noEvent,
  requestShellSave,
  signal,
  unsupported,
} from './shared'
import { setDocsWebHost, type DocsSerialization } from './host'
import '@gladoffice/ui/tokens.css'
import '@gladoffice/ui/screentip.css'
import '@gladoffice/ui/color-picker.css'
import '@gladoffice/ui/dropdown.css'
import '@gladoffice/ui/ribbon-collapse.css'
import '@gladoffice/ui/markdown.css'
import '@gladoffice/ui/ai-panel-prefs.css'
import '@gladoffice/ui/ai-scope-quote.css'
import '@gladoffice/ui/image-viewer.css'
import '../renderer/styles.css'
import '../renderer/fonts/fonts.css'
import './browser.css'

/** Mount the full upstream word processor inside the shell's isolated frame. */
export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  if (context.file && context.file.bytes[0] === 0xd0 && context.file.bytes[1] === 0xcf) {
    throw new Error(
      'Password-encrypted DOCX files must be decrypted in a desktop editor before opening in GladOffice.',
    )
  }
  const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  document.documentElement.dataset.gladofficeWeb = 'true'
  const session = createSession(context, 'docx', mime)
  const common = commonApi(context)
  let disposed = false
  let dirty = false
  // Opening replays the document through the editor, which reports itself
  // dirty while it settles, and the shell clears dirty state only on a save.
  // Forward a dirty state once the reader has actually interacted with this
  // document; `dirty` itself still tracks every report for byte-exact saves.
  let interacted = false
  const noteInteraction = (event: Event) => {
    if (event.isTrusted) interacted = true
  }
  const interactionEvents = ['keydown', 'beforeinput', 'pointerdown', 'paste', 'cut', 'drop']
  for (const type of interactionEvents)
    document.addEventListener(type, noteInteraction, { capture: true })
  const reportDirty = (value: boolean) => {
    dirty = value
    if (!value || interacted) context.onDirty(value)
  }
  let serializer: (() => Promise<DocsSerialization>) | undefined
  const ready = signal()
  const closeCheck = signal()
  const teardown = signal()
  const menu = signal<[string, string?]>()
  const dataUrl = context.file ? session.objectUrl(context.file.bytes) : undefined
  const open: OpenDocxResult = context.file
    ? { path: session.path, name: session.name, dataUrl: dataUrl!, hash: context.file.id }
    : null
  let pending = open
  const requestSave = async (_name?: unknown, _bytes?: unknown, auto?: unknown) => {
    if (auto !== true) requestShellSave(false)
    return { ok: false }
  }
  const requestSaveAs = async () => {
    requestShellSave(true)
    return { ok: false }
  }
  const requestOpen = async () => {
    window.dispatchEvent(new CustomEvent('gladoffice-open-request'))
    return null
  }
  const desktop = {
    ...common,
    getSystemLocale: async () => navigator.language,
    openDocx: requestOpen,
    openDocxPath: requestOpen,
    confirmDocumentReplace: async () =>
      context.platform.dialogs.confirm('Replace this document? Unsaved changes will be lost.'),
    openDocxDecrypt: async () => ({
      ok: false,
      reason: 'unsupported',
      error: 'Encrypted DOCX files must be decrypted before opening in the browser.',
    }),
    convertAltChunkHtml: async () => null,
    setDocPassword: async () => {
      await context.platform.dialogs.alert(
        'DOCX password encryption is unavailable in this browser edition.',
      )
      return { ok: false }
    },
    docPasswordIntentRevision: async () => 0,
    discardDocPasswordIntents: async () => ({ ok: true }),
    consumePendingOpenDocx: async () => {
      const result = pending
      pending = null
      return result
    },
    consumeNewBlankDoc: async () => !context.file,
    consumeAiDocContent: async () => null,
    onOpenDocx: noEvent,
    onRenamedDocx: noEvent,
    createDocument: async () => failure('Creating another document from the legacy AI tool'),
    saveDocx: requestSave,
    saveDocxAs: requestSaveAs,
    saveDocxNew: requestSave,
    saveDocxTo: async () => failure('Saving to an OS path'),
    writeRecoveryCopy: async (_path: string, data: ArrayBuffer) => {
      await session.recover(new Uint8Array(data))
      return { ok: true }
    },
    onTeardown: teardown.subscribe,
    respellKick: async () => {}, // Native browser spellcheck already runs without injected keystrokes.
    spellDiag: () => {}, // No telemetry or on-disk diagnostic log.
    armContextMenu: () => {},
    claimContextMenu: () => {},
    onContextMenuRequest: noEvent,
    spellAddWord: async () => {
      await context.platform.dialogs.alert(
        'Use your browser’s spelling context menu to add a word.',
      )
      return false
    },
    spellIgnoreWord: async () => false,
    spellReplace: async () => unsupported('Native spelling replacement'),
    spellLanguages: async () => ({ active: [navigator.language], available: [] }),
    spellSetLanguages: async () => ({ active: [navigator.language], available: [] }),
    onMcpCommand: noEvent,
    reportMcpResult: () => unsupported('Desktop automation'),
    signalMcpReady: () => {},
    getRecentFiles: async () => [], // The suite home owns browser recents.
    pickImage: common.pickImageData,
    fontMetrics: async () => null, // Canvas + bundled metric-compatible fonts remain available.
    print: async () => {
      window.print()
      return { ok: true }
    },
    exportPdf: async () => failure('Automatic PDF export; use Print and choose Save as PDF'),
    exportHtml: async (defaultName: string, html: string) => {
      const file = await context.platform.files.save(
        {
          id: crypto.randomUUID(),
          name: defaultName.replace(/\.docx$/i, '') + '.html',
          bytes: new TextEncoder().encode(html),
          mimeType: 'text/html',
          lastModified: Date.now(),
        },
        { saveAs: true },
      )
      return { ok: true, path: file.name }
    },
    printPdfBuffer: async () => failure('Automatic PDF byte export; use Print and Save as PDF'),
    saveMergedPdf: async () => failure('Automatic mixed-paper PDF export'),
    pickExportImagesTarget: async () => {
      await context.platform.dialogs.alert(
        'Page-image export requires native PDF rendering and is unavailable. Use Print instead.',
      )
      return null
    },
    takeExportPdf: async () => failure('Native PDF byte export'),
    writeExportImage: async () => failure('Writing an OS folder'),
    async copyImageToClipboard(src: string) {
      try {
        if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined')
          throw new Error('Image clipboard unavailable')
        const response = await fetch(src)
        const blob = await response.blob()
        await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })])
        return true
      } catch {
        return false
      }
    },
    openNewTab: async () => {
      window.dispatchEvent(new CustomEvent('gladoffice-new-request', { detail: { kind: 'docs' } }))
    },
    listDocsTabs: async () => [],
    focusDocsTab: async () => unsupported('Native window switching; use suite tabs'),
    onMenuCommand: menu.subscribe,
    onCloseCheck: closeCheck.subscribe,
    reportCloseCheck: (state: { dirty: boolean }) => reportDirty(state.dirty),
    onCloseSaveRequest: noEvent,
    reportCloseSaveResult: () => {},
    reportViewMenuState: () => {},
    zoteroCommand: async () => ({
      ok: false,
      errorCode: 'connection-refused',
      error: 'The desktop Zotero integration is unavailable in the browser.',
    }),
    onZoteroRequest: noEvent,
    respondToZotero: () => unsupported('Desktop Zotero integration'),
  } as unknown as DesktopApi
  const previous = window.desktop
  window.desktop = desktop
  setDocsWebHost({
    register(fn) {
      serializer = fn
      ready.emit()
      return () => {
        if (serializer === fn) serializer = undefined
      }
    },
    onDirty: reportDirty,
  })
  const lang = await applyBrowserPreferences(common)
  setModuleLang(lang)
  applyAiPanelPrefs(await common.getAiPanelPrefs())
  const removeScreenTips = installScreenTips()
  const root = createRoot(container)
  // Render the first tree synchronously. TipTap's useEditor destroys an editor
  // whose component has not mounted 1 ms after creation; a time-sliced first
  // render can outlast that and leave the app holding a destroyed editor.
  flushSync(() => {
    root.render(
      <LocaleProvider initial={lang}>
        <App />
      </LocaleProvider>,
    )
  })
  context.onTitle(session.name)
  let lastTitle = session.name
  const titleObserver = new MutationObserver(() => {
    if (document.title && document.title !== lastTitle && document.title !== 'GladOffice Docs') {
      lastTitle = document.title
      context.onTitle(lastTitle)
    }
  })
  titleObserver.observe(document.querySelector('title') ?? document.head, {
    childList: true,
    subtree: true,
  })
  const waitUntilReady = async () => {
    if (serializer) return
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        off()
        reject(new Error('The document is still opening. Try saving again once it has loaded.'))
      }, 30_000)
      const off = ready.subscribe(() => {
        clearTimeout(timeout)
        off()
        resolve()
      })
    })
  }
  return {
    async save() {
      if (disposed) throw new Error('This document is closed')
      await waitUntilReady()
      // A clean OOXML archive is never regenerated, including unknown XML parts.
      if (!dirty && context.file) return session.makeFile(context.file.bytes, session.name)
      const result = await serializer!()
      return session.makeFile(result.bytes, session.file ? session.name : result.name)
    },
    focus() {
      container.querySelector<HTMLElement>('.tiptap')?.focus()
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const type of interactionEvents)
        document.removeEventListener(type, noteInteraction, { capture: true })
      teardown.emit()
      removeScreenTips()
      common.dispose()
      root.unmount()
      titleObserver.disconnect()
      session.dispose()
      setDocsWebHost(undefined)
      window.desktop = previous
      delete document.documentElement.dataset.gladofficeWeb
    },
  }
}
