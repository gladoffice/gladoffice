// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { ownPromptStrings, stylePrompt, withExamples, type PromptExample } from '../src/prompt'
import { composePrompt, statedExclusions } from '../src/prompt/style-prompt'
import { PROMPT_EN } from '../src/prompt/strings'
import { PROMPT_FR } from '../src/prompt/strings-fr'
import { promptData } from '../tools/prompts/data'

const LANGS = ['en', 'zh', 'fr', 'es', 'ja', 'ko'] as const
const STYLES = ['memphis', 'ink-wash', 'pixel-8bit', 'prof-record-label']
const EXAMPLES: PromptExample[] = [{ kind: 'page', url: 'https://example.test/style' }]

it('picture prompts are one paragraph with a subject, image palette, aspect ratio and avoid list', async () => {
  for (const lang of LANGS) {
    const strings = (await ownPromptStrings(lang))!
    for (const id of STYLES) {
      const data = promptData(id, lang)
      const text = await stylePrompt({ [id]: data }, id, { lang, purpose: 'user', kind: 'picture' })
      expect(text.split('[subject]'), `${lang} ${id}`).toHaveLength(2)
      expect(text.trim().split('\n')).toHaveLength(1)
      expect(text).not.toMatch(
        /^\s*#|https?:|\{subject\}|\b(?:Fonts|Type|Layout|Craft|Composition):/m,
      )
      expect(text).not.toMatch(
        /\b(?:fonts?|typeface|typography|layouts?|pages?|slides?|buttons?|panels?|navigation|CSS|HTML|web)\b/i,
      )
      expect(text).not.toContain(strings.reference)
      expect(text).not.toMatch(/numéros de catalogue|tipograf|字体|書体|サンセリフ|서체|카탈로그/i)
      expect(text).not.toMatch(/#[A-F0-9]{6} [\p{Script=Han}\p{Script=Hiragana}]/u)
      expect(text).toContain(data.name)
      expect(text).toContain('3:2')
      expect(text).toContain(strings.picture.aspect)
      // the pattern says no text and no logos itself; the Avoid list adds only the rest
      if (data.image === promptData(id, 'en').image) {
        expect(text.split(/\bno (?:readable )?text\b/i), `${lang} ${id}`).toHaveLength(2)
        expect(text.split(/\bno logos\b/i), `${lang} ${id}`).toHaveLength(2)
      } else expect(data.imageRules).toEqual(statedExclusions(promptData(id, 'en').image))
      expect(text).not.toContain(strings.picture.exclusions.text)
      for (const key of ['watermarks', 'brands'] as const)
        expect(text).toContain(strings.picture.exclusions[key])
      for (const role of ['ground', 'text', 'primary', 'accent', 'accent2'] as const) {
        expect(text).toContain(data.palette[data.lead][role])
        expect(text).toContain(strings.picture.roles[role])
      }
      expect(text.length).toBeLessThan(4000)
    }
  }
})

it('picture prompts ignore page options and appended examples', async () => {
  for (const lang of LANGS) {
    const data = promptData('memphis', lang)
    const file = { memphis: data }
    const plain = await stylePrompt(file, 'memphis', { lang, purpose: 'user', kind: 'picture' })
    for (const purpose of ['user', 'template', 'ai'] as const)
      for (const plan of [true, false])
        for (const length of ['short', 'full'] as const)
          for (const source of ['gladoffice', 'google', 'download'] as const)
            expect(
              await stylePrompt(file, 'memphis', {
                lang,
                purpose,
                kind: 'picture',
                plan,
                length,
                fonts: { source, base: 'https://fonts.test/' },
                examples: EXAMPLES,
              }),
            ).toBe(plain)
    expect(await withExamples(plain, lang, EXAMPLES)).toBe(plain)
  }
})

it('picture prompts reuse image data without page directions or duplicate sentences', async () => {
  for (const id of STYLES) {
    const data = promptData(id, 'en')
    const text = await stylePrompt({ [id]: data }, id, {
      lang: 'en',
      purpose: 'user',
      kind: 'picture',
    })
    expect(text).toContain(data.image.replaceAll('{subject}', '[subject]'))
    expect(text).toContain(data.avoid.split(',')[0])
    expect(text).not.toContain('a page so busy')
    expect(text).not.toContain('Star')
    expect(text).not.toContain('Natural')
  }
  const data = promptData('ink-wash', 'en')
  const sentence = 'Dry-brush texture on rice paper.'
  const text = composePrompt(
    {
      ...data,
      summary: '',
      look: `${sentence} Use a website layout with two panels.`,
      image: `An ink painting of {subject}. ${sentence}`,
      photos: '',
      avoid: '',
    },
    PROMPT_EN,
    { purpose: 'user', kind: 'picture' },
  )
  expect(text.split(sentence)).toHaveLength(2)
  expect(text).not.toMatch(/website|layout|panels/)
  expect(text).not.toContain('{subject}')
})

it('a translated picture pattern opens the prompt once, with no English repeat', async () => {
  const en = promptData('memphis', 'en')
  const fr = promptData('memphis', 'fr')
  const image =
    'Une affiche Memphis de {subject} : formes géométriques franches, aucun texte, aucun logo.'
  const text = composePrompt({ ...fr, image, imageRules: statedExclusions(en.image) }, PROMPT_FR, {
    purpose: 'user',
    kind: 'picture',
  })
  expect(text.startsWith(image.replace('{subject}', '[subject]'))).toBe(true)
  expect(text.split('[subject]')).toHaveLength(2)
  expect(text).not.toContain(en.image.replace('{subject}', '[subject]').slice(0, 40))
  expect(text).not.toMatch(/\bno (?:readable )?text\b|\bno logos\b/i)
  // the English pattern already ruled out text and logos: the avoid list does not repeat them
  for (const key of statedExclusions(en.image))
    expect(text).not.toContain(PROMPT_FR.picture.exclusions[key])
  expect(text).toContain(PROMPT_FR.picture.exclusions.watermarks)
  // the data carries the rules only for a translated pattern
  if (fr.image === en.image) expect(fr.imageRules).toBeUndefined()
})

it('picture prompt output stays stable in all six languages', async () => {
  const english: Record<string, string> = {}
  const translated: Record<string, string> = {}
  for (const lang of LANGS)
    for (const id of STYLES) {
      const text = await stylePrompt({ [id]: promptData(id, lang) }, id, {
        lang,
        purpose: 'user',
        kind: 'picture',
      })
      expect(text.split('[subject]')).toHaveLength(2)
      if (lang === 'en') english[id] = text
      else
        translated[`${lang} ${id}`] = createHash('sha256').update(text).digest('hex').slice(0, 16)
    }
  expect(english).toMatchSnapshot('English picture prompts')
  expect(translated).toMatchSnapshot('Translated picture prompts')
})

it('a pattern that keeps unreadable letter shapes is not told to avoid all lettering', async () => {
  expect(statedExclusions('Letter shapes with no readable words.')).toContain('text')
  const kinetic = await stylePrompt(
    { 'kinetic-type': promptData('kinetic-type', 'en') },
    'kinetic-type',
    {
      lang: 'en',
      purpose: 'user',
      kind: 'picture',
    },
  )
  expect(kinetic).toContain('letterforms')
  expect(kinetic).not.toContain(PROMPT_EN.picture.exclusions.text)
})
