// SPDX-License-Identifier: Apache-2.0
// The fonts of a save: their embedding, and those written in another face
// (docs/spec/font-embedding.md, 2 and 10).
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
 * Whether the save goes on: true at once when every font is available here, else the
 * user's answer to the list of fonts that will be replaced.
 */
export async function confirmReplacedFonts(replaced: ReplacedFont[]): Promise<boolean> {
  if (!replaced.length) return true
  // the list was just worked out with this module, so it is loaded already
  const { replacedFontsList } = await import('@gladoffice/fonts/substitution').catch(() => ({
    replacedFontsList: undefined,
  }))
  if (!replacedFontsList) return true
  return askConfirm({
    title: t('saveAs'),
    message: t('fontsReplacedAsk', {
      fonts: replacedFontsList(replaced, t('fontNoticeSimilarFont')),
    }),
    confirm: t('fontsReplacedContinue'),
  })
}

/** An editor's answer to `font-embedding`, checked: only the asking tab's counts. */
export function fontEmbeddingAnswer(tab: Tab, requestId: string, state: unknown): void {
  const request = fontRequests.get(requestId)
  if (request?.tabId === tab.id) request.done(fontEmbedStateFrom(state))
}
