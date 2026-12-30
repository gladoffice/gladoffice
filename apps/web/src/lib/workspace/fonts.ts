// SPDX-License-Identifier: Apache-2.0
// What a tab's editor says about its document's fonts, for Save As and exports.
import type { FontEmbedState } from '@gladoffice/platform/font-embed'
import { fontEmbedStateFrom } from '../../save-intent'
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
 * The sentence beside "Saved" that names the fonts the document still uses and this device lacks,
 * with the face drawn instead where the editor knows it (docs/spec/fonts.md, Font substitution
 * notice); undefined when there are none. `asked`: the answer the type chooser waited for.
 */
export async function missingFontsNotice(
  tab: Tab,
  asked?: Promise<FontEmbedState | undefined>,
): Promise<string | undefined> {
  // found when the file opened: without one the editor is not asked
  const drawn = tab.fontReport?.filter((font) => !font.sameWidths) ?? []
  if (!drawn.length) return undefined
  const rows = (await (asked ?? askFontEmbedding(tab)))?.rows ?? []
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

// plain text has no fonts, and the editors' own notices of the other formats name them already
const NOT_TOLD = {
  docs: /\.(?:txt|md|markdown|pdf)$/i,
  slides: /\.(?:svg|html?)$|-(?:svg|html|astro)\.zip$/i,
}

/** Whether the notice of a file of this name names the missing fonts. */
export const tellsMissingFonts = (tab: Tab, name: string): boolean =>
  (tab.kind === 'docs' || tab.kind === 'slides') && !NOT_TOLD[tab.kind].test(name)
