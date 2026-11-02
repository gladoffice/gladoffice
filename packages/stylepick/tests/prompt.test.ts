// SPDX-License-Identifier: Apache-2.0
// Style prompts (docs/spec/stylepick.md 8.1).
import { describe, expect, it } from 'vitest'
import { PROMPT_EN } from '../src/prompt/strings'
import { PROMPT_ZH } from '../src/prompt/strings-zh'
import { composePrompt } from '../src/prompt/style-prompt'
import { promptData } from '../tools/prompts/data'
import { promptPath, stylePrompt, withExamples } from '../src/prompt'
import { staticFiles } from '../tools/engine/build-static'
import { readJson } from '../tools/lib/data'

const prompt = (id: string, purpose: 'template' | 'user' | 'ai', kind = 'deck' as const) =>
  composePrompt(promptData(id, 'en'), PROMPT_EN, { purpose, kind })

describe('style prompts', () => {
  it('give a template maker the palette, real fonts, layouts to vary and the picture pattern', () => {
    const p = prompt('de-stijl', 'template')
    expect(p).toContain('#D3262B')
    expect(p).toContain('Sora 700')
    expect(p).toContain('{subject}')
    expect(p).toContain('Subject:')
    const layouts = promptData('de-stijl', 'en').layouts
    expect(new Set(layouts.map((l) => l.id)).size).toBeGreaterThanOrEqual(3)
    expect(p).toContain('Never use the same layout on two slides in a row')
  })

  it('show only the set an always-light or always-dark style uses', () => {
    expect(prompt('de-stijl', 'template')).not.toContain('Dark pages')
    expect(prompt('ink-wash', 'template')).toContain('Dark pages')
  })

  it('lead with the dark set for a dark-led style, on its own near-black', () => {
    const p = prompt('prof-record-label', 'template')
    expect(p.indexOf('Dark pages')).toBeLessThan(p.indexOf('Light pages'))
    expect(p).toContain('#111111 page ground')
  })

  it('keep the user prompt free of plans and CJK notes, and the AI prompt free of picture prompts', () => {
    const user = prompt('memphis', 'user')
    expect(user).not.toContain('Plan the slides')
    expect(user).not.toContain('For Chinese')
    expect(prompt('memphis', 'ai')).not.toContain('{subject}')
  })

  it('give a user prompt for a kind its opening line and page plan when asked, else nothing changes', () => {
    const data = promptData('memphis', 'en')
    const any = composePrompt(data, PROMPT_EN, { purpose: 'user' })
    // the app's picker passes a kind without `plan`: its prompt stays the style-only one
    expect(composePrompt(data, PROMPT_EN, { purpose: 'user', kind: 'site' })).toBe(any)
    const site = composePrompt(data, PROMPT_EN, { purpose: 'user', kind: 'site', plan: true })
    expect(site).toContain(`Design a website in the ${data.name} style.`)
    expect(site).toContain('The hero as ')
    expect(site).not.toContain('For Chinese')
    expect(site).not.toContain('Subject:')
    expect(site).toContain('## As a light touch')
    const deck = composePrompt(data, PROMPT_EN, { purpose: 'user', kind: 'deck', plan: true })
    expect(deck).toContain('Plan the slides')
    expect(deck).not.toContain('The hero as ')
  })

  it("end a user prompt with the design guide, and add only the chosen kind's block", () => {
    const data = promptData('memphis', 'en')
    const any = composePrompt(data, PROMPT_EN, { purpose: 'user' })
    expect(any).toContain('## How to work')
    expect(any).toContain('## Craft')
    expect(any).toContain("this style's example pictures")
    expect(any).not.toContain('## For a')
    const site = composePrompt(data, PROMPT_EN, { purpose: 'user', kind: 'site', plan: true })
    expect(site).toContain('## For a website')
    expect(site).toContain('320 px')
    expect(site).not.toContain('## For a slide deck')
    const deck = composePrompt(data, PROMPT_EN, { purpose: 'user', kind: 'deck', plan: true })
    expect(deck).toContain('speaker notes')
    expect(deck).not.toContain('## For a website')
    // the guide is about design only: no GladOffice template format
    for (const p of [any, site, deck]) expect(p).not.toMatch(/template|GladOffice|JSON/)
  })

  it("keep the design guide and any one kind's block within about 3.6 KB of English", () => {
    const data = promptData('memphis', 'en')
    const bare = composePrompt(data, { ...PROMPT_EN, guide: undefined }, { purpose: 'user' })
    const common = composePrompt(data, PROMPT_EN, { purpose: 'user' }).length - bare.length
    expect(common).toBeLessThanOrEqual(2500)
    for (const kind of ['deck', 'poster', 'site', 'doc', 'social', 'card'] as const) {
      const g = PROMPT_EN.guide!.kind[kind]
      const block = [g.title, ...g.lines].join('\n').length
      expect(common + block, kind).toBeLessThanOrEqual(3600)
    }
  })

  it('leave the design guide out of template and AI prompts and of untranslated languages', () => {
    expect(prompt('memphis', 'template')).not.toContain('## How to work')
    expect(prompt('memphis', 'ai')).not.toContain('## How to work')
    const zh = composePrompt(promptData('memphis', 'zh'), PROMPT_ZH, { purpose: 'user' })
    expect(zh).not.toContain('## How to work')
  })

  it('end a user prompt with example links when given, in English where a language has no labels', () => {
    const file = { memphis: promptData('memphis', 'en') }
    const examples = [
      { kind: 'page', url: 'https://preview0.gladoffice.com/en/website-x.html' },
      { kind: 'picture', url: 'https://img0.gladoffice.com/memphis--still.webp' },
      { kind: 'preview', url: 'https://thumb0.gladoffice.com/poster-y.webp' },
    ] as const
    const plain = stylePrompt(file, 'memphis', { lang: 'en', purpose: 'user' })
    const linked = stylePrompt(file, 'memphis', {
      lang: 'en',
      purpose: 'user',
      examples: [...examples],
    })
    expect(linked).toContain('## Examples to study')
    expect(linked).toContain('If you can open web links')
    expect(linked).toContain(
      '- A live web page in this style: https://preview0.gladoffice.com/en/website-x.html',
    )
    expect(linked).toBe(withExamples(plain, 'en', examples))
    expect(
      stylePrompt(file, 'memphis', { lang: 'en', purpose: 'template', examples: [...examples] }),
    ).not.toContain('Examples to study')
    const de = stylePrompt(file, 'memphis', {
      lang: 'de',
      purpose: 'user',
      examples: [...examples],
    })
    expect(de).toContain('## Examples to study')
    expect(withExamples(plain, 'en', [])).toBe(plain)
  })

  it('build for every style', () => {
    for (const { id } of readJson<{ id: string }[]>('data/styles.json'))
      expect(prompt(id, 'template').length, id).toBeGreaterThan(1500)
  })

  it('ship as static buckets the entry reads, English plus a note for other languages', () => {
    const files = staticFiles()
    const file = (lang: string) => JSON.parse(files.get(promptPath('ukiyo-e', lang))!)
    const opts = { purpose: 'template', kind: 'poster' } as const
    expect(stylePrompt(file('en'), 'ukiyo-e', { lang: 'en', ...opts })).toBe(
      composePrompt(promptData('ukiyo-e', 'en'), PROMPT_EN, opts),
    )
    expect(promptPath('ukiyo-e', 'de')).toBe(promptPath('ukiyo-e', 'en'))
    expect(stylePrompt(file('de'), 'ukiyo-e', { lang: 'de', ...opts })).toMatch(
      /Answer in the user's language\.\n$/,
    )
    expect(stylePrompt(file('en'), 'no-such-style', { lang: 'en', ...opts })).toBe('')
  })
})
