// SPDX-License-Identifier: Apache-2.0
// Style prompts (docs/spec/stylepick.md 8.1).
import { describe, expect, it } from 'vitest'
import { LANGS } from '@gladoffice/i18n'
import { PROMPT_EN } from '../src/prompt/strings'
import { PROMPT_ZH } from '../src/prompt/strings-zh'
import { composePrompt } from '../src/prompt/style-prompt'
import { faceDownloads, promptData } from '../tools/prompts/data'
import {
  fieldsPath,
  neverSentencesPath,
  PROMPT_LANGS,
  ownPromptStrings,
  promptPath,
  stylePrompt,
  withExamples,
  withGuide,
} from '../src/prompt'
import { staticFiles } from '../tools/engine/build-static'
import { readJson } from '../tools/lib/data'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { formatGoogleFonts, googleFonts, GOOGLE_FONTS_FILE } from '../tools/prompts/google-fonts'
import { ROOT } from '../tools/lib/data'
import type { DataLang } from '../src/core/i18n'

const prompt = (id: string, purpose: 'template' | 'user' | 'ai', kind = 'deck' as const) =>
  composePrompt(promptData(id, 'en'), PROMPT_EN, { purpose, kind })

describe('style prompts', () => {
  it('all 21 prompt languages use their own frame and their own data', async () => {
    expect(PROMPT_LANGS).toEqual(LANGS)
    const files = staticFiles()
    for (const lang of LANGS) {
      const strings = await ownPromptStrings(lang)
      expect(strings, lang).toBeDefined()
      expect(promptPath('memphis', lang)).toContain(`/prompt/${lang}/`)
      const file = JSON.parse(files.get(promptPath('memphis', lang))!)
      // the numeric prompt fields ship once, in their own buckets (8.1, Prompt fields)
      const fields = JSON.parse(files.get(fieldsPath('memphis'))!)
      // and so do the never lists' sentences, per language (8.1, Final check)
      const never = JSON.parse(files.get(neverSentencesPath('memphis', lang))!)
      file.memphis = { ...file.memphis, ...fields.memphis, never: never.memphis }
      const text = await stylePrompt(file, 'memphis', { lang, purpose: 'user' })
      expect(text, lang).toBe(
        composePrompt(
          promptData('memphis', lang as DataLang | 'zh-TW'),
          // a language without its own check words uses the English ones
          { ...strings!, check: strings!.check ?? PROMPT_EN.check },
          { purpose: 'user' },
        ),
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

  it('end a full user prompt with the given design guide, in English, after everything else', async () => {
    const guide = { title: 'Design guide', text: '### 1. Read the brief\n\n- Name the rut.' }
    const section = `## Design guide\n\n${guide.text}\n`
    const file = { memphis: promptData('memphis', 'zh') }
    const examples = [
      { kind: 'page', url: 'https://preview0.gladoffice.com/zh/website-x.html' },
    ] as const
    const o = { lang: 'zh', purpose: 'user' as const, kind: 'site' as const, plan: true }
    const plain = await stylePrompt(file, 'memphis', { ...o, examples: [...examples] })
    const zh = await stylePrompt(file, 'memphis', { ...o, examples: [...examples], guide })
    // the guide's own review request replaces the check list's look-and-fix line (8.1, Final check)
    expect(zh).toBe(`${plain.replace(`\n${PROMPT_ZH.check!.preview}\n`, '\n')}\n${section}`)
    expect(zh).toBe(withGuide(plain, guide))
    // everything else stays in the prompt's language
    expect(zh).toContain(`## ${PROMPT_ZH.look}`)
    expect(zh).toContain(PROMPT_ZH.plan.site(file.memphis.layouts.map((l) => l.name)))
    // only a full user prompt takes it; a picture prompt is one paragraph
    for (const p of ['template', 'ai'] as const)
      expect(await stylePrompt(file, 'memphis', { lang: 'zh', purpose: p, guide })).not.toContain(
        section,
      )
    const short = { ...o, length: 'short' as const, guide }
    expect(await stylePrompt(file, 'memphis', short)).not.toContain(section)
    const picture = await stylePrompt(file, 'memphis', { ...o, kind: 'picture', guide })
    expect(picture).not.toContain(section)
    expect(withGuide(picture, guide)).toBe(picture)
  })

  it('carry no design guide without one: user, template and AI prompts alike', () => {
    const data = promptData('memphis', 'en')
    for (const purpose of ['user', 'template', 'ai'] as const)
      for (const kind of [undefined, 'deck', 'site'] as const) {
        const p = composePrompt(data, PROMPT_EN, { purpose, kind, plan: true })
        expect(p, `${purpose} ${kind}`).not.toMatch(/## (How to work|Craft|For a )/)
        expect(p, `${purpose} ${kind}`).not.toContain('Drop the usual AI tells')
      }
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
    // the numeric prompt fields ship once, in their own buckets, as `createPrompts` merges them
    const fields = JSON.parse(files.get(fieldsPath('ukiyo-e'))!)
    const file = (lang: string) => {
      const bucket = JSON.parse(files.get(promptPath('ukiyo-e', lang))!)
      const never = JSON.parse(files.get(neverSentencesPath('ukiyo-e', lang))!)
      bucket['ukiyo-e'] = { ...bucket['ukiyo-e'], ...fields['ukiyo-e'], never: never['ukiyo-e'] }
      return bucket
    }
    const opts = { purpose: 'template', kind: 'poster' } as const
    expect(await stylePrompt(file('en'), 'ukiyo-e', { lang: 'en', ...opts })).toBe(
      composePrompt(promptData('ukiyo-e', 'en'), PROMPT_EN, opts),
    )
    expect(promptPath('ukiyo-e', 'de')).toBe(promptPath('ukiyo-e', 'en').replace('/en/', '/de/'))
    expect(promptPath('ukiyo-e', 'xx')).toBe(promptPath('ukiyo-e', 'en'))
    expect(await stylePrompt(file('xx'), 'ukiyo-e', { lang: 'xx', ...opts })).toMatch(
      /Answer in the user's language\.\n$/,
    )
    expect(await stylePrompt(file('en'), 'no-such-style', { lang: 'en', ...opts })).toBe('')
  })
})
