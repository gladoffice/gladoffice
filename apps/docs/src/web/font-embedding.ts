// SPDX-License-Identifier: Apache-2.0
/**
 * The open document's font embedding (docs/spec/font-embedding.md, sections 1 and 2) for
 * the Save As row (`EditorHandle.fontEmbedding`), File › Document properties and the save
 * that carries a Save As choice. This module holds only the binding the mount makes; the
 * reading, the list and the writer load on use (`../renderer/font-embed-save`).
 */
import type { ParsedDocFull } from '@gladoffice/docx-engine'
import type { TFunc } from '@gladoffice/docs-core/i18n/locale'
import { platform } from '@gladoffice/platform'
import {
  sameFontEmbedSetting,
  type FontEmbedSetting,
  type FontEmbedState,
} from '@gladoffice/platform/font-embed'

/** What the mounted editor gives: its document, the session's choice and its bytes. */
export interface FontEmbeddingHost {
  /** the open document, or null before one opened */
  parsed(): ParsedDocFull | null
  /** the setting chosen in this session; null = the file's own */
  chosen(): FontEmbedSetting | null
  /** store a setting in the document: it is then unsaved (not an undo step) */
  choose(setting: FontEmbedSetting): void
  /** the document as it would save, before its fonts are embedded */
  docx(): Promise<Uint8Array>
}

export interface DocsFontEmbedding {
  state(): Promise<FontEmbedState>
  set(setting: FontEmbedSetting): void
}

let host: FontEmbeddingHost | null = null
/** the setting each document was last shown with, so an unchanged OK stores nothing */
const shown = new WeakMap<ParsedDocFull, FontEmbedSetting>()

/** The mount binds its document here, and unbinds it (null) when it closes. */
export function bindFontEmbedding(next: FontEmbeddingHost | null): void {
  host = next
}

/** The open document's embedding: its list and setting, and a setter; null without one. */
export function currentFontEmbedding(): DocsFontEmbedding | null {
  const bound = host
  const parsed = bound?.parsed()
  if (!bound || !parsed) return null
  return {
    async state() {
      const docx = await bound.docx()
      const { docsFontEmbedState } = await import('../renderer/font-embed-save')
      const state = await docsFontEmbedState(docx, parsed, bound.chosen())
      shown.set(parsed, state.setting)
      return state
    },
    set(setting) {
      if (bound.parsed() !== parsed) return
      const current = bound.chosen() ?? shown.get(parsed)
      if (current && sameFontEmbedSetting(current, setting)) return
      bound.choose({ ...setting, families: setting.families && [...setting.families] })
    },
  }
}

/**
 * Whether the user's export goes on: true at once when every font is available here, else
 * the answer to the list of fonts that will be replaced (font-embedding.md, 10).
 */
export function confirmReplacedFonts(t: TFunc, format: string): Promise<boolean> {
  // a second click while the question is open joins it rather than asking twice
  asking ??= askReplacedFonts(t, format).finally(() => (asking = null))
  return asking
}
let asking: Promise<boolean> | null = null

async function askReplacedFonts(t: TFunc, format: string): Promise<boolean> {
  let fonts: string
  let families: string[]
  try {
    const embedding = currentFontEmbedding()
    if (!embedding) return true
    const [{ rows }, { replacedFonts, replacedFontsList }] = await Promise.all([
      embedding.state(),
      import('@gladoffice/fonts/substitution'),
    ])
    // the PDF writer needs each font's bytes, so a device font it cannot read is replaced too
    const replaced = replacedFonts(rows, { unreadable: format === 'pdf' })
    fonts = replacedFontsList(replaced, t('appFontsSimilar'))
    families = replaced.map((font) => font.family)
  } catch {
    // a failing check never stops the export it only warns about
    return true
  }
  return (
    !fonts ||
    platform.dialogs.confirm(t('appFontsReplacedAsk', { fonts }), {
      title: t('appExport'),
      confirm: t('appFontsReplacedContinue'),
      fonts: families,
    })
  )
}

/**
 * A Save As choice (`EditorSaveOptions.fonts`), stored before the document is encoded:
 * one equal to the setting in force changes nothing, so the file can save as it was.
 */
export async function storeFontEmbedding(setting: FontEmbedSetting): Promise<void> {
  const bound = host
  const parsed = bound?.parsed()
  if (!bound || !parsed) return
  const { openedFontEmbedding } = await import('../renderer/font-embed-save')
  const current = bound.chosen() ?? openedFontEmbedding(parsed).setting
  if (bound.parsed() === parsed && !sameFontEmbedSetting(current, setting))
    bound.choose({ ...setting, families: setting.families && [...setting.families] })
}
