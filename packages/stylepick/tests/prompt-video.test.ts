// SPDX-License-Identifier: Apache-2.0
// Video prompts (docs/spec/stylepick.md 8.1, Video).
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { ownPromptStrings, PROMPT_LANGS, stylePrompt } from '../src/prompt'
import { PROMPT_EN } from '../src/prompt/strings'
import {
  composePrompt,
  type PromptPurpose,
  type PromptStrings,
  type StylePromptData,
} from '../src/prompt/style-prompt'
import { readJson } from '../tools/lib/data'
import { promptData } from '../tools/prompts/data'

type MotionOption = {
  id: string
  values: {
    entrance: Record<string, string | null>
    duration: Record<string, number>
    stagger: number
    emphasis: string | null
    transition: { effect: string; duration: number } | null
  }
}
const OPTIONS = readJson<MotionOption[]>('data/items/motion.json')
const DEFAULTS = readJson<Record<string, { motion: string[] }>>('data/defaults.json')
const option = (id: string) => OPTIONS.find((o) => o.id === id)!

const video = (d: StylePromptData, purpose: PromptPurpose = 'user', s = PROMPT_EN, plan = false) =>
  composePrompt(d, s, { purpose, kind: 'video', plan })

/** the Motion and Video sections of an AI prompt (no Pictures section follows them) */
function sections(d: StylePromptData, s: PromptStrings): string {
  const text = video(d, 'ai', s)
  const v = s.video ?? PROMPT_EN.video!
  const from = text.indexOf(`## ${v.motion}\n`)
  const end = text.indexOf(`## ${s.avoid}\n`)
  expect(from, d.id).toBeGreaterThan(0)
  expect(end, d.id).toBeGreaterThan(from)
  return text.slice(from, end).trim()
}

describe('video prompts', () => {
  it('a video prompt adds Motion and Video after Composition and drops the page plan', () => {
    const d = promptData('memphis', 'en')
    const layouts = d.layouts.map((l) => l.name)
    for (const purpose of ['template', 'user', 'ai'] as const) {
      const text = video(d, purpose)
      expect(text, purpose).toContain(`Make a video in the ${d.name} style.`)
      const at = (heading: string) => text.indexOf(`## ${heading}\n`)
      expect(at('Composition'), purpose).toBeGreaterThan(0)
      expect(at('Motion'), purpose).toBeGreaterThan(at('Composition'))
      expect(at('Video'), purpose).toBeGreaterThan(at('Motion'))
      expect(at('Avoid'), purpose).toBeGreaterThan(at('Video'))
      if (purpose !== 'ai') expect(at('Pictures'), purpose).toBeGreaterThan(at('Video'))
      for (const plan of Object.values(PROMPT_EN.plan))
        expect(text, purpose).not.toContain(plan(layouts))
      expect(text, purpose).not.toContain(PROMPT_EN.forKind(d.name, 'deck'))
      expect(video(d, purpose, PROMPT_EN, true), purpose).toBe(text)
    }
    const short = composePrompt(d, PROMPT_EN, { purpose: 'user', kind: 'video', length: 'short' })
    expect(short).toContain('## Motion\n')
    expect(short).toContain('## Video\n')
  })

  it("a video prompt's motion comes from the style's motion option, or its first alternative that moves", () => {
    // memphis moves by default; ink-wash stands still on a page, so its video takes cinematic
    expect(DEFAULTS.memphis!.motion[0]).toBe('showcase-spin')
    expect(DEFAULTS['ink-wash']!.motion.slice(0, 2)).toEqual(['none', 'cinematic'])
    const memphis = promptData('memphis', 'en').motion!
    const spin = option('showcase-spin').values
    expect(memphis).toEqual({
      personality: 'showcase',
      energy: 9,
      entrance: spin.entrance,
      duration: spin.duration,
      stagger: spin.stagger,
      emphasis: spin.emphasis,
      transition: spin.transition,
    })
    const ink = promptData('ink-wash', 'en').motion!
    expect(ink.personality).toBe('calm')
    expect(ink.entrance).toEqual(option('cinematic').values.entrance)
    expect(ink.emphasis).toBeUndefined()
    const text = video(promptData('ink-wash', 'en'))
    expect(text).toContain('- Pictures: grow from slightly smaller, 1200 ms (36 frames)')
    expect(text).toContain('- Between scenes: cross-fade, 1000 ms (30 frames).')
    expect(text).toContain('Emphasis by size and colour, not by motion.')
    expect(video(promptData('memphis', 'en'))).toContain('- Emphasis: one full turn, once,')
    // the same motion in every language
    expect(promptData('ink-wash', 'zh').motion).toEqual(ink)
    for (const [id, d] of Object.entries(DEFAULTS))
      if (d.motion.every((m) => m === 'none')) throw new Error(`${id} has no motion that moves`)
  })

  it('a video prompt gives durations in ms and frames at 30 fps, and no library calls', () => {
    for (const id of ['memphis', 'ink-wash', 'pixel-8bit', 'prof-record-label', 'woodcut']) {
      const text = sections(promptData(id, 'en'), PROMPT_EN)
      const times = [...text.matchAll(/(\d+) ms \((\d+) frames\)/g)]
      expect(times.length, id).toBeGreaterThanOrEqual(6)
      for (const [, ms, frames] of times)
        expect(Number(frames), id).toBe(Math.round((Number(ms) * 30) / 1000))
      expect(text, id).toContain('30 fps')
      // described in words, never by an editor's effect id or a library's API
      expect(text, id).not.toMatch(
        /fly-up|fly-left|typewriter|interpolate|useCurrentFrame|Sequence|gsap|anime\(|data-start|requestAnimationFrame/,
      )
    }
  })

  it("scene length follows the motion personality's energy", () => {
    const d = promptData('memphis', 'en')
    const at = (personality: string, energy: number) =>
      video({ ...d, motion: { ...d.motion!, personality, energy } as StylePromptData['motion'] })
    expect(at('calm', 2)).toContain('4–6 s each')
    expect(at('smooth', 4)).toContain('3–5 s each')
    expect(at('stop-motion', 6)).toContain('3–5 s each')
    expect(at('spring', 7)).toContain('2–4 s each')
    expect(at('showcase', 9)).toContain('2–4 s each')
    expect(at('calm', 2)).toContain('Easing: ease-out.')
    expect(at('stop-motion', 6)).toContain('4 visible steps')
  })

  it('a video prompt without motion data keeps the Video rules', () => {
    const { motion: _, ...d } = promptData('memphis', 'en')
    const text = video(d)
    expect(text).not.toContain('## Motion\n')
    expect(text).toContain('## Video\n')
    expect(text).toContain('3–5 s each')
  })

  it('every motion effect and transition in the data has words', () => {
    const v = PROMPT_EN.video!
    for (const o of OPTIONS) {
      for (const effect of Object.values(o.values.entrance))
        if (effect) expect(v.effects[effect as keyof typeof v.effects], o.id).toBeTruthy()
      if (o.values.emphasis)
        expect(v.effects[o.values.emphasis as keyof typeof v.effects], o.id).toBeTruthy()
      if (o.values.transition)
        expect(
          v.transitions[o.values.transition.effect as keyof typeof v.transitions],
          o.id,
        ).toBeTruthy()
    }
    for (const p of ['calm', 'smooth', 'spring', 'stop-motion', 'showcase'] as const)
      expect(v.personalities[p]).toBeTruthy()
  })

  it('the Motion and Video sections stay within their character budget', async () => {
    const ids = Object.keys(DEFAULTS)
    expect(ids.length).toBeGreaterThan(1000)
    // one style per motion option is enough for the other languages: the words depend on it only
    const perOption = new Map<string, string>()
    let longest = 0
    for (const id of ids) {
      const d = promptData(id, 'en')
      longest = Math.max(longest, sections(d, PROMPT_EN).length)
      const key = JSON.stringify(d.motion)
      if (!perOption.has(key)) perOption.set(key, id)
    }
    expect(longest).toBeLessThanOrEqual(1600)
    for (const lang of PROMPT_LANGS) {
      const s = await ownPromptStrings(lang)
      if (!s?.video) continue
      for (const id of perOption.values())
        expect(sections(promptData(id, 'en'), s).length, `${lang} ${id}`).toBeLessThanOrEqual(2900)
    }
  })

  it('video prompt output stays stable in all six languages', async () => {
    const hashes: Record<string, string> = {}
    for (const lang of ['en', 'zh', 'fr', 'es', 'ja', 'ko'] as const)
      for (const id of ['memphis', 'ink-wash', 'pixel-8bit', 'prof-record-label']) {
        const file = { [id]: promptData(id, lang) }
        const hash = createHash('sha256')
        for (const purpose of ['template', 'user', 'ai'] as const)
          for (const length of ['short', 'full'] as const)
            hash.update(await stylePrompt(file, id, { lang, purpose, kind: 'video', length }))
        hashes[`${lang} ${id}`] = hash.digest('hex').slice(0, 16)
      }
    expect(hashes).toMatchSnapshot()
  })
})
