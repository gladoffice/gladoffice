// SPDX-License-Identifier: Apache-2.0
import { flushSync, mount, unmount } from 'svelte'
import { htmlDir, htmlLang, isLang } from '@gladoffice/i18n'
import {
  isPlatformCancellation,
  type EditorCapture,
  type EditorContext,
  type EditorHandle,
  type EditorSaveOptions,
  type OfficeFile,
} from '@gladoffice/platform'
import type { DesktopApi, OpenDocxResult } from '@gladoffice/docs-core/shared/ipc'
import { setModuleLang, translate } from '@gladoffice/docs-core/i18n/locale'
import type { DocumentController } from '../renderer/document-controller.svelte'
import { createDocsAgentMount } from '../renderer/ai/mount-controller.svelte'
import { createDocsOutputReservation } from '../renderer/ai/output-reservation'
import { currentDocGeneration } from '../renderer/file-actions'
import type { DocumentSaveReceipt } from '../renderer/document-save-snapshot'
import BrowserDocs from '../web-svelte/BrowserDocs.svelte'
import type { BrowserDocsProps } from './browser-props'
import { createComponentProps } from '../web-svelte/component-props.svelte'
import { applyAiPanelPrefs, installScreenTips, onShellLanguageChanged } from '@gladoffice/ui'
import {
  commonApi,
  createSession,
  exactBuffer,
  isByteBuffer,
  applyBrowserPreferences,
  failure,
  noEvent,
  requestShellSave,
  readImageBytes,
  signal,
  unsupported,
} from './shared'
import type { DocsSerialization, DocsWebHost } from './host'
import { createMarkdownSession, type MarkdownSaveReceipt } from './markdown-session'
import { createTextFormatAdapter } from './text-format-adapter'
import { installEditState } from './edit-state'
import { createPdfExportHost } from './pdf-export/host'
import {
  docsFormatForName,
  docsMimeType,
  isDocsFamily,
  isDocsLegacy,
  validateDocsFamily,
  convertLegacyDocs,
  DocsConverterUnavailableError,
  type DocsConversionRequest,
  type DocsConversionResult,
  type DocsLegacyConverter,
} from './docs-formats'
import type { MarkdownDiagnostic } from '../renderer/markdown-files'
import { readDocxPartBase64 } from '@gladoffice/docx-engine'
import { createDocsConverter } from './docs-converter'
import { showConversionProgress, type ConversionProgress } from './convert-progress'
import { docsSaveFormats, encodeDocsAs, savedName } from './save-as'

export interface DocsFormatOptions {
  converter?: DocsLegacyConverter
  onDiagnostics?(diagnostics: MarkdownDiagnostic[]): void
}
import '@gladoffice/ui/tokens.css'
import '@gladoffice/ui/screentip.css'
import '@gladoffice/ui/color-picker.css'
import '@gladoffice/ui/dropdown.css'
import '@gladoffice/ui/ribbon-collapse.css'
import '@gladoffice/ui/ai-panel-prefs.css'
import '@gladoffice/ui/image-viewer.css'
import '../renderer/styles.css'
import '../renderer/fonts/fonts.css'
import './browser.css'

/** Mount the native Svelte word processor inside its isolated browser frame. */
export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
  formats: DocsFormatOptions = {},
): Promise<EditorHandle> {
  let currentLanguage = isLang(context.lang) ? context.lang : 'en'
  const detectedFormat = context.file ? docsFormatForName(context.file.name) : 'docx'
  if (!detectedFormat) throw new Error(translate(currentLanguage, 'appDocsSourceUnsupported'))
  const sourceFormat = detectedFormat
  const sourceFile = context.file
    ? { ...context.file, mimeType: docsMimeType(sourceFormat) }
    : undefined
  if (
    context.file &&
    isDocsFamily(sourceFormat) &&
    context.file.bytes[0] === 0xd0 &&
    context.file.bytes[1] === 0xcf
  ) {
    throw new Error(translate(currentLanguage, 'appDocsEncryptedUnsupported'))
  }
  let disposed = false
  const cleanups: Array<() => void> = []
  let agent: ReturnType<typeof createDocsAgentMount>
  const dispose = () => {
    if (disposed) return
    disposed = true
    const failures: unknown[] = []
    try {
      agent?.dispose()
    } catch (error) {
      failures.push(error)
    }
    for (const cleanup of cleanups.splice(0).reverse()) {
      try {
        cleanup()
      } catch (error) {
        failures.push(error)
      }
    }
    if (failures.length) throw new AggregateError(failures, 'Failed to release the Docs editor')
  }
  try {
    const mime = docsMimeType(sourceFormat)
    const markdownFile = sourceFormat === 'md'
    const textFile = markdownFile || sourceFormat === 'txt' || sourceFormat === 'html'
    const conversion = new AbortController()
    cleanups.push(() => conversion.abort())
    const converter = formats.converter ?? createDocsConverter()
    // Shown conversion progress follows the language from the start, while a file
    // still opens and before the rest of the entry listens (setLang below).
    const progressBoxes = new Set<ConversionProgress>()
    const followLanguage = (value: string) => {
      if (disposed || !isLang(value)) return false
      currentLanguage = value
      for (const box of progressBoxes) box.relabel()
      return true
    }
    cleanups.push(onShellLanguageChanged(followLanguage))
    /**
     * One conversion through the office converter. A visible one shows its phase with
     * Cancel; cancelling, closing or replacing the document discards a late result.
     * `keepAlive` tells a saving shell that a slow conversion is still moving.
     */
    const convert = async (
      request: Omit<DocsConversionRequest, 'signal' | 'onProgress'>,
      visible: boolean,
      keepAlive?: () => void,
    ): Promise<DocsConversionResult> => {
      const operation = new AbortController()
      const stop = () => operation.abort()
      conversion.signal.addEventListener('abort', stop, { once: true })
      const progress = visible
        ? showConversionProgress(container, () => currentLanguage, stop)
        : undefined
      if (progress) progressBoxes.add(progress)
      // an opening file's progress and Cancel stay in front of the shell's loading screen
      const opening = !!progress && request.direction === 'import'
      if (opening) context.onOpeningProgress?.(true)
      try {
        return await convertLegacyDocs(
          {
            ...request,
            signal: operation.signal,
            ...(progress || keepAlive
              ? {
                  onProgress: (phase: 'download' | 'start' | 'convert', fraction?: number) => {
                    progress?.update(phase, fraction)
                    keepAlive?.()
                  },
                }
              : {}),
          },
          converter,
        )
      } catch (error) {
        if (error instanceof DocsConverterUnavailableError)
          throw new Error(translate(currentLanguage, 'appDocsConverterUnavailable'), {
            cause: error,
          })
        if (isPlatformCancellation(error) && operation.signal.aborted && !disposed)
          throw new DOMException(
            translate(currentLanguage, 'appDocsConverterCancelled'),
            'AbortError',
          )
        throw error
      } finally {
        conversion.signal.removeEventListener('abort', stop)
        progress?.close()
        if (progress) progressBoxes.delete(progress)
        if (opening) context.onOpeningProgress?.(false)
      }
    }
    let editingBytes = context.file?.bytes
    let importedDiagnostics: MarkdownDiagnostic[] = []
    if (context.file && isDocsFamily(sourceFormat))
      await validateDocsFamily(context.file.bytes, sourceFormat)
    if (context.file && isDocsLegacy(sourceFormat)) {
      const result = await convert(
        {
          direction: 'import',
          format: sourceFormat,
          bytes: context.file.bytes,
          isCurrent: () => !disposed,
        },
        true,
      )
      editingBytes = result.bytes
      importedDiagnostics = result.diagnostics
    }
    // Word families keep macros only as data; Save As says when a format drops them.
    const macros =
      !!editingBytes?.length &&
      (isDocsFamily(sourceFormat) || isDocsLegacy(sourceFormat)) &&
      !!(await readDocxPartBase64(editingBytes, 'word/vbaProject.bin'))
    const previousWeb = document.documentElement.dataset.gladofficeWeb
    document.documentElement.dataset.gladofficeWeb = 'true'
    cleanups.push(() => {
      if (previousWeb === undefined) delete document.documentElement.dataset.gladofficeWeb
      else document.documentElement.dataset.gladofficeWeb = previousWeb
    })
    const session = createSession({ ...context, file: sourceFile }, sourceFormat, mime, {
      listenForSaves: false,
    })
    cleanups.push(() => session.dispose())
    const common = commonApi(context, () =>
      controller && !controller.editor.isDestroyed
        ? currentDocGeneration(controller.editor)
        : undefined,
    )
    cleanups.push(() => common.dispose())
    const live = { props: undefined as BrowserDocsProps | undefined }
    let controller: DocumentController | undefined
    let formatDiagnostics: MarkdownDiagnostic[] = []
    const diagnosticDetails = (items: MarkdownDiagnostic[]) =>
      items.map((item) => `${item.code} (${item.path || 'doc'})`).join('; ')
    const reportFormat = (items: MarkdownDiagnostic[]) => {
      formatDiagnostics = items.map((item) => ({ ...item }))
      formats.onDiagnostics?.(items.map((item) => ({ ...item })))
      if (items.length)
        controller?.setStatus(
          translate(currentLanguage, 'appDocsFormatWarning', { details: diagnosticDetails(items) }),
        )
    }
    const setLang = (value: string) => {
      if (!isLang(value) || !followLanguage(value)) return
      setModuleLang(value)
      document.documentElement.lang = htmlLang(value)
      document.documentElement.dir = htmlDir(value)
      if (live.props)
        flushSync(() => {
          live.props!.lang = value
        })
      if (formatDiagnostics.length) reportFormat(formatDiagnostics)
    }
    cleanups.push(common.onLanguageChanged(setLang))
    const markdown = textFile
      ? createMarkdownSession(
          {
            initializeDocx: (input) => controller!.initializeDocument(input),
            readDocument: () =>
              controller && !controller.editor.isDestroyed ? controller.editor.getJSON() : null,
          },
          sourceFormat === 'txt' || sourceFormat === 'html'
            ? createTextFormatAdapter(sourceFormat)
            : undefined,
        )
      : undefined
    cleanups.push(() => markdown?.dispose())
    let loading = true
    const reportDirty = (dirty: boolean) => {
      if (!disposed && !loading) context.onDirty(markdown ? markdown.dirty : dirty)
    }
    let serializer: (() => Promise<DocsSerialization>) | undefined
    const ready = signal()
    const closeCheck = signal()
    const teardown = signal()
    const menu = signal<[string, string?]>()
    const dataUrl = context.file && !textFile ? session.objectUrl(editingBytes!) : undefined
    const open: OpenDocxResult =
      context.file && !textFile
        ? { path: session.path, name: session.name, dataUrl: dataUrl!, hash: context.file.id }
        : null
    let pending = open
    // File > Export PDF and page images: real bytes from the preview's sheets
    const pdfExport = createPdfExportHost({
      context,
      root: () => container,
      owner: () => {
        const editor = controller?.editor
        if (disposed || !editor || editor.isDestroyed) return null
        const generation = currentDocGeneration(editor)
        return () =>
          !disposed &&
          !editor.isDestroyed &&
          controller?.editor === editor &&
          currentDocGeneration(editor) === generation
      },
    })
    const askShellToSave = (saveAs: boolean) => {
      if (context.request) context.request(saveAs ? 'save-as' : 'save')
      else requestShellSave(saveAs)
    }
    const requestSave = async (_name?: unknown, _bytes?: unknown, auto?: unknown) => {
      if (auto !== true) askShellToSave(false)
      return { ok: false }
    }
    const requestSaveAs = async () => {
      askShellToSave(true)
      return { ok: false }
    }
    const requestOpen = async () => {
      if (context.request) context.request('open')
      else window.dispatchEvent(new CustomEvent('gladoffice-open-request'))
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
      // the protection dialog shows its own translated error for { ok: false }
      setDocPassword: async () => ({ ok: false }),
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
        if (outputReservation.held) return { ok: false }
        if (markdown) {
          const capture = await markdown.serialize()
          if (!capture.ok) return { ok: false }
          await context.platform.autosave.put(capture.file)
          return { ok: true }
        }
        if (isDocsLegacy(sourceFormat)) {
          const source = session.file
          const converted = await convert(
            {
              direction: 'export',
              format: sourceFormat,
              bytes: new Uint8Array(data),
              isCurrent: () => !disposed && session.file === source,
            },
            false,
          )
          await session.recover(converted.bytes)
        } else await session.recover(new Uint8Array(data))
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
      ...pdfExport,
      exportHtml: async (defaultName: string, html: string) => {
        const editor = controller?.editor
        if (disposed || !editor || editor.isDestroyed) return { ok: false }
        const generation = currentDocGeneration(editor)
        const isCurrent = () =>
          !disposed &&
          !editor?.isDestroyed &&
          controller?.editor === editor &&
          currentDocGeneration(editor) === generation
        const file = {
          id: crypto.randomUUID(),
          name:
            defaultName.replace(
              /\.(?:docx|docm|dotx|dotm|md|markdown|txt|html?|doc|odt|rtf)$/i,
              '',
            ) + '.html',
          bytes: new TextEncoder().encode(html),
          mimeType: 'text/html',
          lastModified: Date.now(),
        }
        try {
          if (context.exportFile) {
            if (!(await context.exportFile(file))) return { ok: false }
          } else await context.platform.files.export(file)
          return isCurrent() ? { ok: true, path: file.name } : { ok: false }
        } catch (error) {
          if (!isCurrent() || isPlatformCancellation(error)) return { ok: false }
          throw error
        }
      },
      async copyImageToClipboard(src: string) {
        try {
          if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined')
            throw new Error('Image clipboard unavailable')
          const { bytes, mime } = await readImageBytes(src)
          const blob = new Blob([exactBuffer(bytes)], { type: mime })
          await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })])
          return true
        } catch {
          return false
        }
      },
      openNewTab: async (openPath?: string | null) => {
        if (disposed) return
        if (!openPath) {
          window.dispatchEvent(new CustomEvent('gladoffice-new-request', { detail: { kind: 'docs' } }))
          return
        }
        if (!context.openNew) unsupported('Opening a derived document')
        await enqueue(async () => {
          const file = await captureCurrent(true, true)
          if (disposed) return
          context.openNew!({ ...file, id: crypto.randomUUID(), bytes: file.bytes.slice() })
        })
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
    cleanups.push(() => {
      if (window.desktop === desktop) window.desktop = previous
    })
    const webHost: DocsWebHost = {
      pickComparisonFile: async () =>
        (await context.platform.files.open({ accept: ['.docx', '.docm', '.dotx', '.dotm'] }))[0] ??
        null,
      register(fn) {
        serializer = fn
        if (!markdown) loading = false
        reportDirty(controller?.hasUnsavedChanges ?? false)
        ready.emit()
        return () => {
          if (serializer === fn) serializer = undefined
        }
      },
      onDirty: reportDirty,
      requestSave: askShellToSave,
    }
    await applyBrowserPreferences(common)
    setLang(currentLanguage)
    applyAiPanelPrefs(await common.getAiPanelPrefs())
    cleanups.push(installScreenTips())
    cleanups.push(installEditState())
    const props = createComponentProps<BrowserDocsProps>({
      host: desktop,
      webHost,
      lang: currentLanguage,
      markdown: markdownFile,
      aiAvailable: document.documentElement.dataset.gladofficeAi === 'on',
      agentWriter: undefined,
      onReady: (value) => {
        controller = value
        agent = createDocsAgentMount(value, context)
        if (agent?.writer) props.agentWriter = agent.writer
      },
    })
    live.props = props
    const root = flushSync(() => mount(BrowserDocs, { target: container, props }))
    cleanups.push(() => {
      teardown.emit()
      void unmount(root)
    })
    const refreshAi = () => {
      if (!disposed) props.aiAvailable = document.documentElement.dataset.gladofficeAi === 'on'
    }
    const aiObserver = new MutationObserver(refreshAi)
    cleanups.push(() => aiObserver.disconnect())
    aiObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-gladoffice-ai'],
    })
    context.onTitle(session.name)
    let lastTitle = session.name
    const titleObserver = new MutationObserver(() => {
      if (document.title && document.title !== lastTitle && document.title !== 'GladOffice Docs') {
        lastTitle = document.title
        context.onTitle(lastTitle)
      }
    })
    cleanups.push(() => titleObserver.disconnect())
    titleObserver.observe(document.querySelector('title') ?? document.head, {
      childList: true,
      subtree: true,
    })
    const closedError = () => new Error(translate(currentLanguage, 'appDocsClosed'))
    const waitUntilReady = async () => {
      if (disposed) throw closedError()
      if (serializer) return
      await new Promise<void>((resolve, reject) => {
        const clear = () => {
          clearTimeout(timeout)
          off()
          offClose()
        }
        const timeout = window.setTimeout(() => {
          clear()
          reject(new Error(translate(currentLanguage, 'appDocsStillOpening')))
        }, 30_000)
        const off = ready.subscribe(() => {
          clear()
          resolve()
        })
        const offClose = teardown.subscribe(() => {
          clear()
          reject(closedError())
        })
      })
    }
    type Capture = { receipt: DocumentSaveReceipt; markdownReceipt?: MarkdownSaveReceipt }
    let operation: Promise<unknown> = Promise.resolve()
    let queued = 0
    const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
      queued++
      const result = operation.then(work).finally(() => queued--)
      operation = result.catch(() => {})
      return result
    }
    const outputReservation = createDocsOutputReservation({
      editor: () => controller?.editor,
      idle: () => !!serializer && !!controller && !controller.docLoading && !queued,
      dirty: () => (markdown ? markdown.dirty : (controller?.hasUnsavedChanges ?? true)),
      container,
    })
    cleanups.push(() => outputReservation.dispose())
    const captures = new Map<string, Capture>()
    cleanups.push(() => captures.clear())
    const digest = async (bytes: Uint8Array) => {
      const hash = await crypto.subtle.digest('SHA-256', bytes.slice().buffer)
      return [...new Uint8Array(hash)].map((value) => value.toString(16).padStart(2, '0')).join('')
    }
    const remember = async (file: OfficeFile, capture: Capture) => {
      const key = await digest(file.bytes)
      if (disposed) throw closedError()
      // The shell runs one user save at a time: an earlier capture that was never
      // acknowledged belongs to a cancelled or failed save, so release its snapshot.
      for (const stale of captures.keys()) if (stale !== key) captures.delete(stale)
      // Retain the earliest matching capture: a later recovery capture must not
      // replace the document snapshot associated with a pending user save.
      if (!captures.has(key)) captures.set(key, capture)
      return file
    }
    const saved = (file: OfficeFile, clean?: boolean) =>
      enqueue(async () => {
        if (
          disposed ||
          file.id !== session.id ||
          !isByteBuffer(file.bytes) ||
          docsFormatForName(file.name) !== sourceFormat
        )
          return
        const key = await digest(file.bytes)
        const capture = captures.get(key)
        if (disposed || !controller || !capture) return
        if (
          markdown &&
          (!capture.markdownReceipt || !markdown.adoptSaved(file, capture.markdownReceipt))
        )
          return
        if (!controller.adoptSavedFile(file, { clean, receipt: capture.receipt })) return
        captures.clear()
        session.adoptSaved(file)
        lastTitle = file.name
        context.onTitle(file.name)
        flushSync()
        reportDirty(controller.hasUnsavedChanges)
      })
    const saveComplete = (event: Event) => {
      const detail = (event as CustomEvent<{ file?: OfficeFile; clean?: boolean }>).detail
      if (detail?.file)
        void saved(detail.file, detail.clean).catch((error: unknown) => {
          if (!disposed)
            controller?.setStatus(
              translate(props.lang, 'appSaveFailed', {
                error: error instanceof Error ? error.message : String(error),
              }),
            )
        })
    }
    window.addEventListener('gladoffice-save-complete', saveComplete)
    cleanups.push(() => window.removeEventListener('gladoffice-save-complete', saveComplete))
    /**
     * Save As in another format (docs/spec/docs-format-entry.md): the current document
     * encoded as `target`. Nothing is remembered for adoption: the shell reopens the
     * saved file, and an acknowledgement in another format never relabels this session.
     */
    async function captureAs(
      target: NonNullable<ReturnType<typeof docsFormatForName>>,
      keepAlive?: () => void,
    ) {
      await waitUntilReady()
      if (disposed || !controller) throw closedError()
      flushSync(() => window.dispatchEvent(new Event('ai-docs-commit-tables')))
      const owner = controller.doc?.parsed
      const name = savedName(
        session.file ? session.name : (controller.doc?.fileName ?? session.name),
        target,
      )
      const encoded = await encodeDocsAs(target, {
        title: name.replace(/\.[^.]+$/, ''),
        docx: async () =>
          isDocsFamily(sourceFormat) && session.file && !controller!.hasUnsavedChanges
            ? session.file.bytes
            : (await controller!.serializeDocument()).bytes,
        document: () => controller!.editor.getJSON(),
        convert: (format, bytes) =>
          convert(
            {
              direction: 'export',
              format,
              bytes,
              isCurrent: () => !disposed && controller?.doc?.parsed === owner,
            },
            true,
            keepAlive,
          ),
      })
      if (disposed) throw closedError()
      reportFormat(encoded.diagnostics)
      // the shell reopens the tab on the saved file: the notes travel with the capture
      const notes = encoded.diagnostics.length
        ? [
            translate(currentLanguage, 'appDocsFormatWarning', {
              details: diagnosticDetails(encoded.diagnostics),
            }),
          ]
        : undefined
      return {
        id: session.id,
        name,
        bytes: encoded.bytes.slice(),
        mimeType: docsMimeType(target),
        lastModified: Date.now(),
        ...(notes ? { notices: notes } : {}),
      }
    }
    async function captureCurrent(
      background = false,
      preserveName = false,
      format?: string,
      keepAlive?: () => void,
    ): Promise<EditorCapture> {
      if (disposed) throw closedError()
      const target = format === undefined ? sourceFormat : docsFormatForName(`.${format}`)
      if (!target)
        throw new Error(
          translate(currentLanguage, 'appDocsSaveAsUnsupported', { format: String(format) }),
        )
      if (!background && target !== sourceFormat) return captureAs(target, keepAlive)
      await waitUntilReady()
      if (disposed || !controller) throw closedError()
      if (markdown) {
        flushSync(() => window.dispatchEvent(new Event('ai-docs-commit-tables')))
        const receipt = controller.captureSaveReceipt()
        const capture = await markdown.serialize()
        if (!capture.ok || !receipt) {
          if (!capture.ok) reportFormat(capture.diagnostics)
          throw new Error(
            translate(props.lang, 'appDocsFormatSaveUnsupported', {
              details: capture.ok
                ? 'not-ready'
                : diagnosticDetails(capture.diagnostics) || capture.reason,
            }),
          )
        }
        reportFormat(capture.diagnostics)
        return background
          ? capture.file
          : remember(capture.file, { receipt, markdownReceipt: capture.receipt })
      }
      // A clean OOXML archive is never regenerated, including unknown XML parts.
      if (!controller.hasUnsavedChanges && session.file) {
        const receipt = controller.captureSaveReceipt()
        if (receipt) {
          const file = session.makeFile(session.file.bytes)
          return background ? file : remember(file, { receipt })
        }
      }
      const owner = controller.doc?.parsed
      const result = await controller.serializeDocument()
      let bytes = result.bytes
      if (isDocsLegacy(sourceFormat)) {
        const converted = await convert(
          {
            direction: 'export',
            format: sourceFormat,
            bytes,
            isCurrent: () => !disposed && controller?.doc?.parsed === owner,
          },
          !background,
          keepAlive,
        )
        bytes = converted.bytes
        reportFormat(converted.diagnostics)
      }
      if (disposed) throw closedError()
      const file = session.makeFile(
        bytes,
        preserveName || session.file ? session.name : result.name,
      )
      return background
        ? file
        : remember(file, {
            receipt: result.receipt,
          })
    }
    const handle: EditorHandle = {
      get agent() {
        return agent?.surface
      },
      async reserveAgentOutput() {
        return outputReservation.reserve()
      },
      // The shell dock drives this editor-owned queue across the tab channel.
      get agentQueue() {
        return agent?.queue
      },
      releaseAgentSelection(selectionId) {
        if (!disposed) agent?.releaseSelection(selectionId)
      },
      navigateAgentLink(href) {
        if (!disposed) agent?.navigate(href)
      },
      get agentTrack() {
        return agent?.track
      },
      save(options?: EditorSaveOptions) {
        try {
          outputReservation.assertWritable()
        } catch (error) {
          return Promise.reject(error)
        }
        return enqueue(() =>
          captureCurrent(options?.background, false, options?.format, options?.onProgress),
        )
      },
      saveFormats() {
        return docsSaveFormats(sourceFormat, {
          macros,
          canExport: (format) => converter.canExport?.(format) ?? true,
        })
      },
      saved(file) {
        return saved(file)
      },
      setLang,
      setAi(available) {
        if (disposed) return
        document.documentElement.dataset.gladofficeAi = available ? 'on' : 'off'
        flushSync(refreshAi)
      },
      setTheme(theme) {
        if (!disposed)
          window.dispatchEvent(new CustomEvent('gladoffice-theme-changed', { detail: { theme } }))
      },
      focus() {
        if (!disposed) container.querySelector<HTMLElement>('.tiptap')?.focus()
      },
      dispose,
    }
    if (markdown && context.file) {
      try {
        const opened = await markdown.open(sourceFile!)
        if (!opened.ok) {
          reportFormat(opened.diagnostics)
          throw new Error(
            translate(props.lang, 'appDocsFormatOpenUnsupported', {
              details: diagnosticDetails(opened.diagnostics) || opened.reason,
            }),
          )
        }
        loading = false
        flushSync()
        reportDirty(false)
        reportFormat(opened.diagnostics)
      } catch (error) {
        handle.dispose()
        throw error
      }
    }
    if (isDocsLegacy(sourceFormat) && importedDiagnostics.length) {
      await waitUntilReady()
      reportFormat(importedDiagnostics)
    }
    // the shell reads Save as type once mounted: doc, odt and rtf need the probe's answer
    await converter.ready
    return handle
  } catch (error) {
    try {
      dispose()
    } catch {
      /* Preserve the initialization failure after releasing all resources. */
    }
    throw error
  }
}
