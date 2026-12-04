// SPDX-License-Identifier: Apache-2.0
// Prompt fields and the final check (docs/spec/stylepick.md 8.1, Prompt fields and the final check).
import { describe, expect, it } from 'vitest'
import {
  complete,
  createPrompts,
  fieldsPath,
  promptPath,
  stylePrompt,
  withGuide,
} from '../src/prompt'
import { PROMPT_EN } from '../src/prompt/strings'
import { composePrompt, type StylePromptData } from '../src/prompt/style-prompt'
import { PROMPT_FR } from '../src/prompt/strings-fr'
import { PROMPT_JA } from '../src/prompt/strings-ja'
import { staticFiles } from '../tools/engine/build-static'
import { readJson } from '../tools/lib/data'
import { promptData } from '../tools/prompts/data'
import { checkFields, FIELDS_FILE } from '../tools/prompts/fields'
import { toolPrompt } from '../tools/prompts/style-prompt'

const SEEDED = [
  'art-deco',
  'bauhaus',
  'crayon-book',
  'glassmorphism',
  'ink-wash',
  'memphis',
  'neo-brutalism',
  'pixel-8bit',
  'prof-record-label',
  'swiss',
]
const IDS = new Set(readJson<{ id: string }[]>('data/styles.json').map((s) => s.id))
const TITLE = '## Before you finish, check\n'
const prompt = (d: StylePromptData, o: Parameters<typeof stylePrompt>[2]) =>
  stylePrompt({ [d.id]: d }, d.id, o)
/** a style's prompt data without its numeric fields (every real style has them now) */
const withoutFields = (id: string): StylePromptData => {
  const { area: _a, type: _t, ...d } = promptData(id, 'en')
  return d
}

describe('prompt fields', () => {
  it('the prompt fields file is valid and seeds ten styles', () => {
    const raw = readJson<Record<string, { area?: object; type?: object }>>(FIELDS_FILE)
    expect(checkFields(raw, IDS)).toEqual([])
    for (const id of SEEDED) {
      expect(raw[id]?.area, id).toBeTruthy()
      expect(raw[id]?.type, id).toBeTruthy()
    }
  })

  it('the validator refuses unknown styles, roles, tiers and values out of range', () => {
    const ok = { tracking: 0, case: 'upper', lineHeight: 1.2 }
    expect(
      checkFields(
        {
          'no-such-style': {},
          memphis: {
            area: { ground: 0.8, primary: 0.3, glow: 0.1 },
            type: { ratio: 2, display: { ...ok, case: 'shout' }, footer: ok },
            sound: 'x',
          },
          swiss: { type: { ratio: 1.25, body: { ...ok, tracking: 1, lineHeight: 5 } } },
        },
        IDS,
      ),
    ).toEqual([
      'no-such-style: unknown style',
      'memphis: unknown field sound',
      'memphis: area: unknown role glow',
      'memphis: area shares sum to 1.1, more than 1',
      'memphis: type.ratio must be a number from 1.05 to 1.7',
      'memphis: type.display.case must be one of upper, lower, title, sentence, small-caps',
      'memphis: type: unknown tier footer',
      'swiss: type.body.tracking must be em from -0.1 to 0.3',
      'swiss: type.body.lineHeight must be a number from 0.8 to 2.2',
    ])
    // every field is optional
    expect(checkFields({ memphis: {}, swiss: { area: { ground: 0.5 } } }, IDS)).toEqual([])
    // malformed objects are refused, and one never stops the others being checked
    expect(
      checkFields(
        {
          memphis: { area: 'ground' },
          swiss: { type: null },
          bauhaus: 'x',
          'art-deco': { type: { ratio: 1.2, body: 3 } },
          'ink-wash': { area: { ground: 2 } },
        },
        IDS,
      ),
    ).toEqual([
      'memphis: area must be an object',
      'swiss: type must be an object',
      'bauhaus: must be an object',
      'art-deco: type.body must be an object',
      'ink-wash: area.ground must be a number from 0 to 1',
    ])
  })

  it('the final check names one colour once, lists the CJK faces the prompt names, and the template tool falls back to English words', async () => {
    // ink wash's text and main colour are one hex: one entry, their shares added up
    const ink = promptData('ink-wash', 'en')
    expect(ink.palette.light.text).toBe(ink.palette.light.primary)
    const text = await prompt(ink, { lang: 'en', purpose: 'user' })
    const light = text.slice(text.indexOf(TITLE)).split('\n')[2]!
    const hex = ink.palette.light.text!
    const sum = Math.round(((ink.area?.text ?? 0) + (ink.area?.primary ?? 0)) * 100)
    expect(light.split(hex)).toHaveLength(2)
    expect(light).toContain(`${hex} about ${sum} %`)
    // a Japanese prompt with a Fonts section names its Japanese faces in the check too
    const ja = promptData('memphis', 'ja')
    const jaFaces = (ja.fonts.faces ?? []).filter((f) => f.roles.some((r) => r.startsWith('ja-')))
    expect(jaFaces.length).toBeGreaterThan(0)
    const jaText = await prompt(ja, { lang: 'ja', purpose: 'user', fonts: { source: 'google' } })
    // the check's title is Japanese in a Japanese prompt (TR34)
    const fontsLine = jaText
      .slice(jaText.indexOf(`## ${PROMPT_JA.check!.title}\n`))
      .split('\n')
      .find((l) => /Syne/.test(l))!
    for (const f of jaFaces) expect(fontsLine).toContain(f.family)
    expect(fontsLine).not.toMatch(/Noto Sans KR|Noto Sans SC/)
    // the template-authoring tool composes like the app: French data and, since TR34, French
    // check words
    const fr = await toolPrompt('memphis', { lang: 'fr', purpose: 'template', kind: 'deck' })
    const frCheck = PROMPT_FR.check!
    expect(fr).toContain(`## ${frCheck.title}\n`)
    expect(fr).toContain(`(${frCheck.share.replace('{pct}', '45')})`)
    expect(fr).toContain(frCheck.ratio.split('{ratio}')[0]!)
  })

  it('a DESIGN.md never forbids a pair its final check allows for large text', async () => {
    const md = await prompt(promptData('soft-3d', 'en'), {
      lang: 'en',
      purpose: 'user',
      kind: 'designmd',
    })
    const never = md.slice(md.indexOf('## Never'), md.indexOf(TITLE))
    const large = md.slice(md.indexOf(PROMPT_EN.check!.large))
    const pairs = [...large.matchAll(/- (#\w{6}) on (#\w{6})/g)].map((m) => [m[1]!, m[2]!])
    expect(pairs.length).toBeGreaterThan(0)
    for (const [fg, bg] of pairs) expect(never).not.toMatch(new RegExp(`${fg}.*${bg}`))
    expect(PROMPT_EN.check!.large).toMatch(/24 px/)
  })

  it('shares and type tiers reach page, picture and DESIGN.md prompts', async () => {
    const d = promptData('prof-record-label', 'en')
    expect(d.area?.ground).toBe(0.62)
    expect(d.type?.label).toEqual({ tracking: 0.12, case: 'upper', lineHeight: 1.2 })
    // the numbers are the same in every language
    expect(promptData('prof-record-label', 'zh').type).toEqual(d.type)
    const user = await prompt(d, { lang: 'en', purpose: 'user' })
    expect(user).toContain('- #111111 page ground (about 62 %)')
    expect(user).toContain('Type scale: each size 1.414 times the one below.')
    expect(user).toContain('- Labels: all capitals, letter spacing +0.12 em, line height 1.2')
    const picture = await prompt(d, { lang: 'en', purpose: 'user', kind: 'picture' })
    expect(picture).toContain('#111111 ground (about 62 %)')
    expect(picture.length).toBeLessThan(4000)
    const md = await prompt(d, { lang: 'en', purpose: 'user', kind: 'designmd' })
    expect(md).toContain('- `--color-bg` #111111: page background (about 62 %)')
    expect(md).toContain('- Display: all capitals, letter spacing -0.01 em, line height 0.95')
    // the tokens take the style's ratio and line heights
    expect(md).toContain('Type scale: ratio 1.414 on a 16 px body.')
    expect(md).toContain('Line heights: headings 1.05, body text 1.55,')
    // a style without fields is as before
    const plain = await prompt(withoutFields('photo-golden-hour'), {
      lang: 'en',
      purpose: 'user',
    })
    expect(plain).not.toMatch(/about \d+ %|Type scale|letter spacing/)
  })

  it("full user, template and DESIGN.md prompts end the style's text with the final check, made from data", async () => {
    const d = promptData('memphis', 'en')
    const examples = [{ kind: 'page' as const, url: 'https://example.test/' }]
    const guide = { title: 'Design guide', text: 'The guide.' }
    for (const purpose of ['user', 'template'] as const) {
      const text = await prompt(d, { lang: 'en', purpose, kind: 'site', examples, guide })
      const check = text.slice(text.indexOf(TITLE))
      expect(text.split(TITLE), purpose).toHaveLength(2)
      expect(check).toContain(
        '- Light pages: #FFF7EC about 45 %, #EFE8DE about 10 %, #1B1B1B about 10 %,',
      )
      // a user prompt without a Fonts section names no CJK face; a template prompt's CJK line
      // names all three scripts', and so does its check
      expect(check).toContain(
        purpose === 'user'
          ? 'Only these fonts and weights: Syne 700; Inter 400, 700.'
          : 'Only these fonts and weights: Syne 700; Inter 400, 700; Noto Sans SC',
      )
      expect(check).toContain('- #1B1B1B on #FFF7EC (16.2:1)')
      expect(check).toContain(`None of this: ${d.avoid}`)
      // a design guide (a user prompt's only) ends with its own render-and-review request
      expect(check.includes(PROMPT_EN.check!.preview), purpose).toBe(purpose === 'template')
      // tool-agnostic: no GladOffice tool, op or check named
      expect(check).not.toMatch(/GladOffice|MCP|CLI|design_check|style_prompt/)
      // after the style's own text, before the example links and the design guide
      if (purpose === 'user') {
        expect(text.indexOf(TITLE)).toBeGreaterThan(text.indexOf('## As a light touch'))
        expect(text.indexOf(TITLE)).toBeLessThan(text.indexOf('## Examples to study'))
        expect(text.indexOf(TITLE)).toBeLessThan(text.indexOf('## Design guide'))
      }
    }
    const md = await prompt(d, { lang: 'en', purpose: 'user', kind: 'designmd' })
    expect(md.indexOf(TITLE)).toBeGreaterThan(md.indexOf('## Never'))
    // AI, short and picture prompts do not carry it
    for (const o of [
      { purpose: 'ai' as const },
      { purpose: 'user' as const, length: 'short' as const },
      { purpose: 'user' as const, kind: 'picture' as const },
    ])
      expect(await prompt(d, { lang: 'en', ...o }), JSON.stringify(o)).not.toContain(TITLE)
    // a style without shares lists its colours without them
    const plain = await prompt(withoutFields('photo-golden-hour'), {
      lang: 'en',
      purpose: 'user',
    })
    expect(plain).toContain(`${TITLE}${PROMPT_EN.check!.colours}\n- Light pages: #`)
  })

  it('the final check lists body-text pairs at 4.5:1, large-text pairs at 3:1 and the best button label', async () => {
    const check = async (id: string, purpose: 'user' | 'template') => {
      const text = await prompt(promptData(id, 'en'), { lang: 'en', purpose })
      return text.slice(text.indexOf(TITLE))
    }
    const c = PROMPT_EN.check!
    const memphis = await check('memphis', 'user')
    expect(memphis).toContain(`${c.pairs}\n- #1B1B1B on #FFF7EC (16.2:1)\n`)
    // the muted text and the main colour reach 3:1 only: headings and large text
    expect(memphis).toContain(`${c.large}\n- #797375 on #FFF7EC (4.3:1)\n`)
    expect(memphis).toContain('- #F04E7E on #FFF7EC (3.2:1)\n')
    // the derived label colour on the main colour is in the palette already: not repeated
    expect(memphis).toContain('#D1CAC2 about 2 %\n')
    expect(memphis).not.toContain('Button labels')
    // ink-wash's dark set: its derived white label colour is listed, and its button label
    // reaches 4.4:1 at best, so the check names it instead of leaving it out
    const ink = await check('ink-wash', 'template')
    expect(ink).toMatch(/- Dark pages: #2E2E2E about 70 %, .*#4C4C4C, #FFFFFF\n/)
    expect(ink).toContain('- #FFFFFF on #777777 (4.4:1)\n')
    expect(ink).toContain(
      'Button labels on #777777: no colour reaches 4.5:1; the best is #FFFFFF at 4.4:1, so set them large and bold.\n',
    )
    // a DESIGN.md names its schemes as its colour tokens do
    const md = await prompt(promptData('ink-wash', 'en'), {
      lang: 'en',
      purpose: 'user',
      kind: 'designmd',
    })
    const mdCheck = md.slice(md.indexOf(TITLE))
    expect(mdCheck).toContain(`- ${PROMPT_EN.designmd.lightScheme}: #F4F1EA`)
    expect(mdCheck).toContain(`- ${PROMPT_EN.designmd.darkScheme}: #2E2E2E`)
    expect(mdCheck).not.toContain('Light pages')
  })

  it("a design guide drops the check list's look-and-fix line, and withGuide does the same", async () => {
    const d = promptData('memphis', 'en')
    const guide = { title: 'Design guide', text: 'The guide. Render it and fix it.' }
    const plain = await prompt(d, { lang: 'en', purpose: 'user' })
    expect(plain).toContain(PROMPT_EN.check!.preview)
    const guided = await prompt(d, { lang: 'en', purpose: 'user', guide })
    expect(guided).not.toContain(PROMPT_EN.check!.preview)
    expect(withGuide(plain, guide)).toBe(guided)
  })

  it('a stale translation of the check words falls back to English, nested keys included', () => {
    const en = PROMPT_EN.check!
    expect(complete(undefined, en)).toBe(en)
    expect(complete({ ...en }, en)).toEqual(en)
    const { 'small-caps': _, ...cases } = en.cases
    expect(complete({ ...en, cases } as typeof en, en)).toBe(en)
    const { label: __, ...tiers } = en.tiers
    expect(complete({ ...en, tiers } as typeof en, en)).toBe(en)
  })

  it('the final check reads never items when the data has them', async () => {
    const d = promptData('memphis', 'en')
    for (const never of [['Stock photos.', 'Drop shadows.'], 'Stock photos. Drop shadows.']) {
      const text = await prompt({ ...d, never } as StylePromptData, { lang: 'en', purpose: 'user' })
      expect(text).toContain(`None of this: ${d.avoid} Stock photos. Drop shadows.`)
    }
  })

  it('the strongest-moves line is in user and template prompts only', async () => {
    const d = promptData('memphis', 'en')
    const line = PROMPT_EN.check!.strongest
    for (const purpose of ['user', 'template'] as const)
      for (const length of ['short', 'full'] as const)
        expect(await prompt(d, { lang: 'en', purpose, length }), purpose).toContain(line)
    expect(await prompt(d, { lang: 'en', purpose: 'ai' })).not.toContain(line)
    expect(await prompt(d, { lang: 'en', purpose: 'user', kind: 'designmd' })).not.toContain(line)
  })

  it('the static data ships the fields once, outside the language buckets, and the adapter merges them', async () => {
    const files = staticFiles()
    const fields = JSON.parse(files.get(fieldsPath('memphis'))!)
    expect(fields.memphis).toEqual({ area: expect.any(Object), type: expect.any(Object) })
    for (const lang of ['en', 'de']) {
      const bucket = JSON.parse(files.get(promptPath('memphis', lang))!)
      expect(bucket.memphis.area, lang).toBeUndefined()
      expect(bucket.memphis.type, lang).toBeUndefined()
    }
    const read = async (path: string) => JSON.parse(files.get(path)!)
    const text = await createPrompts(read)('memphis', { lang: 'en', purpose: 'user' })
    expect(text).toContain('- #FFF7EC page ground (about 45 %)')
    // a missing fields file only drops the numbers
    const without = await createPrompts(async (path) => {
      if (path === fieldsPath('memphis')) throw new Error('404')
      return read(path)
    })('memphis', { lang: 'en', purpose: 'user' })
    expect(without).toContain('- #FFF7EC page ground\n')
  })

  it('a language without the check words uses English', async () => {
    // every site language has its own check words since the TR34 import; a language code the
    // prompts do not know has none
    expect(PROMPT_FR.check).toBeDefined()
    const text = await prompt(promptData('memphis', 'fr'), { lang: 'xx', purpose: 'user' })
    expect(text).toContain(TITLE)
    expect(text).toContain(PROMPT_EN.check!.preview)
    // composePrompt itself adds nothing without the words
    const bare = composePrompt(
      promptData('memphis', 'fr'),
      { ...PROMPT_FR, check: undefined },
      { purpose: 'user' },
    )
    expect(bare).not.toContain(TITLE)
    expect(bare).not.toContain(PROMPT_FR.check!.title)
  })
})
