// SPDX-License-Identifier: MIT
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readFamilies } from '../scripts/build-translations.mjs'
import { isFooterCredit } from '../scripts/footer-credit-core.mjs'
import { staleItems } from '../scripts/translation-sources.mjs'
import { loadCatalog, validateDocument } from '../scripts/validate-core.mjs'
import { makeJob, translationFromJob } from '../tools/translations.mjs'
import {
  CREDIT_TEXT,
  creditsIn,
  fillCredits,
  footerBands,
  insertCredits,
} from '../tools/footer-credit.mjs'

const DIR = new URL('../templates/', import.meta.url)
/** the website templates, read one at a time */
function* websites() {
  for (const f of readdirSync(DIR).filter((f) => f.startsWith('website-') && f.endsWith('.json'))) {
    const t = JSON.parse(readFileSync(new URL(f, DIR), 'utf8'))
    if (t.category === 'website') yield t
  }
}

/** a one-page site whose footer stacks a copyright line in a column */
const site = (text = 'Le Petit Four, boulangerie de quartier') => ({
  id: 'website-credit-fixture',
  category: 'website',
  name: 'Fixture',
  lang: 'fr',
  pages: [
    {
      id: 'home',
      elements: [
        {
          id: 'hello',
          type: 'text',
          role: 'title',
          text,
          x: 0,
          y: 0,
          width: 600,
          height: 60,
          fontSize: 48,
          fontFamily: 'Inter',
          color: '#111111',
        },
        {
          id: 'foot',
          type: 'group',
          role: 'section',
          section: 'footer',
          x: 0,
          y: 900,
          width: 1440,
          height: 120,
          autoLayout: { direction: 'column', gap: 8, padding: { t: 40, r: 80, b: 40, l: 80 } },
          layout: { width: 'fill', height: 'hug' },
          children: [
            {
              id: 'legal',
              type: 'text',
              role: 'legal',
              text: '© 2026 Le Petit Four',
              x: 80,
              y: 40,
              width: 400,
              height: 17,
              fontSize: 14,
              fontFamily: 'Inter',
              fontWeight: 300,
              color: '#555555',
              align: 'center',
              lineHeight: 1.2,
            },
          ],
        },
      ],
    },
  ],
})

/** footers with no room for it without moving or resizing what they hold (listed in the spec) */
const NO_ROOM = new Set([
  'website-small-scale-hydrology-symposium-g39808',
  'website-pocket-post-parade-g35382',
  'website-porto-neighbourhood-quay-g4212',
])

describe('footer credit', () => {
  it('every website footer has exactly one credit linking to gladoffice.com', () => {
    const wrong: string[] = []
    let credits = 0
    for (const t of websites())
      for (const { page, band } of footerBands(t)) {
        if (!band || NO_ROOM.has(t.id)) continue
        const found = creditsIn(band)
        credits += found.length
        if (found.length !== 1) wrong.push(`${t.id}/${page.id}: ${found.length}`)
      }
    expect(wrong).toEqual([])
    expect(credits).toBeGreaterThan(8000)
  })

  it('an inserted credit passes the template validator', () => {
    const { text } = insertCredits(JSON.stringify(site(), null, 2), readFamilies())
    const errors = validateDocument(JSON.parse(text), loadCatalog()).errors
    expect(errors.filter((e: string) => e.includes('footer-credit'))).toEqual([])
  })

  it('the credit is never a translation job item or stale', () => {
    const { text } = insertCredits(JSON.stringify(site(), null, 2), readFamilies())
    const template = JSON.parse(text)
    const credit = template.pages[0].elements[1].children.at(-1)
    expect(isFooterCredit(credit)).toBe(true)
    expect(credit).toMatchObject({
      text: CREDIT_TEXT,
      fontSize: 14,
      fontWeight: 300,
      color: '#555555',
      align: 'center',
    })
    expect(makeJob(template, 'fr', 'en')?.items.map((i: { key: string }) => i.key)).toEqual([
      'home/hello',
      'home/legal',
    ])
    expect(staleItems(template, { texts: {}, source: {} }).map((i) => i.key)).toEqual([
      'home/hello',
      'home/legal',
    ])
    // a second run adds nothing
    expect(insertCredits(text, readFamilies()).inserted).toBe(0)
  })

  it('fill writes the delivered phrase into the template and its translations', () => {
    const root = mkdtempSync(join(tmpdir(), 'footer-credit-'))
    try {
      mkdirSync(join(root, 'templates'))
      mkdirSync(join(root, 'translations', 'en'), { recursive: true })
      const { text } = insertCredits(JSON.stringify(site(), null, 2), readFamilies())
      writeFileSync(join(root, 'templates', 'website-credit-fixture.json'), text)
      writeFileSync(
        join(root, 'translations', 'en', 'website-credit-fixture.json'),
        JSON.stringify({
          texts: { 'home/hello': 'The Little Oven' },
          source: { 'home/hello': 'x' },
        }),
      )
      const phrases = { en: CREDIT_TEXT, fr: 'Fait avec GladOffice', ja: 'GladOffice で作成' }
      const out = fillCredits('website-credit-fixture', phrases, readFamilies(), root)
      const credit = JSON.parse(out.text).pages[0].elements[1].children.at(-1)
      expect(credit.text).toBe('Fait avec GladOffice')
      expect(out.translations.en.texts['home/footer-credit']).toBe(CREDIT_TEXT)
      expect(Object.keys(out.translations.en).at(-1)).toBe('source')
      expect(out.translations.en.source['home/footer-credit']).toMatch(/^[0-9a-f]{8}$/)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('a translation job applied again keeps the filled credit', () => {
    const { text } = insertCredits(JSON.stringify(site(), null, 2), readFamilies())
    const template = JSON.parse(text)
    const job = makeJob(template, 'fr', 'en')!
    for (const item of job.items) item.translation = `The ${item.text}`
    const previous = {
      texts: { 'home/footer-credit': CREDIT_TEXT },
      source: { 'home/footer-credit': 'abcd1234' },
    }
    const translation = translationFromJob(job, template, readFamilies(), previous).translation as
      { texts: Record<string, string>; source?: Record<string, string> } | undefined
    expect(translation?.texts['home/footer-credit']).toBe(CREDIT_TEXT)
    expect(translation?.source?.['home/footer-credit']).toBe('abcd1234')
  })
})
