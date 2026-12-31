// SPDX-License-Identifier: Apache-2.0
// What a tab's editor says about its document's fonts, for Save As and exports: their
// embedding, and those shown or written in another face (docs/spec/font-embedding.md, 2 and 10).
import type { FontEmbedState, ReplacedFont } from '@gladoffice/platform/font-embed'
import { fontEmbedStateFrom } from '../../save-intent'
import { askConfirm } from '../dialogs.svelte'
import { t } from '../../i18n/runtime.svelte'
import type { Tab } from './state.svelte'

/** the open font embedding requests (`font-embedding`), by request id */
const fontRequests = new Map<string, { tabId: string; done(state?: FontEmbedState): void }>()

/**
 * The tab's fonts and their embedding, for Save As's Embed fonts row
 * (docs/spec/font-embedding.md, 2): undefined when the editor has none, gives a malformed
 * answer or none within 30 s.
 */
export function askFontEmbedding(tab: Tab): Promise<FontEmbedState | undefined> {
  if (!tab.mounted || !tab.channel || tab.closed) return Promise.resolve(undefined)
  const requestId = crypto.randomUUID()
  return new Promise((resolve) => {
    const done = (state?: FontEmbedState) => {
      clearTimeout(timer)
      fontRequests.delete(requestId)
      resolve(state)
    }
    const timer = setTimeout(done, 30_000)
    fontRequests.set(requestId, { tabId: tab.id, done })
    tab.send({ type: 'font-embedding', requestId })
  })
}

/** An editor's answer to `font-embedding`, checked: only the asking tab's counts. */
export function fontEmbeddingAnswer(tab: Tab, requestId: string, state: unknown): void {
  const request = fontRequests.get(requestId)
  if (request?.tabId === tab.id) request.done(fontEmbedStateFrom(state))
}

/**
 * The tab's fonts that writing `format` draws in another face (docs/spec/font-embedding.md,
 * 10): none for a format that keeps font names, when the editor gives no font list, or when
 * the check fails, which never blocks a save. `read`: the list, perhaps already asked for.
 */
export async function replacedFontsOf(
  tab: Tab,
  format: string | undefined,
  read: () => Promise<FontEmbedState | undefined> = () => askFontEmbedding(tab),
): Promise<ReplacedFont[]> {
  try {
    const { drawsText, replacedFonts } = await import('@gladoffice/fonts/substitution')
    if (!drawsText(format)) return []
    const rows = (await read())?.rows ?? []
    // Docs and Sheets PDFs write real text and need the font's bytes; the artboard editors
    // draw a font they cannot read into the page picture instead (fonts.md, Exports)
    const unreadable = format === 'pdf' && (tab.kind === 'docs' || tab.kind === 'sheets')
    return replacedFonts(rows, { unreadable })
  } catch {
    return []
  }
}

/**
 * Whether a save or export that replaces `fonts` goes on: true at once when the user agreed to
 * them all before in this open document (docs/spec/font-embedding.md, 10), else the answer.
 */
export async function replacedFontsAgreed(
  tab: Tab,
  fonts: string[],
  question: Parameters<typeof askConfirm>[0],
): Promise<boolean> {
  const families = fonts.map((family) => family.toLowerCase())
  if (families.every((family) => tab.fontsAgreed.has(family))) return true
  if (!(await askConfirm(question))) return false
  for (const family of families) tab.fontsAgreed.add(family)
  return true
}

/** Whether the save goes on: true at once when every font is available here. */
async function confirmReplacedFonts(tab: Tab, replaced: ReplacedFont[]): Promise<boolean> {
  if (!replaced.length) return true
  // the list was just worked out with this module, so it is loaded already
  const { replacedFontsList } = await import('@gladoffice/fonts/substitution').catch(() => ({
    replacedFontsList: undefined,
  }))
  if (!replacedFontsList) return true
  const families = replaced.map((font) => font.family)
  return replacedFontsAgreed(tab, families, {
    title: t('saveAs'),
    message: t('fontsReplacedAsk', {
      fonts: replacedFontsList(replaced, t('fontNoticeSimilarFont')),
    }),
    confirm: t('fontsReplacedContinue'),
  })
}

/**
 * The user's Save As names the fonts drawn here in another face before anything is written
 * (docs/spec/font-embedding.md, 10). The PDF editor's plain Save asks too, as it is how a PDF
 * is usually written.
 */
export async function fontsAgreed(
  tab: Tab,
  format: string | undefined,
  saveAs: boolean,
  read: () => Promise<FontEmbedState | undefined>,
): Promise<boolean> {
  if (!saveAs && tab.kind !== 'pdf') return true
  return confirmReplacedFonts(tab, await replacedFontsOf(tab, format, read))
}

/**
 * The sentence beside "Saved" that names the fonts the document still uses and this device lacks,
 * with the face drawn instead where the editor knows it (docs/spec/fonts.md, Font substitution
 * notice); undefined when there are none. `read`: the list, perhaps already asked for.
 */
export async function missingFontsNotice(
  tab: Tab,
  read: () => Promise<FontEmbedState | undefined> = () => askFontEmbedding(tab),
): Promise<string | undefined> {
  // found when the file opened: without one the editor is not asked
  const drawn = tab.fontReport?.filter((font) => !font.sameWidths) ?? []
  if (!drawn.length) return undefined
  const rows = (await read())?.rows ?? []
  const lacking = new Set(
    rows
      .filter((row) => row.status === 'missing' || row.status === 'metric-only')
      .map((row) => row.family.toLowerCase()),
  )
  const fonts = drawn
    .filter((font) => lacking.has(font.family.toLowerCase()))
    .map(({ family, face }) => (face ? `${family} → ${face}` : family))
  return fonts.length ? t('missingFontsShown', { fonts: fonts.join(', ') }) : undefined
}

// what keeps the font's name in the file: of the others the user was asked before
// (confirmReplacedFonts, or the editor's own export), and plain text has no fonts
const KEEPS_NAMES = /\.(?:do[ct][xm]?|odt|rtf|gladdoc|pp[ts][xm]?|pot[xm]|odp|glad)$/i

/** Whether the notice of a file of this name names the missing fonts. */
export const tellsMissingFonts = (tab: Tab, name: string): boolean =>
  (tab.kind === 'docs' || tab.kind === 'slides') && KEEPS_NAMES.test(name)
