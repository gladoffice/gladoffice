// SPDX-License-Identifier: Apache-2.0
import { PDFDocument } from 'pdf-lib'
import { createLegacyAiBridge } from '@gladoffice/ai-web'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { isLang } from '@gladoffice/i18n'
import type { PdfApi, SavedSignature, SignatureData } from '../shared/ipc'
import { canDrawBrowserText } from './content'
import {
  applySaveRequest,
  cropPagesBytes,
  extractPagesBytes,
  insertBlankPageBytes,
  insertPdfBytes,
  mergePagesBytes,
  mergePdfBytes,
  readStaticFormFills,
  replacePagesBytes,
  setPageSizeBytes,
  splitPagesBytes,
  splitPdfBytes,
} from './save-pdf'

const unsupported = (feature: string): never => {
  throw new Error(`${feature} is unavailable in this browser build.`)
}
const unsubscribe = () => () => {}
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'PDF operation failed.')
export async function createPdfBridge(context: EditorContext) {
  let file = context.file
  if (!file) {
    const doc = await PDFDocument.create()
    doc.addPage([595.28, 841.89])
    doc.setProducer('GladOffice')
    file = {
      id: crypto.randomUUID(),
      name: 'Untitled.pdf',
      bytes: await doc.save(),
      mimeType: 'application/pdf',
      lastModified: Date.now(),
    }
  }
  let current: OfficeFile = { ...file, bytes: file.bytes.slice() }
  const path = `browser:${current.id}/${current.name.replace(/[\\/]/g, '_')}`
  let closeHandler: (() => void) | undefined
  let pendingSave: { resolve: () => void; reject: (e: Error) => void } | undefined
  let serializing = false
  let disposed = false
  const ai = createLegacyAiBridge()
  const onSaveComplete = (event: Event) => {
    const detail = (event as CustomEvent<{ file: OfficeFile; clean: boolean }>).detail
    if (!detail?.file || typeof detail.file.name !== 'string') return
    // Adopt the destination identity/name without overwriting edits made during disk save.
    current = { ...current, id: detail.file.id, name: detail.file.name }
    context.onTitle(current.name)
  }
  if (typeof window !== 'undefined')
    window.addEventListener('gladoffice-save-complete', onSaveComplete)
  const requireCurrent = (candidate: string) => {
    if (candidate !== path) throw new Error('This PDF is not open in this tab.')
  }
  const commit = async (bytes: Uint8Array, notifyEdit = true, persistRecovery = true) => {
    const next = { ...current, bytes: bytes.slice(), lastModified: Date.now() }
    if (persistRecovery) await context.platform.autosave.put(next)
    current = next
    if (notifyEdit) context.onDirty(true)
  }
  const saveGenerated = async (bytes: Uint8Array, name: string, mimeType = 'application/pdf') => {
    const generated = { id: crypto.randomUUID(), name, bytes, mimeType, lastModified: Date.now() }
    const saved = await context.platform.files.save(generated, { saveAs: true })
    return saved.id
  }
  const signatures = () => context.platform.settings.get<SavedSignature[]>('pdf.signatures', [])
  const saveSignatures = async (items: SavedSignature[]) => {
    await context.platform.settings.set('pdf.signatures', items)
    return items
  }
  const rewrite = async (operation: () => Promise<Uint8Array>) => {
    try {
      await commit(await operation())
      return { ok: true as const }
    } catch (error) {
      return { ok: false as const, error: errorText(error) }
    }
  }
  const generated = async (operation: () => Promise<Uint8Array>, name: string) => {
    try {
      return {
        ok: true as const,
        savedPath: await saveGenerated(
          await operation(),
          name.endsWith('.pdf') ? name : `${name}.pdf`,
        ),
      }
    } catch (error) {
      return { ok: false as const, error: errorText(error) }
    }
  }
  const api: PdfApi = {
    consumePending: async () => path,
    readFile: async (candidate) => {
      requireCurrent(candidate)
      return current.bytes.slice().buffer as ArrayBuffer
    },
    save: async (request) => {
      try {
        requireCurrent(request.path)
        if (request.targetPath && request.targetPath !== path)
          return { ok: false, error: 'Use the shell Save As button to choose a destination.' }
        const result = await applySaveRequest(current.bytes, request)
        // Pending renderer edits already emitted dirty; serialization is not a new edit.
        // The shell owns persistence while serializing. A full/denied recovery
        // store must not prevent downloading the only remaining copy of edits.
        // Ordinary renderer autosaves still fail visibly before changing bytes.
        await commit(result.bytes, false, !serializing)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errorText(error) }
      }
    },
    requestRedactionCopy: async () => {
      await context.platform.dialogs.alert(
        'Permanent redaction requires verified content removal and is unavailable in this browser build. No redacted copy was created.',
      )
      return false
    },
    autoRename: async () => ({ renamed: false }),
    isUntitled: async () => !context.file,
    validateTextEdits: async ({ edits }) =>
      edits.map(() => ({
        reason:
          'Rewriting existing PDF text is unavailable in the browser build. You can insert new text, annotate, or fill forms.',
      })),
    listEditFonts: async () => ['arial', 'times', 'courier'],
    canDrawText: canDrawBrowserText,
    listPageImages: async () => unsupported('Editing existing PDF images'),
    listStaticFormFills: async (candidate) => {
      requireCurrent(candidate)
      return readStaticFormFills(current.bytes)
    },
    ocrPage: async () => null,
    pageImagePng: async () => unsupported('Existing-image previews'),
    pagePreviewPng: async () => null,
    extractPages: async (r) => {
      requireCurrent(r.path)
      return generated(() => extractPagesBytes(current.bytes, r.pages), r.suggestedName)
    },
    insertBlankPage: async (r) => {
      requireCurrent(r.path)
      return rewrite(() => insertBlankPageBytes(current.bytes, r.afterPageIndex))
    },
    insertPdf: async (r) => {
      try {
        requireCurrent(r.path)
        const [other] = await context.platform.files.open({ accept: ['.pdf'] })
        if (!other) return { ok: true, canceled: true }
        const result = await insertPdfBytes(current.bytes, other.bytes, r.afterPageIndex)
        await commit(result.merged)
        return { ok: true, insertedCount: result.count }
      } catch (error) {
        return { ok: false, error: errorText(error) }
      }
    },
    splitPdf: async (r) => {
      try {
        requireCurrent(r.path)
        const chunks = await splitPdfBytes(current.bytes, r.chunkSize)
        for (let i = 0; i < chunks.length; i++)
          await saveGenerated(chunks[i]!, `${r.baseName}-${i + 1}.pdf`)
        return { ok: true, savedDir: 'Browser save destinations', count: chunks.length }
      } catch (error) {
        return { ok: false, error: errorText(error) }
      }
    },
    mergePdf: async (r) => {
      try {
        requireCurrent(r.path)
        const others = await context.platform.files.open({ accept: ['.pdf'], multiple: true })
        if (!others.length) return { ok: true, canceled: true }
        const result = await mergePdfBytes(
          current.bytes,
          others.map((f) => f.bytes),
        )
        const savedPath = await saveGenerated(result.merged, r.suggestedName)
        return { ok: true, savedPath, appendedCount: result.appended }
      } catch (error) {
        return { ok: false, error: errorText(error) }
      }
    },
    mergePages: async (r) => {
      requireCurrent(r.path)
      return generated(() => mergePagesBytes(current.bytes, r), r.suggestedName)
    },
    replacePages: async (r) => {
      try {
        requireCurrent(r.path)
        const [other] = await context.platform.files.open({ accept: ['.pdf'] })
        if (!other) return { ok: true, canceled: true }
        const result = await replacePagesBytes(current.bytes, other.bytes, r.pages)
        await commit(result.merged)
        return { ok: true, removed: result.removed, inserted: result.inserted }
      } catch (error) {
        return { ok: false, error: errorText(error) }
      }
    },
    setPageSize: async (r) => {
      requireCurrent(r.path)
      return rewrite(() => setPageSizeBytes(current.bytes, r.width, r.height))
    },
    splitPages: async (r) => {
      requireCurrent(r.path)
      return generated(() => splitPagesBytes(current.bytes, r.perPage), r.suggestedName)
    },
    cropPages: async (r) => {
      requireCurrent(r.path)
      return rewrite(() => cropPagesBytes(current.bytes, r.pages, r.rect))
    },
    exportImages: async (r) => {
      try {
        for (let i = 0; i < r.images.length; i++) {
          const bytes = Uint8Array.from(atob(r.images[i]!), (c) => c.charCodeAt(0))
          await saveGenerated(bytes, `${r.baseName}-${r.pageNumbers[i]}.png`, 'image/png')
        }
        return { ok: true, count: r.images.length, savedDir: 'Browser save destinations' }
      } catch (error) {
        return { ok: false, error: errorText(error) }
      }
    },
    convertOffice: async () => unsupported('PDF-to-office conversion'),
    createDocument: async () => ({
      ok: false,
      error: 'Create a new file using the shell New menu.',
    }),
    imageSearch: async () => ({
      images: [],
      method: 'error',
      error: 'External image search is not configured.',
    }),
    fetchImage: async () => unsupported('Remote image fetching; insert a local image instead'),
    generateImage: async () => ({
      error: 'AI image generation is not available in this browser build.',
    }),
    listSavedSignatures: signatures,
    addSavedSignature: async (data: SignatureData) =>
      saveSignatures(
        [{ id: crypto.randomUUID(), createdAt: Date.now(), data }, ...(await signatures())].slice(
          0,
          20,
        ),
      ),
    removeSavedSignature: async (id) =>
      saveSignatures((await signatures()).filter((item) => item.id !== id)),
    getUsername: async () => 'GladOffice',
    setDirty: (dirty) => context.onDirty(dirty),
    onCloseSaveRequest: (handler) => {
      closeHandler = handler
      return () => {
        if (closeHandler === handler) closeHandler = undefined
      }
    },
    sendCloseSaveResult: (ok) => {
      const pending = pendingSave
      pendingSave = undefined
      if (ok) pending?.resolve()
      else
        pending?.reject(
          new Error('The PDF could not be serialized. Check the editor error before retrying.'),
        )
    },
    onSaveAsRequest: unsubscribe,
    sendSaveAsResult: () => {},
    onSaveAsFlow: unsubscribe,
    onPrintRequest: unsubscribe,
    onFileRenamed: unsubscribe,
    getLanguage: async () => (isLang(context.lang) ? context.lang : 'en'),
    onLanguageChanged: unsubscribe,
    getTheme: async () => context.platform.settings.get('theme', 'system'),
    onThemeChanged: (handler) => {
      const changed = (event: Event) => {
        const theme = (event as CustomEvent<{ theme?: string }>).detail?.theme
        if (theme === 'light' || theme === 'dark' || theme === 'system') handler(theme)
      }
      window.addEventListener('gladoffice-theme-changed', changed)
      const initial = document.documentElement.dataset.theme
      handler(initial === 'light' || initial === 'dark' ? initial : 'system')
      return () => window.removeEventListener('gladoffice-theme-changed', changed)
    },
    getAiPanelPrefs: async () => ({
      side: 'left',
      fontSize: 'default',
      customFontSize: 14,
      spellcheck: true,
      openInNewDocs: false,
    }),
    setAiPanelPrefs: async (patch) => ({
      side: 'left',
      fontSize: 'default',
      customFontSize: 14,
      spellcheck: true,
      openInNewDocs: false,
      ...patch,
    }),
    onAiPanelPrefsChanged: unsubscribe,
    onChromePressed: unsubscribe,
    getAiSettings: ai.getAiSettings,
    gskStatus: async () => ({ loggedIn: false }),
    aiStream: ai.aiStream,
    aiStreamCancel: ai.aiStreamCancel,
    onAiStream: ai.onAiStream,
  }
  return {
    api,
    async serialize(): Promise<OfficeFile> {
      if (disposed) throw new Error('This PDF tab is closed.')
      if (serializing) throw new Error('A PDF save is already running.')
      serializing = true
      try {
        if (closeHandler)
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => {
              pendingSave = undefined
              reject(
                new Error(
                  'The PDF editor did not finish saving. Your pending edits remain in this tab.',
                ),
              )
            }, 60_000)
            pendingSave = {
              resolve: () => {
                clearTimeout(timer)
                resolve()
              },
              reject: (e) => {
                clearTimeout(timer)
                reject(e)
              },
            }
            closeHandler!()
          })
        return { ...current, bytes: current.bytes.slice() }
      } finally {
        serializing = false
      }
    },
    dispose() {
      disposed = true
      if (typeof window !== 'undefined')
        window.removeEventListener('gladoffice-save-complete', onSaveComplete)
      ai.dispose()
      pendingSave?.reject(new Error('The PDF tab closed while saving.'))
      pendingSave = undefined
      closeHandler = undefined
    },
  }
}
