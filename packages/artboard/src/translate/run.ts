// SPDX-License-Identifier: Apache-2.0
// Translate document in the editor (docs/spec/translate-document.md): the open deck or design
// into a copy, or in place as one undo step.
import {
  DocumentChangedError,
  type TranslateHost,
  type TranslateResult,
} from '@gladoffice/ai-web/translate-document'
import { providerTranslator, translateTexts } from '@gladoffice/i18n/translate-texts'
import type { EditorConfig } from '../components/config'
import { aiGenerationNow } from '@gladoffice/platform/ai-mode'
import { estimateMeasurer } from '../keep/fit'
import { loadTextFonts, pretextMeasurer } from '../keep/measure'
import type { editor } from '../store/editorStore.svelte'
import { uid } from '../utils/id'
import { designTexts, writeDesignTexts, type OverflowingText } from './texts'

export async function translateOpenDocument(
  store: typeof editor,
  {
    askAi,
    onCreateDocument,
    onCreatePptx,
  }: Pick<EditorConfig, 'askAi' | 'onCreateDocument' | 'onCreatePptx'>,
  { lang, terms, replace, translate }: Parameters<TranslateHost['run']>[0],
  { signal, onProgress }: Parameters<TranslateHost['run']>[1],
): Promise<TranslateResult> {
  const at = aiGenerationNow()
  const shown = store.doc
  const original = store.documentNow
  const read = designTexts(original)
  const { texts, failed } = await translateTexts(read, {
    lang,
    terms,
    signal,
    onProgress,
    translate: translate ?? providerTranslator((request, signal) => askAi!(request, at, signal)),
  })
  const count = Object.keys(texts).length
  if (!count) return { count, failed }

  const copy = structuredClone(original)
  // the first writing gives the fonts of the language, which the measuring needs loaded
  writeDesignTexts(copy, texts, lang)
  await loadTextFonts(copy.pages)
  const measurer = await pretextMeasurer().catch(() => estimateMeasurer)
  signal.throwIfAborted()
  let boxes: OverflowingText[] = []
  const result = () => ({
    count,
    failed,
    overflow: boxes.map(({ page, text }) => ({ place: 'textBox' as const, page, text })),
  })
  if (replace) {
    if (store.doc !== shown) throw new DocumentChangedError()
    store.mapApart((doc) => (boxes = writeDesignTexts(doc, texts, lang, measurer)))
    return result()
  }
  const translated = structuredClone(original)
  boxes = writeDesignTexts(translated, texts, lang, measurer)
  translated.id = uid()
  translated.name = `${original.name}-${lang}`
  return { ...result(), open: () => (onCreatePptx ?? onCreateDocument)?.(translated) }
}
