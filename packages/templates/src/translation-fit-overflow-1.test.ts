// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest'
import type { Page } from 'playwright'
import { checkTemplate } from '../tools/translations.mjs'
import { withRenderPage, inlineAssetsForRender } from '../tools/lib/browser.mjs'
import { readFamilies, readTemplate, readTranslation } from '../scripts/build-translations.mjs'
import { detectTemplateLanguage } from '../scripts/detect-lang.mjs'

const ids = [
  'mobile-app-beirut-neon-table-notebook-g4397',
  'mobile-app-tunis-paper-walk-stops-g8002',
  'website-a-small-hill-day-g10727',
  'website-atelier-bouge-kinetic-club-g31142',
  'website-chhat-patang-club-g30481',
  'website-cineclub-azotea-g31526',
  'website-courtyard-measure-notes-g6439',
  'website-guangzhou-steam-bench-g8595',
]

describe('translation fit layout repairs', () => {
  it('overflow batch 1 layout regressions keep source and English text inside their HTML exports', async () => {
    await withRenderPage(async (firstPage: Page) => {
      for (const id of ids) {
        const context = await firstPage.context().browser()!.newContext({ reducedMotion: 'reduce' })
        try {
          const page = await context.newPage()
          await page.goto(firstPage.url())
          await page.waitForFunction(
            () =>
              typeof (window as unknown as { __exportHtml?: unknown }).__exportHtml === 'function',
          )
          const exported = await context.newPage()
          const template = readTemplate(id)
          const lang = detectTemplateLanguage(template, readFamilies())
          const variants = [[lang, { texts: {} }]]
          const english = lang !== 'en' && readTranslation('en', id)
          if (english) variants.push(['en', english])
          for (const [language, translation] of variants) {
            const { remaining } = await checkTemplate(page, template, translation, language, {
              fixSizes: false,
              shots: null,
              inline: inlineAssetsForRender,
              exported,
            })
            expect(remaining, `${id} (${language})`).toEqual([])
          }
        } finally {
          await context.close()
        }
      }
    })
  }, 600_000)
})
