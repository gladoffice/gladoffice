// SPDX-License-Identifier: Apache-2.0
/**
 * Docs and the shared font system (docs/spec/fonts.md, Docs; docs-font-group-ui.md):
 * which document fonts are GladOffice fonts Docs draws, loading them, the document's own
 * font names, and the picker's strings through the Docs dictionaries.
 */
import type { Editor } from '@tiptap/core'
import type { Fragment, Slice } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { format, type Params } from '@gladoffice/i18n'
import {
  HOSTED,
  MATH_FAMILY,
  cachedDeviceFamilies,
  ensureFont,
  fontInfo,
  supportsCjk,
} from '@gladoffice/fonts'
import type { ListNumberingStorage } from '@gladoffice/docs-core/editor/extensions'
import { fontFamiliesFor, isEastAsianFontName } from '@gladoffice/docs-core/font-list'
import type { StringKey, TFunc } from '@gladoffice/docs-core/i18n/locale'
import {
  hasCalibratedAlias,
  hostedFontFallback,
  isFontAvailable,
} from '@gladoffice/docs-core/line-metrics'
import type { Lang } from '@gladoffice/i18n'

const BY_NAME = new Map(Object.keys(HOSTED).map((family) => [family.toLowerCase(), family]))

/** The GladOffice family of this name (CSS matches names in any case), or null. */
export function hostedFamily(name: string): string | null {
  return BY_NAME.get(name.trim().toLowerCase()) ?? null
}

/**
 * The GladOffice family Docs draws for a font name, or null: not a GladOffice font, or a
 * family Docs draws with a calibrated stand-in.
 */
export function gladofficeFamily(name: string): string | null {
  const family = hostedFamily(name)
  return family && !hasCalibratedAlias(family) ? family : null
}

/**
 * Whether Docs lets a GladOffice family load (the shared picker's `loads`): not a family
 * drawn with a calibrated stand-in. Drawing only: the name's availability is measured
 * here, before its faces are declared, so its chain and line height stay as they were.
 */
export function gladofficeFontLoads(name: string): boolean {
  if (!gladofficeFamily(name)) return false
  isFontAvailable(name)
  return true
}

/**
 * Declare the GladOffice fonts named by the document or needed as fallbacks.
 * The browser fetches their files as text needs them, then redraws, and
 * pagination re-measures once they have loaded.
 */
export function loadGladOfficeFonts(names: Iterable<string>): void {
  for (const name of names) {
    if (gladofficeFontLoads(name)) {
      void ensureFont(gladofficeFamily(name)!)
    } else {
      const fallback = hostedFontFallback(name)
      if (fallback && !isFontAvailable(name)) void ensureFont(fallback)
    }
  }
}

/** Does `content` hold an equation: an inline formula or a display equation? */
function holdsEquation(content: Fragment): boolean {
  let found = false
  content.descendants((node) => {
    if (found) return false
    found =
      node.type.name === 'docInlineMath' ||
      (node.type.name === 'docProtected' && !!node.attrs.formulaDisplay)
    return !found
  })
  return found
}

/**
 * Declare the math font once the document holds an equation (docs/spec/fonts.md, The math
 * font): now, or when a step adds one (open, insert, paste, AI edits, undo). Only the
 * content a step inserts is read, and nothing once it is declared. Returns a stop.
 */
export function watchEquations(editor: Editor): () => void {
  const stop = () => editor.off('transaction', check)
  const found = () => {
    stop()
    void ensureFont(MATH_FAMILY)
  }
  function check({ transaction }: { transaction: Transaction }) {
    if (!transaction.docChanged) return
    for (const step of transaction.steps) {
      const slice = (step as { slice?: Slice }).slice
      if (slice && holdsEquation(slice.content)) return found()
    }
  }
  if (holdsEquation(editor.state.doc.content)) found()
  else editor.on('transaction', check)
  return stop
}

/** A choice for both slots: an East Asian name, or a GladOffice font for Chinese, Japanese or Korean. */
export function isEastAsianChoice(name: string): boolean {
  if (isEastAsianFontName(name)) return true
  const family = gladofficeFamily(name)
  const info = family ? fontInfo(family) : undefined
  return !!info && supportsCjk(info)
}

/** Every font name the open document uses: its runs, its styles and its defaults. */
export function documentFonts(editor: Editor): string[] {
  const names = new Set<string>()
  const add = (name: unknown) => {
    if (typeof name === 'string' && name.trim()) names.add(name)
  }
  editor.state.doc.descendants((node) => {
    for (const mark of node.marks) {
      if (mark.type.name !== 'docTextStyle') continue
      for (const key of ['fontAscii', 'font', 'eastAsiaFont', 'csFont']) add(mark.attrs[key])
    }
  })
  const storage = editor.storage.listNumbering as ListNumberingStorage | undefined
  add(storage?.docDefaults?.asciiFont)
  add(storage?.docDefaults?.eastAsiaFont)
  for (const style of storage?.styles?.values() ?? []) add(style.display?.font)
  return [...names]
}

/**
 * The names the ribbon's font box completes from, known at once: the common Office
 * families of the UI language, the device fonts an earlier enumeration found, the
 * GladOffice fonts and the document's own.
 */
export function fontCandidates(lang: Lang, documentFamilies: readonly string[]): string[] {
  const seen = new Set<string>()
  return [
    ...fontFamiliesFor(lang),
    ...cachedDeviceFamilies(),
    ...Object.keys(HOSTED).filter((family) => !HOSTED[family]!.math),
    ...documentFamilies,
  ].filter((name) => {
    const key = name.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** The shared picker's English strings (FONT_PICKER_STRINGS) as Docs keys. */
const PICKER_KEYS: Readonly<Record<string, StringKey>> = {
  'On this device': 'fontPickerOnDevice',
  'GladOffice fonts': 'fontPickerGladOffice',
  'In this document': 'fontPickerInDocument',
  'Show all fonts on this device': 'fontPickerShowAll',
  'Not available on this device': 'fontPickerUnavailable',
  'Search {count} fonts…': 'fontPickerSearch',
  'No fonts match': 'fontPickerNoMatch',
  'Font family': 'ribbonFontFamilyTip',
}

/** The picker's translate function over Docs' dictionaries (Design's filters stay English: Docs shows none). */
export function pickerTranslator(t: TFunc): (source: string, params?: Params) => string {
  return (source, params) => {
    const key = PICKER_KEYS[source]
    return key ? t(key, params) : format(source, params)
  }
}
