// SPDX-License-Identifier: MIT
import { mkdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkTemplate } from '../tools/translations.mjs'
import { inlineAssetsForRender, withRenderPage } from '../tools/lib/browser.mjs'
import { readTemplate, readFamilies } from '../scripts/build-translations.mjs'
import { detectTemplateLanguage } from '../scripts/detect-lang.mjs'

const ids = [
  'website-halka-muslin-tide-g30275',
  'website-hangul-shape-class-g1238',
  'website-harbin-yi-zhan-g12483',
  'website-hartklop-love-meter-hire-g31055',
  'website-haus-schief-vienna-g30887',
  'website-heat-of-ink-g31633',
  'website-heraklion-tavli-clock-club-g14728',
  'website-herbarium-of-stitches-g31938',
  'website-hoian-courtyard-notes-g8606',
  'website-hong-kong-career-workshop-g12345',
  'website-hongkong-family-boxes-g8429',
  'website-hornwool-felt-apprentices-g30616',
  'website-hotay-ikat-cinema-g30587',
  'website-hue-one-small-detour-g12208',
  'website-institute-chance-botany-g30287',
  'website-jaipur-sky-notebook-g8627',
  'website-jamaica-clay-nature-lab-g8297',
  'website-jeju-civic-hall-g30135',
  'website-jeju-weather-dial-club-g8282',
  'website-jeonju-wardrobe-route-g8292',
  'website-junior-patent-desk-g31541',
  'website-kalangu-house-rooftop-g31961',
  'website-kanaas-movement-studio-g31916',
  'website-kanazawa-evening-steps-g6277',
  'website-kingston-seam-letter-g8456',
  'website-kitab-kapda-bindery-g30708',
  'website-kloeppel-kragen-atelier-g31941',
  'website-kontor-quadrat-hamburg-g30671',
  'website-kori-ippai-ice-g30293',
  'website-krapong-daeng-label-studio-g30542',
  'website-kyoto-incense-house-g2264',
  'website-la-nappe-supper-g30468',
  'website-lipo-rule-engine-g31217',
  'website-lisbon-coastal-room-studio-g8301',
  'website-liushui-pour-studio-g30594',
  'website-local1000-berlin-techno-club-events-g20347',
]

describe('repaired website exports', () => {
  it.each(ids)(
    'overflow batch 2 source text fits every export width: %s',
    async (id) => {
      const shots = process.env.GLADOFFICE_FIT_SHOTS ?? null
      if (shots) mkdirSync(shots, { recursive: true })
      await withRenderPage(async (first: import('playwright').Page) => {
        const context = await first
          .context()
          .browser()!
          .newContext({ reducedMotion: 'reduce', deviceScaleFactor: shots ? 0.35 : 1 })
        try {
          const page = await context.newPage()
          await page.goto(first.url())
          await page.waitForFunction(
            () =>
              typeof (window as unknown as { __exportHtml?: unknown }).__exportHtml === 'function',
          )
          const exported = await context.newPage()
          const template = readTemplate(id)
          const result = await checkTemplate(
            page,
            template,
            { texts: {} },
            detectTemplateLanguage(template, readFamilies()),
            {
              fixSizes: false,
              shots,
              inline: inlineAssetsForRender,
              exported,
            },
          )
          expect(
            result.remaining.map(({ key, problem }: { key: string; problem: string }) => ({
              key,
              problem,
            })),
            id,
          ).toEqual([])
        } finally {
          await context.close()
        }
      })
    },
    600_000,
  )
})
