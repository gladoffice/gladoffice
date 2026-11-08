// SPDX-License-Identifier: Apache-2.0
// Style prompts (docs/spec/stylepick.md 8.1).
import { describe, expect, it } from 'vitest'
import { LANGS } from '@gladoffice/i18n'
import { BRIEF_LANGS } from '../src/picker/brief'
import { PROMPT_EN } from '../src/prompt/strings'
import { PROMPT_ZH } from '../src/prompt/strings-zh'
import { AI_SKIPPED_CRAFT, composePrompt } from '../src/prompt/style-prompt'
import { faceDownloads, promptData } from '../tools/prompts/data'
import {
  PROMPT_LANGS,
  ownPromptStrings,
  promptPath,
  stylePrompt,
  withExamples,
} from '../src/prompt'
import { staticFiles } from '../tools/engine/build-static'
import { readJson } from '../tools/lib/data'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { formatGoogleFonts, googleFonts, GOOGLE_FONTS_FILE } from '../tools/prompts/google-fonts'
import { ROOT } from '../tools/lib/data'

const prompt = (id: string, purpose: 'template' | 'user' | 'ai', kind = 'deck' as const) =>
  composePrompt(promptData(id, 'en'), PROMPT_EN, { purpose, kind })

describe('style prompts', () => {
  it('all 21 prompt languages use their own frame and the six data languages', async () => {
    expect(PROMPT_LANGS).toEqual(LANGS)
    const files = staticFiles()
    for (const lang of LANGS) {
      const strings = await ownPromptStrings(lang)
      expect(strings, lang).toBeDefined()
      const dataLang = BRIEF_LANGS.find((data) => data === lang) ?? 'en'
      expect(promptPath('memphis', lang)).toBe(promptPath('memphis', dataLang))
      const file = JSON.parse(files.get(promptPath('memphis', lang))!)
      const text = await stylePrompt(file, 'memphis', { lang, purpose: 'user' })
      expect(text, lang).toBe(
        composePrompt(promptData('memphis', dataLang), strings!, { purpose: 'user' }),
      )
      expect(text, lang).not.toContain("Answer in the user's language.")
    }
    // Locale tags were never normalized here; unknown and regional codes keep the fallback.
    for (const lang of ['xx', 'de-XX', 'zh-Hant']) {
      expect(await ownPromptStrings(lang)).toBeUndefined()
      expect(
        await stylePrompt({ memphis: promptData('memphis', 'en') }, 'memphis', {
          lang,
          purpose: 'user',
        }),
      ).toContain("Answer in the user's language.")
    }
  })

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

  it('a user prompt with the full guide carries it in English instead of the translated guide', () => {
    const full = '### 1. Read the brief\n\n- Name the rut.'
    const data = promptData('memphis', 'zh')
    for (const strings of [PROMPT_ZH, { ...PROMPT_ZH, guide: undefined }]) {
      const zh = composePrompt(data, strings, {
        purpose: 'user',
        kind: 'site',
        plan: true,
        fullGuide: full,
      })
      expect(zh).toContain(`## Design guide\n\n${full}\n`)
      expect(zh).not.toContain(`## ${PROMPT_ZH.guide!.process}`)
      expect(zh).not.toContain(`## ${PROMPT_ZH.guide!.craft}`)
      expect(zh).not.toContain(`## ${PROMPT_ZH.guide!.kind.site.title}`)
      // everything else stays in the prompt's language
      expect(zh).toContain(`## ${PROMPT_ZH.look}`)
      expect(zh).toContain(PROMPT_ZH.plan.site(data.layouts.map((l) => l.name)))
    }
    // only a full user prompt takes it
    for (const o of [
      { purpose: 'template' as const },
      { purpose: 'ai' as const },
      { purpose: 'user' as const, length: 'short' as const },
    ])
      expect(composePrompt(data, PROMPT_ZH, { ...o, fullGuide: full })).not.toContain(full)
  })

  it('leave the design guide out of template prompts and of untranslated languages', () => {
    expect(prompt('memphis', 'template')).not.toContain('## How to work')
    const data = promptData('memphis', 'zh')
    const zh = composePrompt(data, PROMPT_ZH, { purpose: 'user' })
    expect(zh).toContain(`## ${PROMPT_ZH.guide!.process}`)
    // a language without its guide, as a new one starts
    const bare = composePrompt(data, { ...PROMPT_ZH, guide: undefined }, { purpose: 'user' })
    expect(bare).not.toContain(`## ${PROMPT_ZH.guide!.process}`)
  })

  it('end an AI prompt with the design guide, without the picture lines or the website block', async () => {
    const ai = prompt('memphis', 'ai')
    expect(ai).toContain('## How to work')
    expect(ai).toContain('## Craft')
    expect(ai).toContain('Drop the usual AI tells')
    expect(ai).not.toContain('- Pictures:')
    expect(ai).not.toContain('If you can attach pictures')
    expect(ai).toContain('## For a slide deck')
    expect(prompt('memphis', 'ai', 'site' as 'deck')).not.toContain('## For a website')
    const none = composePrompt(promptData('memphis', 'en'), PROMPT_EN, { purpose: 'ai' })
    expect(none).toContain('## Craft')
    expect(none).not.toContain('## For a')
    // the skipped lines are the same two in every language
    for (const lang of PROMPT_LANGS) {
      const lines = (await ownPromptStrings(lang))!.guide!.craftLines
      expect(lines, lang).toHaveLength(PROMPT_EN.guide!.craftLines.length)
    }
    expect(AI_SKIPPED_CRAFT.map((i) => PROMPT_EN.guide!.craftLines[i]!.slice(0, 12))).toEqual([
      '- Pictures: ',
      '- If you can',
    ])
  })

  it('end a user prompt with example links when given, in English where a language has no labels', async () => {
    const file = { memphis: promptData('memphis', 'en') }
    const examples = [
      { kind: 'page', url: 'https://preview0.gladoffice.com/en/website-x.html' },
      { kind: 'picture', url: 'https://img0.gladoffice.com/memphis--still.webp' },
      { kind: 'preview', url: 'https://thumb0.gladoffice.com/poster-y.webp' },
    ] as const
    const plain = await stylePrompt(file, 'memphis', { lang: 'en', purpose: 'user' })
    const linked = await stylePrompt(file, 'memphis', {
      lang: 'en',
      purpose: 'user',
      examples: [...examples],
    })
    expect(linked).toContain('## Examples to study')
    expect(linked).toContain('If you can open web links')
    expect(linked).toContain(
      '- A live web page in this style: https://preview0.gladoffice.com/en/website-x.html',
    )
    expect(linked).toBe(await withExamples(plain, 'en', examples))
    expect(
      await stylePrompt(file, 'memphis', {
        lang: 'en',
        purpose: 'template',
        examples: [...examples],
      }),
    ).not.toContain('Examples to study')
    const unknown = await stylePrompt(file, 'memphis', {
      lang: 'xx',
      purpose: 'user',
      examples: [...examples],
    })
    expect(unknown).toContain('## Examples to study')
    expect(await withExamples(plain, 'en', [])).toBe(plain)
  })

  it('give a Fonts section that links the GladOffice fonts, one line per family', async () => {
    const file = { 'pixel-8bit': promptData('pixel-8bit', 'en') }
    const p = await stylePrompt(file, 'pixel-8bit', {
      lang: 'en',
      purpose: 'user',
      fonts: { source: 'gladoffice' },
    })
    const fonts = p.slice(p.indexOf('## Fonts'), p.indexOf('\n\n', p.indexOf('## Fonts')))
    expect(fonts).toContain('- Headings: Press Start 2P')
    expect(fonts).toContain(
      '`<link rel="stylesheet" href="https://font0.gladoffice.com/pressstart2p/font.css">`',
    )
    expect(fonts).toContain("`font-family: 'Press Start 2P', sans-serif;`")
    expect(fonts).toMatch(/never to another named font\.$/)
    // the section sits after Type; without `fonts` there is none
    expect(p.indexOf('## Fonts')).toBeGreaterThan(p.indexOf('## Type'))
    expect(await stylePrompt(file, 'pixel-8bit', { lang: 'en', purpose: 'user' })).not.toContain(
      '## Fonts',
    )
    // another font site, as a local build names it
    expect(
      await stylePrompt(file, 'pixel-8bit', {
        lang: 'en',
        purpose: 'user',
        fonts: { source: 'gladoffice', base: 'http://127.0.0.1:4176/' },
      }),
    ).toContain('href="http://127.0.0.1:4176/pressstart2p/font.css"')
  })

  it('give one Google Fonts link with the weights used, and the GladOffice link for the rest', () => {
    const data = promptData('pixel-8bit', 'en')
    const p = composePrompt(data, PROMPT_EN, { purpose: 'user', fonts: { source: 'google' } })
    expect(p).toContain(
      '`<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Press+Start+2P&family=Inter:wght@400;700&display=swap">`',
    )
    expect(p).toContain("- Body text: `font-family: 'Inter', sans-serif;`")
    expect(p).not.toContain('Not on Google Fonts')
    // a family Google Fonts does not have is linked from the font site, and said so
    const faces = data.fonts.faces!.map((f) =>
      f.roles.includes('body') ? { ...f, google: undefined } : f,
    )
    const mixed = composePrompt({ ...data, fonts: { ...data.fonts, faces } }, PROMPT_EN, {
      purpose: 'user',
      fonts: { source: 'google' },
    })
    expect(mixed).toContain('family=Press+Start+2P&display=swap')
    expect(mixed).toContain('Not on Google Fonts')
    expect(mixed).toContain('https://font0.gladoffice.com/inter/font.css')
    expect(mixed).toMatch(/never to another named font\./)
  })

  it('give each font the zips of the faces it uses, its folder and their relative links', () => {
    const p = composePrompt(promptData('pixel-8bit', 'en'), PROMPT_EN, {
      purpose: 'user',
      fonts: { source: 'download' },
    })
    expect(p).toContain('  Zip: https://font0.gladoffice.com/pressstart2p/pressstart2p-400.zip')
    expect(p).toContain('  Folder: fonts/pressstart2p/')
    expect(p).toContain('`<link rel="stylesheet" href="fonts/pressstart2p/font-400.css">`')
    // Inter's 400 and 700 are one variable face: one zip, and not its italic
    expect(p).toContain('  Zip: https://font0.gladoffice.com/inter/inter-100-900.zip')
    expect(p).toContain('`<link rel="stylesheet" href="fonts/inter/font-100-900.css">`')
    expect(p).not.toContain('italic')
    expect(p).not.toMatch(/\/(pressstart2p|inter)\.zip/)
    expect(p).toContain('keep the licence file')
    expect(p).toMatch(/never to another named font\./)
  })

  it("pick the faces a font's weights need, upright, else the nearest", () => {
    const face = (lo: number, hi = lo, italic = false) => ({ weight: [lo, hi], italic })
    const statics = [face(400), face(400, 400, true), face(700), face(700, 700, true)]
    expect(faceDownloads(statics as never, [400, 700])).toEqual(['400', '700'])
    expect(faceDownloads(statics as never, [400])).toEqual(['400'])
    // a weight the family lacks takes its nearest face
    expect(faceDownloads(statics as never, [500, 900])).toEqual(['400', '700'])
    expect(faceDownloads([face(100, 900), face(100, 900, true)] as never, [400, 700])).toEqual([
      '100-900',
    ])
    // a family with italics only
    expect(faceDownloads([face(400, 400, true)] as never, [400])).toEqual(['400-italic'])
  })

  it("name the CJK faces of a user prompt's own language, and all three elsewhere", async () => {
    const fonts = { source: 'gladoffice' } as const
    const zh = await stylePrompt({ 'ink-wash': promptData('ink-wash', 'zh') }, 'ink-wash', {
      lang: 'zh',
      purpose: 'user',
      fonts,
    })
    const zhFaces = promptData('ink-wash', 'zh').fonts.faces!
    const sc = zhFaces.find((f) => f.roles.includes('zh-body'))!
    expect(zh).toContain(`https://font0.gladoffice.com/${sc.slug}/font.css`)
    expect(zh).toContain(PROMPT_ZH.fonts!.roles['zh-body'])
    expect(zh).not.toContain('Japanese')
    const en = await stylePrompt({ 'ink-wash': promptData('ink-wash', 'en') }, 'ink-wash', {
      lang: 'en',
      purpose: 'user',
      fonts,
    })
    expect(en).not.toContain('Chinese body text')
    const template = await stylePrompt({ 'ink-wash': promptData('ink-wash', 'en') }, 'ink-wash', {
      lang: 'en',
      purpose: 'template',
      fonts,
    })
    for (const r of ['Chinese body text', 'Japanese body text', 'Korean body text'])
      expect(template).toContain(r)
  })

  it('know every prompt font on Google Fonts by its exact name, from the catalogue in the repo', () => {
    const map = googleFonts()
    expect(readFileSync(join(ROOT, GOOGLE_FONTS_FILE), 'utf8')).toBe(formatGoogleFonts(map))
    expect(map['Press Start 2P']).toEqual([400])
    expect(map['Noto Sans SC']).toContain(700)
    for (const { id } of readJson<{ id: string }[]>('data/styles.json'))
      for (const f of promptData(id, 'en').fonts.faces!)
        expect(f.google === undefined, `${id} ${f.family}`).toBe(map[f.family] === null)
  })

  it('build for every style', () => {
    for (const { id } of readJson<{ id: string }[]>('data/styles.json'))
      expect(prompt(id, 'template').length, id).toBeGreaterThan(1500)
  })

  it('ship as static buckets the entry reads, English plus a note for other languages', async () => {
    const files = staticFiles()
    const file = (lang: string) => JSON.parse(files.get(promptPath('ukiyo-e', lang))!)
    const opts = { purpose: 'template', kind: 'poster' } as const
    expect(await stylePrompt(file('en'), 'ukiyo-e', { lang: 'en', ...opts })).toBe(
      composePrompt(promptData('ukiyo-e', 'en'), PROMPT_EN, opts),
    )
    expect(promptPath('ukiyo-e', 'de')).toBe(promptPath('ukiyo-e', 'en'))
    expect(await stylePrompt(file('xx'), 'ukiyo-e', { lang: 'xx', ...opts })).toMatch(
      /Answer in the user's language\.\n$/,
    )
    expect(await stylePrompt(file('en'), 'no-such-style', { lang: 'en', ...opts })).toBe('')
  })
})
