// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest'
import type { Page } from 'playwright'
import { checkTemplate } from '../tools/translations.mjs'
import { inlineAssetsForRender, withRenderPage } from '../tools/lib/browser.mjs'
import { readFamilies, readTemplate, readTranslation } from '../scripts/build-translations.mjs'
import { detectTemplateLanguage } from '../scripts/detect-lang.mjs'
import type { TemplateTranslation } from '../scripts/translations-core.mjs'

const ids = [
  'website-bonfim-ribbon-wedding-g32065',
  'website-cairo-thread-stories-g30127',
  'website-cocina-98-abuela-desktop-g32272',
  'website-dakna-bark-cloth-jeju-g32109',
  'website-dial-up-dave-pc-rescue-g32273',
  'website-doudou-dino-birthday-g32269',
  'website-drop-031-beadworks-g32266',
  'website-gracia-broken-plate-walks-g32146',
  'website-haifa-frame-without-address-g31046',
  'website-kata-carved-shutters-g32260',
  'website-khung-hoi-an-lettings-g32239',
  'website-kistl-munich-homes-g32757',
  'website-little-gilders-izmir-g32126',
  'website-lotus-canvas-camp-g32372',
  'website-madder-house-rugs-g32169',
  'website-mai-kham-weaving-g32261',
  'website-maidat-al-ma-wal-lawn-amman-g31069',
  'website-mare-funda-field-guide-g32184',
  'website-paai-tiffin-mats-g32492',
  'website-perseid-night-trail-g32033',
  'website-songthaew-step-club-g32233',
  'website-southerly-receipt-forecast-g32132',
  'website-steuerbord-tax-barge-g32231',
  'website-strait-bird-count-g32665',
  'website-sungura-nights-g32002',
  'website-synerco-staff-zone-g32267',
  'website-the-unfinished-novel-g32441',
  'website-ward-water-commons-g30558',
]

describe('translation fit overflow batch 5', () => {
  it.each(ids)(
    'remaining template layouts keep source and direction-changing exports inside every viewport: %s',
    async (id) => {
      await withRenderPage(async (first: Page) => {
        const context = await first.context().browser()!.newContext({ reducedMotion: 'reduce' })
        try {
          const page = await context.newPage()
          await page.goto(first.url())
          await page.waitForFunction(
            () =>
              typeof (window as unknown as { __exportHtml?: unknown }).__exportHtml === 'function',
          )
          const exported = await context.newPage()
          const template = readTemplate(id)
          const language = detectTemplateLanguage(template, readFamilies())
          const variants: [string, TemplateTranslation][] = [[language, { texts: {} }]]
          if (language === 'ar' || language === 'he') {
            variants.push(['en', readTranslation('en', id)!])
          }
          for (const [lang, translation] of variants) {
            const result = await checkTemplate(page, template, translation, lang, {
              fixSizes: false,
              shots: null,
              inline: inlineAssetsForRender,
              exported,
            })
            expect(result.remaining, `${id} (${lang})`).toEqual([])
          }
        } finally {
          await context.close()
        }
      })
    },
    120_000,
  )
})
