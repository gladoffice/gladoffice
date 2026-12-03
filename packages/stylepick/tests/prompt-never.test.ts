// SPDX-License-Identifier: Apache-2.0
// Never lists in the final check (docs/spec/stylepick.md 4.5 and 8.1, Final check): the build
// renders each style's never list (data/never.json) into its prompt data, by option name in the
// prompt's language, and ships it outside the language buckets.
import { describe, expect, it } from 'vitest'
import { createPrompts, neverSentencesPath, promptPath, stylePrompt } from '../src/prompt'
import { PROMPT_EN } from '../src/prompt/strings'
import { PROMPT_DE } from '../src/prompt/strings-de'
import { PROMPT_JA } from '../src/prompt/strings-ja'
import { composePrompt, type StylePromptData } from '../src/prompt/style-prompt'
import { staticFiles } from '../tools/engine/build-static'
import { ROOT, readJson } from '../tools/lib/data'
import { readNever } from '../tools/lib/never'
import { promptData } from '../tools/prompts/data'

const TITLE = '## Before you finish, check\n'
/** words by which an English prompt asks for a shapes option */
const ASKS: Record<string, RegExp> = {
  'circle-frame':
    /\b(?:photo|picture|image|portrait)s?\b[^.;]*\b(?:cut|cropped|set|framed|in)\b[^.;]*\b(?:circles?|circular|round)\b/i,
  pill: /\bpills?\b|\bpill-shaped\b/i,
  heart: /\bhearts?\b/i,
  hexagon: /\bhexagon(?:s|al)?\b/i,
  squircle: /\bsquircles?\b/i,
  polaroid: /\bpolaroids?\b|\binstant photos?\b/i,
}
const names = (item: string) =>
  new Map(
    readJson<{ id: string; name: Record<string, string> }[]>(`data/items/${item}.json`).map((o) => [
      o.id,
      o.name,
    ]),
  )
/** the final check section of a prompt, under its heading in the prompt's language (English by default) */
const check = (text: string, title = TITLE) => text.slice(text.indexOf(title))
const DE_TITLE = `## ${PROMPT_DE.check!.title}\n`
const prompt = (d: StylePromptData, lang: string) =>
  stylePrompt({ [d.id]: d }, d.id, { lang, purpose: 'user' })

describe('never lists in the final check', () => {
  it("a style's never items are in its final check, by option name, in English and German", async () => {
    const never = readNever(ROOT)['de-stijl']!
    expect(never.shapes).toContain('hexagon')
    const shapes = names('shapes')
    const en = check(await prompt(promptData('de-stijl', 'en'), 'en'))
    const w = PROMPT_EN.never!
    expect(en).toContain(
      `Shapes and image frames: ${never.shapes!.map((id) => shapes.get(id)!.en).join('; ')}.`,
    )
    expect(en).toContain(w.flags.gradient)
    expect(en).toContain(w.hues.replace('{hues}', never.hues!.map((h) => w.hue[h]).join(', ')))
    expect(en).toContain(w.rounded)
    // Bauhaus allows corners up to 2 % of the shorter side
    expect(check(await prompt(promptData('bauhaus', 'en'), 'en'))).toContain(
      w.radius.replace('{pct}', '2'),
    )
    const de = check(await prompt(promptData('de-stijl', 'de'), 'de'), DE_TITLE)
    expect(de).toContain(PROMPT_DE.never!.rounded)
    expect(de).toContain(shapes.get('hexagon')!.de)
    expect(de).not.toContain(shapes.get('hexagon')!.en)
  })

  it("a language's never sentences use its own words and punctuation", async () => {
    // Japanese has its own never words since the TR34 import: no English sentence is left
    const w = PROMPT_JA.never!
    const never = readNever(ROOT)['de-stijl']!
    const texture = names('texture')
    const ja = promptData('de-stijl', 'ja').never as string[]
    expect(ja).toContain(w.hues.replace('{hues}', never.hues!.map((h) => w.hue[h]).join('、')))
    expect(ja).toContain(
      `${w.items.texture}：${never.texture!.map((id) => texture.get(id)!.ja ?? texture.get(id)!.en).join('、')}`,
    )
    expect(ja).toContain(w.flags.gradient)
    expect(ja).toContain(w.rounded)
    expect(ja.some((x) => x.includes('; ') || x.includes(PROMPT_EN.never!.rounded))).toBe(false)
  })

  it("no style's prompt asks for a shape its never list forbids", () => {
    const asked: string[] = []
    for (const [id, list] of Object.entries(readNever(ROOT))) {
      const text = composePrompt(promptData(id, 'en'), PROMPT_EN, { purpose: 'ai', kind: 'poster' })
      // what the prompt asks for: everything but its Avoid section and its final check
      const asking = text
        .split(/\n(?=## )/)
        .filter((s) => !s.startsWith(`## ${PROMPT_EN.avoid}\n`) && !s.startsWith(TITLE))
        .join('\n')
      for (const shape of list.shapes ?? [])
        if (ASKS[shape]?.test(asking))
          asked.push(`${id} ${shape}: ${asking.match(ASKS[shape])![0]}`)
    }
    expect(asked).toEqual([])
    // constructivism's photos cut into circles are a picture mask, not a corner (coordinator, 2026-12-03)
    expect(readNever(ROOT).constructivism?.shapes).not.toContain('circle-frame')
  })

  it('a style without a never list gets no never items', async () => {
    expect(readNever(ROOT)['photo-studio']).toBeUndefined()
    const d = promptData('photo-studio', 'en')
    expect(d.never).toBeUndefined()
    const text = check(await prompt(d, 'en'))
    const line = text.split('\n').find((l) => l.startsWith(`${PROMPT_EN.check!.avoid}:`))
    expect(line).toBe(`${PROMPT_EN.check!.avoid}: ${d.avoid}`)
  })

  it('the static data ships the never items outside the language buckets, and the adapter merges them', async () => {
    const files = staticFiles()
    const hexagon = names('shapes').get('hexagon')!
    for (const lang of ['en', 'de']) {
      const bucket = JSON.parse(files.get(promptPath('de-stijl', lang))!)
      expect(bucket['de-stijl'].never, lang).toBeUndefined()
      const lists = JSON.parse(files.get(neverSentencesPath('de-stijl', lang))!)
      expect(lists['de-stijl'].join(' '), lang).toContain(hexagon[lang])
      expect(lists['photo-studio'], lang).toBeUndefined()
    }
    const read = async (path: string) => JSON.parse(files.get(path)!)
    for (const lang of ['en', 'de']) {
      const text = await createPrompts(read)('de-stijl', { lang, purpose: 'user' })
      expect(check(text, lang === 'de' ? DE_TITLE : TITLE), lang).toContain(hexagon[lang])
    }
    // a missing never file only drops the never items
    const without = await createPrompts(async (path) => {
      if (path === neverSentencesPath('de-stijl', 'en')) throw new Error('404')
      return read(path)
    })('de-stijl', { lang: 'en', purpose: 'user' })
    expect(without).toContain(TITLE)
    expect(check(without)).not.toContain(hexagon.en)
    // Bauhaus's pill buttons and its corner limit agree: the limit names cards and pictures
    const bauhaus = await createPrompts(read)('bauhaus', {
      lang: 'en',
      purpose: 'user',
      kind: 'designmd',
    })
    expect(bauhaus).toContain('--radius-button: 9999px')
    expect(check(bauhaus)).toContain('Card and picture corners rounded more than 2 %')
    expect(check(bauhaus)).not.toMatch(/(?<!picture )Corners rounded more/)
    // an AI prompt has no final check, so it never waits for the never file
    const asked: string[] = []
    await createPrompts(async (path) => (asked.push(path), read(path)))('de-stijl', {
      lang: 'en',
      purpose: 'ai',
    })
    expect(asked).not.toContain(neverSentencesPath('de-stijl', 'en'))
    // a corrupt optional file is an error, not a prompt with a quiet gap
    await expect(
      createPrompts(async (path) => {
        if (path === neverSentencesPath('de-stijl', 'en')) return JSON.parse('{"de-stijl": [')
        return read(path)
      })('de-stijl', { lang: 'en', purpose: 'user' }),
    ).rejects.toThrow(SyntaxError)
  })
})
