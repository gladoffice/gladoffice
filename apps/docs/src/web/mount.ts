// SPDX-License-Identifier: Apache-2.0
import { readImageBytes } from './image-bytes'
import { COMPARE_EXTENSIONS, comparisonSource } from './compare-version'
import { flushSync, mount, unmount, untrack } from 'svelte'
import { htmlDir, htmlLang, isLang } from '@gladoffice/i18n'
import {
  EditorNotReadyError,
  isPlatformCancellation,
  type EditorCapture,
  type EditorContext,
  type EditorHandle,
  type EditorSaveOptions,
  type OfficeFile,
} from '@gladoffice/platform'
import { createDocsSaveCounter } from './docs-save-counter'
import {
  hasDocsStrings,
  loadDocsStrings,
  setModuleLang,
  translate,
} from '@gladoffice/docs-core/i18n/locale'
import type { DocumentController } from '../renderer/document-controller.svelte'
import { createDocsAgentMount } from '../renderer/ai/mount-controller.svelte'
import { currentDocGeneration } from '../renderer/file-actions'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import type { DocumentSaveReceipt } from '../renderer/document-save-snapshot'
import BrowserDocs from '../web-svelte/BrowserDocs.svelte'
import type { BrowserDocsProps } from './browser-props'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
// subpaths, not the package index: it also re-exports React components (quality.md, Budgets)
import { applyAiPanelPrefs } from '@gladoffice/ui/ai-panel-prefs-store'
import { installScreenTips } from '@gladoffice/ui/screentip'
import { onShellLanguageChanged } from '@gladoffice/ui/shell-language'
import {
  commonApi,
  createSession,
  digestOnce,
  exactBuffer,
  isByteBuffer,
  applyBrowserPreferences,
  requestShellSave,
  signal,
} from './shared'
import type { DocsHost } from './host'
import { bindFontEmbedding, currentFontEmbedding, storeFontEmbedding } from './font-embedding'
import { documentProperties } from '../renderer/document-properties.svelte'
import type { MarkdownSaveReceipt } from './markdown-session'
import { installEditState } from './edit-state'
import { lockReadMode } from './read-only-elsewhere'
import {
  docsFormatForName,
  docsFormatOf,
  docsMimeType,
  isDocsFamily,
  isDocsLegacy,
  isPagesFile,
  validateDocsFamily,
  convertLegacyDocs,
  DocsConverterUnavailableError,
  DocsFormatError,
  type DocsConversionRequest,
  type DocsConversionResult,
  type DocsLegacyConverter,
} from './docs-formats'
import type { MarkdownDiagnostic } from '../renderer/markdown-files'
import { FILE_TOO_COMPLEX, FILE_TOO_LARGE } from '../renderer/markdown-metadata'
import { MARKUP_LIMITS } from '@gladoffice/markdown-docx/off-thread'
import { readDocxPartBase64 } from '@gladoffice/docx-engine'
import { setDocsAltChunkHtmlConverter } from '../renderer/parse-off-thread'
import { createDocsConverter } from './docs-converter'
import { showConversionProgress, type ConversionProgress } from './convert-progress'
import {
  DOCS_EXPORT_FORMATS,
  GLADDOC_FOLDER,
  docsSaveFormats,
  encodeDocsAs,
  saveAsCapture,
  savedName,
} from './save-as'
import type { DecryptedDocx } from './docx-crypto'

/** An OLE compound file: for a Word name, an encrypted package (or a misnamed .doc). */
const isCompoundFile = (bytes: Uint8Array) =>
  [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((value, index) => bytes[index] === value)

interface DocsFormatOptions {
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
import { linkHost } from '../web-svelte/link-host'
import '../renderer/tiptap.css'
import '../renderer/styles.css'
import '../renderer/styles-table-dialogs.css'
import '../renderer/styles-chart.css'
import '../renderer/styles-notes-math.css'
import '../renderer/styles-track-changes.css'
import '../renderer/styles-tables.css'
import '@gladoffice/ui/fonts/office.css'
import '../renderer/fonts/fonts.css'
import './browser.css'

/** Mount the native Svelte word processor inside its isolated browser frame. */
export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
  formats: DocsFormatOptions = {},
): Promise<EditorHandle> {
  let currentLanguage = isLang(context.lang) ? context.lang : 'en'
  // English is bundled; another language's labels load beside the document
  const languageReady = loadDocsStrings(currentLanguage)
  // Apple Pages opens as a new Word copy, converted below (docs/spec/viewers.md, More formats)
  const pages = context.file && isPagesFile(context.file.name) ? context.file : undefined
  const detectedFormat = pages ? 'docx' : context.file ? docsFormatOf(context.file) : 'docx'
  if (!detectedFormat) {
    await languageReady
    throw new Error(translate(currentLanguage, 'appDocsSourceUnsupported'))
  }
  const sourceFormat = detectedFormat
  let sourceFile = context.file
    ? { ...context.file, mimeType: docsMimeType(sourceFormat) }
    : undefined
  /** Format errors reach the shell in the UI language; others pass unchanged. */
  const localized = (error: unknown) =>
    error instanceof DocsFormatError
      ? new Error(translate(currentLanguage, error.key, error.params), { cause: error })
      : error
  let disposed = false
  const cleanups: Array<() => void> = []
  // the shell's linked tabs (docs/spec/image-editor.md, Linked tab)
  linkHost.openLinked = context.openLinked
  cleanups.push(() => {
    if (linkHost.openLinked === context.openLinked) linkHost.openLinked = undefined
  })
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
    // w:altChunk parts show through the HTML import, loaded on first use (docs-alt-chunks.md)
    setDocsAltChunkHtmlConverter((html) =>
      import('../renderer/html-import').then((m) =>
        m.htmlToDocxBytes(html, { unmergeCells: true }),
      ),
    )
    cleanups.push(() => setDocsAltChunkHtmlConverter(null))
    const mime = docsMimeType(sourceFormat)
    const markdownFile = sourceFormat === 'md'
    const textFile = markdownFile || sourceFormat === 'txt' || sourceFormat === 'html'
    const conversion = new AbortController()
    cleanups.push(() => conversion.abort())
    const converter = formats.converter ?? createDocsConverter()
    // Shown conversion progress follows the language from the start, while a file
    // still opens and before the rest of the entry listens (setLang below).
    const progressBoxes = new Set<ConversionProgress>()
    let passwordPrompt: { relabel(): void } | undefined
    const followLanguage = (value: string) => {
      if (disposed || !isLang(value)) return false
      currentLanguage = value
      for (const box of progressBoxes) box.relabel()
      passwordPrompt?.relabel()
      return true
    }
    // A switch applies once the language's labels have loaded; a later switch wins.
    let requestedLanguage = currentLanguage
    const whenLoaded = (handler: (value: string) => unknown) => (value: string) => {
      if (!isLang(value)) return
      requestedLanguage = value
      if (hasDocsStrings(value)) {
        handler(value)
        return
      }
      void loadDocsStrings(value).then(() => {
        if (requestedLanguage === value) handler(value)
      })
    }
    cleanups.push(onShellLanguageChanged(whenLoaded(followLanguage)))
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
        throw localized(error)
      } finally {
        conversion.signal.removeEventListener('abort', stop)
        progress?.close()
        if (progress) progressBoxes.delete(progress)
        if (opening) context.onOpeningProgress?.(false)
      }
    }
    if (pages) {
      const { bytes } = await convert(
        { direction: 'import', format: 'pages', bytes: pages.bytes, isCurrent: () => !disposed },
        true,
      )
      // a new file: its first save asks where, and the Pages document stays as it was
      context = {
        ...context,
        file: {
          id: crypto.randomUUID(),
          name: pages.name.replace(/\.[^.]+$/, '.docx'),
          bytes,
          mimeType: docsMimeType('docx'),
          lastModified: Date.now(),
        },
      }
      sourceFile = context.file
    }
    let editingBytes = context.file?.bytes
    // A password-encrypted Word file (docs/spec/docs-encrypted-files.md): every
    // save of the Word family encrypts again with the key from opening.
    let encryption: DecryptedDocx | null = null
    if (context.file && isDocsFamily(sourceFormat) && isCompoundFile(context.file.bytes)) {
      // the password prompt loads with the decryption, only for an encrypted file; a named
      // binding lets the dead-code check (knip) see the export in use
      const [docxCrypto, { askOpenPassword }] = await Promise.all([
        import('./docx-crypto'),
        import('./open-password'),
      ])
      const source = context.file.bytes
      if (!docxCrypto.isEncryptedPackage(source))
        throw new Error(translate(currentLanguage, 'appDocsEncryptionUnsupported'))
      const failure = (error: unknown) =>
        new Error(
          translate(
            currentLanguage,
            error instanceof docxCrypto.DocxCryptoError && error.reason === 'unsupported'
              ? 'appDocsEncryptionUnsupported'
              : 'appDocsInvalidPackage',
          ),
          { cause: error },
        )
      context.onOpeningProgress?.(true)
      try {
        const prompt = askOpenPassword(
          container,
          context.file.name,
          () => currentLanguage,
          async (password, wrongPassword) => {
            try {
              return await docxCrypto.decryptDocx(source, password)
            } catch (error) {
              if (error instanceof docxCrypto.DocxCryptoError && error.reason === 'wrong-password')
                return wrongPassword
              throw failure(error)
            }
          },
        )
        passwordPrompt = prompt
        cleanups.push(() => prompt.close())
        encryption = await prompt.result
      } finally {
        passwordPrompt = undefined
        context.onOpeningProgress?.(false)
      }
      if (disposed) throw new Error(translate(currentLanguage, 'appDocsClosed'))
      if (!encryption) throw new Error(translate(currentLanguage, 'appDocsPasswordCancelled'))
      editingBytes = encryption.plain
    }
    let importedDiagnostics: MarkdownDiagnostic[] = []
    if (editingBytes && isDocsFamily(sourceFormat))
      await validateDocsFamily(editingBytes, sourceFormat).catch((error: unknown) => {
        throw localized(error)
      })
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
    // a .gladdoc opens as the Word package it holds; the codec loads only now (gladdoc.md)
    let newerGladdoc = false
    if (context.file && sourceFormat === 'gladdoc') {
      const { gladdocToDocxBytes } = await import('./gladdoc-format')
      try {
        const opened = gladdocToDocxBytes(context.file.bytes)
        editingBytes = opened.docx
        newerGladdoc = opened.newer
      } catch (error) {
        throw localized(error)
      }
      // a newer GladOffice's file is never saved over: the first Save is a Save As
      if (newerGladdoc) context.onSaveAsFirst?.()
    }
    // Word families keep macros only as data; Save As says when a format drops them.
    const macros =
      !!editingBytes?.length &&
      (isDocsFamily(sourceFormat) || isDocsLegacy(sourceFormat) || sourceFormat === 'gladdoc') &&
      !!(await readDocxPartBase64(editingBytes, 'word/vbaProject.bin'))
    const previousWeb = document.documentElement.dataset.gladofficeWeb
    document.documentElement.dataset.gladofficeWeb = 'true'
    cleanups.push(() => {
      if (previousWeb === undefined) delete document.documentElement.dataset.gladofficeWeb
      else document.documentElement.dataset.gladofficeWeb = previousWeb
    })
    const session = createSession({ ...context, file: sourceFile }, sourceFormat, mime)
    const common = commonApi(context, () =>
      controller && !controller.editor.isDestroyed
        ? currentDocGeneration(controller.editor)
        : undefined,
    )
    cleanups.push(() => common.dispose())
    const live = { props: undefined as BrowserDocsProps | undefined }
    let controller: DocumentController | undefined
    const comparison = comparisonSource(
      async () =>
        (
          await context.platform.files.open({
            accept: COMPARE_EXTENSIONS.map((extension) => `.${extension}`),
            record: false,
          })
        )[0] ?? null,
    )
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
    cleanups.push(common.onLanguageChanged(whenLoaded(setLang)))
    // only a text file's opening loads its session (docs-text chunk; docs-word-fidelity.md, Budgets)
    const markdown = textFile
      ? (await import('./markdown-session')).createMarkdownSession(
          {
            initializeDocx: (input) => controller!.initializeDocument(input),
            readDocument: () =>
              controller && !controller.editor.isDestroyed ? controller.editor.getJSON() : null,
          },
          sourceFormat === 'txt' || sourceFormat === 'html'
            ? (await import('./text-format-adapter')).createTextFormatAdapter(sourceFormat)
            : undefined,
        )
      : undefined
    cleanups.push(() => markdown?.dispose())
    let loading = true
    // every change counts from the editor's one change path (host.onChange); the dirty
    // state is heard only until the first change (docs-save-counter.ts)
    const changes = createDocsSaveCounter(
      context,
      () => !disposed && !loading,
      (unsaved) => live.props && (live.props.unsaved = unsaved),
    )
    const reportDirty = (dirty: boolean) => {
      if (!disposed && !loading) untrack(() => changes.report(dirty))
    }
    let readyToken: object | undefined
    const ready = signal()
    const teardown = signal()
    const askShellToSave = (saveAs: boolean) => {
      if (context.request) context.request(saveAs ? 'save-as' : 'save')
      else requestShellSave(saveAs)
    }
    let lastTitle = session.name
    // The editor parses the initial Word file in its worker while it is already shown
    // (docs/spec/docs-format-entry.md). Until that open settles there is nothing to save;
    // a body that cannot be read fails the open (the shell's failure panel) instead of
    // leaving a blank document bound to the file, which could save over it.
    let opening = !!context.file && !textFile
    let openFailure: string | null = null
    let returned = false
    const settleOpen = (failure: string | null) => {
      if (disposed || !opening) return
      opening = false
      if (failure === null) {
        if (newerGladdoc)
          void waitUntilReady().then(
            () => controller?.setStatus(translate(currentLanguage, 'appDocsGladdocNewer')),
            () => {},
          )
        if (isDocsLegacy(sourceFormat) && importedDiagnostics.length)
          void waitUntilReady().then(
            () => reportFormat(importedDiagnostics),
            () => {},
          )
        return
      }
      openFailure = failure
      // before the mount returns, it rejects with the failure itself
      if (!returned) return
      try {
        dispose()
      } catch {
        /* The failure is what the user needs to see. */
      }
      context.onOpenFailed?.(failure)
    }
    /** A save or capture the shell asked for before the file opened, or after it failed. */
    const nothingToSave = () =>
      openFailure !== null || (opening && !disposed)
        ? new EditorNotReadyError(translate(currentLanguage, 'appDocsStillOpening'))
        : undefined
    const host: DocsHost = {
      initialFile:
        context.file && !textFile
          ? {
              path: session.path,
              name: session.name,
              hash: context.file.id,
              bytes: editingBytes!.slice(),
            }
          : null,
      initialOpened: (failure) => settleOpen(failure),
      ready() {
        const token = {}
        readyToken = token
        if (!markdown) loading = false
        reportDirty(controller?.hasUnsavedChanges ?? false)
        ready.emit()
        return () => {
          if (readyToken === token) readyToken = undefined
        }
      },
      onDirty: reportDirty,
      onChange: changes.changed,
      onFontReport(fonts) {
        if (!disposed) context.onFontReport?.(fonts)
      },
      onTitle(title) {
        if (disposed || title === lastTitle) return
        lastTitle = title
        context.onTitle(title)
      },
      requestSave: askShellToSave,
      requestOpen() {
        if (context.request) context.request('open')
        else window.dispatchEvent(new CustomEvent('gladoffice-open-request'))
      },
      requestNew() {
        window.dispatchEvent(
          new CustomEvent('gladoffice-new-request', { detail: { kind: 'docs' } }),
        )
      },
      async openCopy() {
        if (disposed) return
        if (!context.openNew) throw new Error('Opening a derived document is not available.')
        await enqueue(async () => {
          const file = await captureCurrent(true, true)
          if (disposed) return
          context.openNew!({ ...file, id: crypto.randomUUID(), bytes: file.bytes.slice() })
        })
      },
      async exportFile(file) {
        const exported = { ...file, id: crypto.randomUUID(), lastModified: Date.now() }
        return context.exportFile(exported)
      },
      pickComparisonFile: comparison.pick,
      pickImage: common.pickImageData,
      saveImageAs: common.saveImageAs,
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
      // AI tool services docs-core reads from a bound editor
      fetchImage: common.fetchImage,
    }
    await applyBrowserPreferences(common)
    await languageReady
    setLang(currentLanguage)
    applyAiPanelPrefs(await common.getAiPanelPrefs())
    cleanups.push(installScreenTips())
    cleanups.push(installEditState())
    const lockedRead = lockReadMode()
    const props = createComponentProps<BrowserDocsProps>({
      host,
      lang: currentLanguage,
      markdown: markdownFile,
      unsaved: changes.counter.dirty,
      aiAvailable: document.documentElement.dataset.gladofficeAi === 'on',
      agentWriter: undefined,
      onReady: (value) => {
        controller = value
        agent = createDocsAgentMount(value, context)
        if (agent?.writer) props.agentWriter = agent.writer
        lockedRead.ready(value)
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
    const closedError = () => new Error(translate(currentLanguage, 'appDocsClosed'))
    const waitUntilReady = async () => {
      if (disposed) throw closedError()
      if (readyToken) return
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
    const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
      const result = operation.then(work)
      operation = result.catch(() => {})
      return result
    }
    const captures = new Map<string, Capture>()
    cleanups.push(() => captures.clear())
    const digest = digestOnce()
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
          docsFormatOf(file) !== sourceFormat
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
        // the saved file was written by this version
        newerGladdoc = false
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
    // a save past 1 s: "Saving…" on the status bar until it ends (docs/spec/shell.md,
    // Saving shows on the tab); a message set meanwhile stays
    let savingStatus = ''
    const saving = (event: Event) => {
      const status = (event as CustomEvent<{ status?: string }>).detail?.status ?? ''
      const shown = savingStatus
      savingStatus = status
      controller?.setStatus(status || ((previous) => (previous === shown ? '' : previous)))
    }
    window.addEventListener('gladoffice-saving', saving)
    cleanups.push(() => window.removeEventListener('gladoffice-saving', saving))
    /**
     * Save As in another format (docs/spec/docs-format-entry.md): the current document
     * encoded as `target`. Nothing is remembered for adoption: the shell reopens the
     * saved file (or keeps this tab, for a text type written as a copy), and an
     * acknowledgement in another format never relabels this session.
     */
    async function captureAs(
      target: NonNullable<ReturnType<typeof docsFormatForName>>,
      keepAlive?: () => void,
    ) {
      await waitUntilReady()
      if (disposed || !controller) throw closedError()
      await controller.prepareSave()
      if (disposed) throw closedError()
      const owner = controller.doc?.parsed
      const name = savedName(
        session.file ? session.name : (controller.doc?.fileName ?? session.name),
        target,
      )
      // encodeDocsAs reads the body, its settings or the file as it is called, before it
      // awaits: with the counter, at once (snapshot first)
      return changes.capture(
        () =>
          encodeDocsAs(target, {
            title: name.replace(/\.[^.]+$/, ''),
            docx: async () =>
              isDocsFamily(sourceFormat) &&
              session.file &&
              !controller!.hasUnsavedChanges &&
              !encryption
                ? session.file.bytes
                : (await controller!.snapshotSave()()).bytes,
            document: () => controller!.editor.getJSON(),
            styles: () => controller!.ribbonStyles,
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
          }),
        async (encoding) => {
          const encoded = await encoding.catch((error: unknown) => {
            throw localized(error)
          })
          if (disposed) throw closedError()
          reportFormat(encoded.diagnostics)
          const file = await saveAsCapture(
            encoded,
            { id: session.id, name, target },
            {
              encrypt: encryption ? (bytes) => encryption!.encrypt(bytes) : undefined,
              warning: (items) =>
                translate(currentLanguage, 'appDocsFormatWarning', {
                  details: diagnosticDetails(items),
                }),
              unprotected: () =>
                translate(currentLanguage, 'appDocsSavedWithoutPassword', { format: target }),
            },
          )
          if (disposed) throw closedError()
          return file
        },
      )
    }
    async function captureCurrent(
      background = false,
      preserveName = false,
      format?: string,
      keepAlive?: () => void,
    ): Promise<EditorCapture> {
      const notReady = nothingToSave()
      if (notReady) throw notReady
      if (disposed) throw closedError()
      // the folder form of .gladdoc is encoded as .gladdoc; the shell writes the folder
      const target =
        format === undefined
          ? sourceFormat
          : docsFormatForName(`.${format === GLADDOC_FOLDER ? 'gladdoc' : format}`)
      if (!target)
        throw new Error(
          translate(currentLanguage, 'appDocsSaveAsUnsupported', { format: String(format) }),
        )
      if (!background && target !== sourceFormat) return captureAs(target, keepAlive)
      await waitUntilReady()
      if (disposed || !controller) throw closedError()
      if (markdown) {
        // the receipt and the Markdown body read with the counter, at once (snapshot first)
        return changes.capture(
          () => ({ receipt: controller!.captureSaveReceipt(), serializing: markdown.serialize() }),
          async ({ receipt, serializing }) => {
            const capture = await serializing
            if (!capture.ok || !receipt) {
              if (!capture.ok) reportFormat(capture.diagnostics)
              const details = capture.ok
                ? 'not-ready'
                : diagnosticDetails(capture.diagnostics) || capture.reason
              throw new Error(translate(props.lang, 'appDocsFormatSaveUnsupported', { details }))
            }
            reportFormat(capture.diagnostics)
            return background
              ? capture.file
              : remember(capture.file, { receipt, markdownReceipt: capture.receipt })
          },
        )
      }
      await controller.prepareSave()
      if (disposed) throw closedError()
      // A clean OOXML archive is never regenerated, including unknown XML parts; a newer
      // GladOffice's .gladdoc is, so its Save As copy is of this version (gladdoc.md). The
      // document read with the counter, at once (snapshot first)
      const owner = controller.doc?.parsed
      const keep = (file: OfficeFile, kept: Capture) => (background ? file : remember(file, kept))
      const isCurrent = () => !disposed && controller?.doc?.parsed === owner
      // clean or not is decided in the snapshot, after input still being typed in commits;
      // a commit says so at once, whatever the body comparison has not recomputed yet
      const snapshot = (committed: boolean) =>
        !committed && !controller!.hasUnsavedChanges && session.file && !newerGladdoc
          ? { receipt: controller!.captureSaveReceipt()! }
          : { write: controller!.snapshotSave() }
      return changes.capture(snapshot, async (taken) => {
        if (taken.receipt) return keep(session.makeFile(session.file!.bytes), taken)
        const result = await taken.write()
        let bytes = result.bytes
        if (isDocsLegacy(sourceFormat)) {
          const request = { direction: 'export', format: sourceFormat, bytes, isCurrent } as const
          const converted = await convert(request, !background, keepAlive)
          bytes = converted.bytes
          reportFormat(converted.diagnostics)
        }
        // ids carry from the file as it was opened or last saved (docs/spec/gladdoc.md)
        if (sourceFormat === 'gladdoc') {
          const codec = await import('./gladdoc-format')
          try {
            bytes = codec.docxToGladdocBytes(bytes, session.file?.bytes)
          } catch (error) {
            throw localized(error)
          }
        }
        if (encryption) bytes = await encryption.encrypt(bytes)
        if (disposed) throw closedError()
        const name = preserveName || session.file ? session.name : result.name
        return keep(session.makeFile(bytes, name), { receipt: result.receipt })
      })
    }
    // the font embedding (docs/spec/font-embedding.md, 2) for Save As and Document properties
    bindFontEmbedding({
      parsed: () => (disposed ? null : (controller?.doc?.parsed ?? null)),
      chosen: () => controller?.fileCtxRef.current.fontEmbedding ?? null,
      choose: (setting) => controller?.fileCtxRef.current.setFontEmbedding?.(setting),
      async docx() {
        await waitUntilReady()
        if (disposed || !controller) throw closedError()
        return isDocsFamily(sourceFormat) &&
          session.file &&
          !controller.hasUnsavedChanges &&
          !encryption
          ? session.file.bytes
          : (await controller.serializeDocument({ embedFonts: false })).bytes
      },
    })
    cleanups.push(() => bindFontEmbedding(null))
    const handle: EditorHandle = {
      get agent() {
        return agent?.surface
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
      // the workspace control's Undo and Redo (agent-rpc.md), without moving focus out of the dock
      undo() {
        const editor = controller?.editor
        return !disposed && !!editor && !editor.isDestroyed && editor.commands.undo()
      },
      redo() {
        const editor = controller?.editor
        return !disposed && !!editor && !editor.isDestroyed && editor.commands.redo()
      },
      // Version history's Compare with current (version-history.md): Review › Compare, no picker
      compareExtensions: () => [...COMPARE_EXTENSIONS],
      compareWith(file) {
        if (disposed || !controller) return
        comparison.queue({ name: file.name, bytes: file.bytes })
        void controller.compareWithFile()
      },
      // File › Export's PDF, page images, HTML and EPUB for the workspace control
      // (docs/spec/agent-rpc.md); the other formats are Save As conversions
      exportFormats: () => DOCS_EXPORT_FORMATS.map((format) => ({ ...format })),
      async exportAs(format, options) {
        const entry = DOCS_EXPORT_FORMATS.find((candidate) => candidate.id === format)
        if (!entry)
          throw new AgentSurfaceError('unsupported', `A document does not export as ${format}.`)
        const notReady = nothingToSave()
        if (notReady) throw new AgentSurfaceError('stale', notReady.message)
        await waitUntilReady()
        if (disposed || !controller) throw new AgentSurfaceError('disposed', closedError().message)
        // a long document reports each page, which keeps the control's request alive
        const file = await controller.exportFile(
          entry.id,
          (done, total) => options?.onProgress?.({ done, total }),
          options?.settings,
        )
        if (!file)
          throw new AgentSurfaceError(
            'busy',
            'The export did not finish: another export is running, the preview closed or the document changed.',
          )
        return { ...file, id: crypto.randomUUID(), lastModified: Date.now() }
      },
      save(options?: EditorSaveOptions) {
        // answered at once: a capture queued behind the open would only wait for it
        const notReady = nothingToSave()
        if (notReady) return Promise.reject(notReady)
        return enqueue(async () => {
          // a Save As choice is stored in the document before it is encoded
          if (options?.fonts) await storeFontEmbedding(options.fonts)
          const { background, format, onProgress } = options ?? {}
          return captureCurrent(background, false, format, onProgress)
        })
      },
      // Inspect document's Edit… (docs/spec/document-info.md, Editors)
      documentProperties() {
        if (!disposed && controller?.doc) documentProperties.open = true
      },
      fontEmbedding() {
        const embedding = currentFontEmbedding()
        return embedding ? embedding.state() : Promise.reject(nothingToSave() ?? closedError())
      },
      saveFormats() {
        return docsSaveFormats(sourceFormat, {
          macros,
          canExport: (format) => converter.canExport?.(format) ?? true,
        })
      },
      saved: (file, revision) => changes.saved(file, revision, saved),
      setReadOnly: lockedRead.set,
      // the shell's handle call waits for the language's labels as its event does
      setLang: whenLoaded(setLang),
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
        if (disposed) return
        // The frame takes the focus first: an element's focus() alone leaves an unfocused
        // frame without it. Before the editor exists, the opening document's initial focus
        // request then reaches the editor once it is ready (docs/spec/docs-initial-focus.md).
        window.focus()
        // ProseMirror's own focus writes its selection to the page first: a native focus
        // let the page's selection (left in a Picture Format field) replace it, and a
        // selected picture lost its tab after Save As (docs/spec/shell.md, Focus)
        const editor = controller?.editor
        if (editor && !editor.isDestroyed) editor.view.focus()
        else container.querySelector<HTMLElement>('.tiptap')?.focus()
      },
      dispose,
    }
    // a failed open is released by the catch below, which keeps the open error
    if (markdown && context.file) {
      const opened = await markdown.open(sourceFile!)
      if (!opened.ok) {
        reportFormat(opened.diagnostics)
        // a file over the Markdown limits says so (docs/spec/quality.md, Malformed files)
        const codes = opened.diagnostics.map((item) => item.code)
        throw new Error(
          codes.includes(FILE_TOO_LARGE)
            ? translate(props.lang, 'appDocsFileTooLarge', {
                limit: String(MARKUP_LIMITS.maxChars / 1024 / 1024),
              })
            : codes.includes(FILE_TOO_COMPLEX)
              ? translate(props.lang, 'appDocsFileTooComplex')
              : translate(props.lang, 'appDocsFormatOpenUnsupported', {
                  details: diagnosticDetails(opened.diagnostics) || opened.reason,
                }),
        )
      }
      loading = false
      flushSync()
      reportDirty(false)
      reportFormat(opened.diagnostics)
    }
    // the shell reads Save as type once mounted: doc, odt and rtf need the probe's answer
    await converter.ready
    // an open that already failed rejects the mount; a later failure is reported
    if (openFailure !== null) throw new Error(openFailure)
    if (disposed) throw closedError()
    returned = true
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
