// SPDX-License-Identifier: Apache-2.0
// Content first with a real template (docs/spec/ai.md, Writing it out): each entry's texts
// land together in one of the template's item groups.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { docFromTemplate } from '../utils/factory'
import type { CanvasElement, GroupElement, Page, Template } from '../types'
import { slideRoles, writeContent, type ContentSlide } from './content'
import { halfEmMeasurer, textsOf } from './test-deck'

const TEMPLATES = join(__dirname, '../../../templates/templates')
const load = (id: string) =>
  docFromTemplate(JSON.parse(readFileSync(join(TEMPLATES, `${id}.json`), 'utf8')) as Template)

/** the texts of each item group of the page, in document order */
function itemTexts(page: Page): string[][] {
  const out: string[][] = []
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type !== 'group') continue
      if (el.role === 'item')
        out.push(textsOf({ ...page, elements: [el as GroupElement] }).map((t) => t.text))
      else walk(el.children)
    }
  }
  walk(page.elements)
  return out
}

describe('write_content with a real template', () => {
  it('each entry lands whole in one item group and no sample text stays', () => {
    const template = load('presentation-brisa-santiago-launch-g34038')
    const sample = new Set(template.pages.flatMap((p) => textsOf(p).map((t) => t.text)))
    const pages: ContentSlide[] = [
      {
        role: 'title',
        title: 'Harbor Notes',
        subtitle: 'Offline-first notes for field researchers',
      },
      {
        role: 'content',
        title: 'Key features',
        items: [
          {
            heading: 'Offline sync',
            body: 'Notes save on the device and merge when a signal returns.',
          },
          { heading: 'Voice memos', body: 'Record and read the transcript beside the note.' },
          { heading: 'GPS-tagged notes', body: 'Every note carries where it was taken.' },
        ],
      },
      {
        // priced entries are tiers: a comparison page by the rules (a long title stays the
        // page's, never a card's heading)
        eyebrow: 'Pricing',
        title: 'Simple pricing for solo researchers and field teams',
        items: [
          { heading: 'Solo', price: '$6 / month', body: 'For one researcher.' },
          { heading: 'Team', price: '$10 per user / month', body: 'For labs and survey teams.' },
        ],
      },
      { role: 'closing', title: 'Join the beta', body: 'harbornotes.example' },
    ]
    const result = writeContent(pages, slideRoles(pages), template, template, halfEmMeasurer)
    for (const [index, slide] of pages.entries()) {
      if (!slide.items) continue
      const page = result.pages[index]!
      const groups = itemTexts(page)
      for (const entry of slide.items) {
        const values = Object.values(entry)
        const holder = groups.find((texts) => texts.includes(entry.heading!))
        expect(groups.flat()).not.toContain(slide.title)
        expect(holder, `${entry.heading} has an item group`).toBeDefined()
        for (const value of values)
          expect(holder!.join('\n'), `${entry.heading}: ${value}`).toContain(value)
      }
    }
    for (const page of result.pages)
      for (const t of textsOf(page))
        expect(sample.has(t.text) && t.text.length > 3 ? t.text : '', 'sample text left').toBe('')
  })
})
