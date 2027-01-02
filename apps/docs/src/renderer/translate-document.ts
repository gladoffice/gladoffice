// SPDX-License-Identifier: Apache-2.0
// Review › Translate › Translate document… (docs/spec/translate-document.md): the document as it
// is now, translated as a file, opened as a copy or read back in place as one undo step.
import { askProvider } from '@gladoffice/ai-web/ask-provider'
import {
  DocumentChangedError,
  type TranslateHost,
  type TranslateResult,
} from '@gladoffice/ai-web/translate-document'
import { pmDocOptions, pmDocSource } from '@gladoffice/docs-core/editor/convert'
import { TABLE_TRAILING_SKIP } from '@gladoffice/docs-core/editor/extensions'
import { TRACK_IGNORE } from '@gladoffice/docs-core/editor/revisions'
import { officeTexts, writeOfficeTexts } from '@gladoffice/docs-core/office-texts'
import { readSections } from '@gladoffice/docx-engine'
import type { Lang } from '@gladoffice/i18n'
import type { TextsToWrite } from '@gladoffice/i18n/texts-op'
import {
  providerTranslator,
  translateTexts,
  type TranslatableText,
} from '@gladoffice/i18n/translate-texts'
import { aiGenerationNow } from '@gladoffice/platform/ai-mode'
import type { Transaction } from '@tiptap/pm/state'
import { docsMimeType } from '../web/docs-formats'
import { captureDocsStores, equalStoreValue } from './ai/document-stores'
import type { DocumentController } from './document-controller.svelte'
import type { FileActionContext } from './file-actions'
import { fileStem } from './file-export'
import { currentDocGeneration, setFileStores } from './file-load'
import { withModel3d } from './model3d-open'
import { parseDocxOffThread } from './parse-off-thread'
import { sourceOf } from './ai/document-stores'
import { asOneStep } from './settle-elsewhere'

type Document = Pick<DocumentController, 'editor' | 'fileCtxRef' | 'serializeDocument'>
type Ask = (request: { system: string; text: string }, signal?: AbortSignal) => Promise<string>

export async function translateOpenDocument(
  vm: Document,
  lang: Lang,
  choice: Parameters<TranslateHost['run']>[0],
  { signal, onProgress }: Parameters<TranslateHost['run']>[1],
  at = aiGenerationNow(),
  ask: Ask = (request, signal) => askProvider(request, { lang, at, signal }),
): Promise<TranslateResult> {
  const { bytes, name, replaceBy } = await asFile(vm)
  const { texts, controls, labels } = await officeTexts(bytes, 'docx')
  const done = await translateTexts(texts, {
    lang: choice.lang,
    terms: choice.terms,
    signal,
    onProgress,
    translate: choice.translate ?? providerTranslator(ask),
  })
  const count = Object.keys(done.texts).length
  const result = { count, failed: done.failed, controls, labels }
  if (!count) return result
  const translated = await writeOfficeTexts(bytes, 'docx', done.texts, choice.lang)
  signal.throwIfAborted()
  if (!choice.replace)
    return {
      ...result,
      open: () =>
        vm.fileCtxRef.current.host.openNew?.({
          name: `${fileStem(name)}-${choice.lang}.docx`,
          bytes: translated,
          mimeType: docsMimeType('docx'),
        }),
    }
  const tr = await replaceBy(translated)
  signal.throwIfAborted()
  if (!vm.editor.isEditable) throw new DocumentChangedError()
  vm.editor.view.dispatch(tr)
  return result
}

export interface DocumentTexts {
  read(): Promise<readonly TranslatableText[]>
  /** the edit, or why there is none */
  write(given: TextsToWrite): Promise<Transaction | string>
}

/** The assistant's side: it reads the texts and writes its translation. */
export const documentTexts = (vm: Document): DocumentTexts => ({
  read: async () => (await officeTexts((await asFile(vm)).bytes, 'docx')).texts,
  async write({ texts, lang }) {
    try {
      const { bytes, replaceBy } = await asFile(vm)
      return await replaceBy(await writeOfficeTexts(bytes, 'docx', texts, lang))
    } catch (error) {
      return error instanceof DocumentChangedError
        ? 'The document changed meanwhile: read the texts again. Nothing was written.'
        : String((error as Error).message)
    }
  },
})

/** The document as a file, and the edit that puts another file in its place if it is still so. */
async function asFile(vm: Document) {
  const file = () => vm.fileCtxRef.current
  const state = () => ({
    doc: vm.editor.state.doc,
    generation: currentDocGeneration(vm.editor),
    stores: captureDocsStores(file()),
  })
  let read!: ReturnType<typeof state>
  const { bytes, name } = await vm.serializeDocument({
    recovery: true,
    onSnapshot: () => (read = state()),
  })
  const unchanged = () => {
    const now = state()
    return (
      now.doc === read.doc &&
      now.generation === read.generation &&
      equalStoreValue(now.stores, read.stores)
    )
  }
  const replaceBy = async (next: Uint8Array): Promise<Transaction> => {
    const tr = unchanged() && (await asOneStep(file, (draft) => readBack(draft, next)))
    if (!tr || !unchanged()) throw new DocumentChangedError()
    return tr
  }
  return { bytes, name, replaceBy }
}

/** The file as the document's next source: its stores into `file`, its text by the transaction. */
async function readBack(file: FileActionContext, bytes: Uint8Array): Promise<Transaction> {
  const parsed = await parseDocxOffThread(bytes, { owned: true })
  setFileStores(file, parsed)
  file.setSource((file.doc!.sources ??= [sourceOf(file)!]).push(parsed) - 1)
  const { tr, schema } = file.editor!.state
  const next = schema.nodeFromJSON(
    withModel3d(
      parsed,
      pmDocSource(parsed.blocks, readSections(parsed), pmDocOptions(parsed)),
    ).doc(),
  )
  for (const [name, value] of Object.entries(next.attrs)) tr.setDocAttribute(name, value)
  return tr
    .replaceWith(0, tr.doc.content.size, next.content)
    .setMeta(TRACK_IGNORE, true)
    .setMeta(TABLE_TRAILING_SKIP, true)
}
