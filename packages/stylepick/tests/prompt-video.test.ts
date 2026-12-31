// SPDX-License-Identifier: Apache-2.0
// Video prompts (docs/spec/stylepick.md 8.1, Video).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { familyIn, ownPromptStrings, PROMPT_LANGS, stylePrompt, videoWords } from '../src/prompt'
import { FAMILY_STYLES } from '../src/prompt/families'
import { familiesSource } from '../tools/prompts/families'
import { PROMPT_EN } from '../src/prompt/strings'
import {
  composePrompt,
  type PromptPurpose,
  type PromptFamily,
  type PromptStrings,
  type StylePromptData,
  type VideoStrings,
} from '../src/prompt/style-prompt'
import { VIDEO_MOTION_NEUTRAL } from '@gladoffice/artboard/agent/video-motion-guide'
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

/** the Motion and Video sections of an AI prompt (no Images section follows them) */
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
      if (purpose !== 'ai') expect(at('Images'), purpose).toBeGreaterThan(at('Video'))
      for (const plan of Object.values(PROMPT_EN.plan))
        expect(text, purpose).not.toContain(plan(layouts))
      expect(text, purpose).not.toContain(PROMPT_EN.forKind(d.name, 'deck'))
      expect(video(d, purpose, PROMPT_EN, true), purpose).toBe(text)
    }
    const short = composePrompt(d, PROMPT_EN, { purpose: 'user', kind: 'video', length: 'short' })
    expect(short).toContain('## Motion\n')
    expect(short).toContain('## Video\n')
  })

  // stylepick.md 4.5 and 8.1, Video
  it('e-ink changes in steps: its video moves in stop motion, never with smooth slides', () => {
    expect(DEFAULTS['e-ink']!.motion.slice(0, 2)).toEqual(['none', 'stop-motion'])
    const text = video(promptData('e-ink', 'en'))
    const v = PROMPT_EN.video!
    expect(text).toContain(v.personalities['stop-motion'])
    expect(text).not.toContain(v.transitions.uncover)
    expect(text).not.toContain(v.effects['fly-left'])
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
    expect(text).toContain('- Images arrive: grow from slightly smaller, 1200 ms (36 frames)')
    expect(text).toContain(
      'the ground colour floods out from an object on screen and clears onto the next shot, 1000 ms (30 frames), at the cut that matters most.',
    )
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

  it("shot length follows the motion personality's energy", () => {
    const d = promptData('memphis', 'en')
    const at = (personality: string, energy: number) =>
      video({ ...d, motion: { ...d.motion!, personality, energy } as StylePromptData['motion'] })
    expect(at('calm', 2)).toContain('Shots of 2.5–4 s; each says')
    expect(at('smooth', 4)).toContain('Shots of 2–3.5 s; each says')
    expect(at('stop-motion', 6)).toContain('Shots of 2–3.5 s; each says')
    expect(at('spring', 7)).toContain('Shots of 1.5–3 s; each says')
    expect(at('showcase', 9)).toContain('Shots of 1.5–3 s; each says')
    expect(at('calm', 2)).toContain('Easing: ease-out.')
    expect(at('stop-motion', 6)).toContain('4 visible steps')
  })

  it('a video prompt without motion data keeps the Video rules', () => {
    const { motion: _, ...d } = promptData('memphis', 'en')
    const text = video(d)
    expect(text).not.toContain('## Motion\n')
    expect(text).toContain('## Video\n')
    expect(text).toContain('Shots of 2–3.5 s; each says')
  })

  it('a video prompt plans shots around a carrier with a signature transition and never a cross-fade', () => {
    for (const id of ['memphis', 'ink-wash', 'photo-golden-hour', 'woodcut']) {
      const text = sections(promptData(id, 'en'), PROMPT_EN)
      expect(text, id).toContain('carries the eye across the cuts')
      expect(text, id).toContain("Signature transition, from the style's own medium")
      // the slideshow recipe is gone: no scenes of one idea, no cross-fade between them
      expect(text, id).not.toMatch(/One idea per scene|Between scenes|cross-fade,/)
    }
    for (const words of Object.values(PROMPT_EN.video!.transitions))
      expect(words).not.toMatch(/cross-fade|dissolve/)
  })

  it("exits are 40-50 % shorter than the style's title arrival", () => {
    // ink-wash moves cinematically: titles arrive in 1000 ms
    expect(sections(promptData('ink-wash', 'en'), PROMPT_EN)).toContain('- Exits 500–600 ms,')
    const d = promptData('memphis', 'en')
    const heading = d.motion!.duration.heading
    expect(sections(d, PROMPT_EN)).toContain(
      `- Exits ${Math.round(heading * 0.05) * 10}–${Math.round(heading * 0.06) * 10} ms,`,
    )
  })

  it('a video prompt ends with the motion guide and repeats none of its rules', () => {
    // owner decision, 2026-11-18: every video uses the latest motion guide
    const motion = { title: 'Video motion guide', text: VIDEO_MOTION_NEUTRAL }
    const guide = { title: 'Design guide', text: 'The design guide.' }
    const ending = `## Video motion guide\n\n${VIDEO_MOTION_NEUTRAL.trim()}\n`
    const d = promptData('photo-golden-hour', 'en')
    for (const purpose of ['template', 'user', 'ai'] as const)
      for (const length of ['short', 'full'] as const) {
        const text = composePrompt(d, PROMPT_EN, { purpose, kind: 'video', length, motion, guide })
        expect(text.endsWith(ending), `${purpose} ${length}`).toBe(true)
        expect(text.split('## Video motion guide').length, purpose).toBe(2)
        // the design guide of a full user prompt comes first
        if (purpose === 'user' && length === 'full')
          expect(text.indexOf('## Design guide\n')).toBeLessThan(text.indexOf(ending))
      }
    // without the guide, the prompt carries none of the film rules it holds
    const own = sections(d, PROMPT_EN)
    for (const rule of [
      'per word',
      'Ken Burns',
      'grade and grain',
      'Every cut has a cause',
      'One hero move per shot',
      'nothing still for over',
      'One phrase of 1–5 words',
      'Captions',
      'on the beat',
      'loops',
    ])
      expect(own, rule).not.toContain(rule)
    // another kind ignores it
    expect(composePrompt(d, PROMPT_EN, { purpose: 'ai', kind: 'poster', motion })).not.toContain(
      'Video motion guide',
    )
  })

  it("a video prompt names the style's acting subject", async () => {
    const ai = (id: string) =>
      stylePrompt({ [id]: promptData(id, 'en') }, id, { lang: 'en', purpose: 'ai', kind: 'video' })
    const jp = await ai('jp-modernist')
    expect(jp).toContain(
      'Film a subject, not a page: one geometric object that behaves like a thing',
    )
    expect(jp).toContain('something turns in at least half the shots')
    expect(await ai('photo-golden-hour')).toContain('a cut-out of one real thing from the photos')
    // the family comes from one shared table, never from the per-style prompt data
    expect(promptData('jp-modernist', 'en').family).toBeUndefined()
    expect(familyIn(FAMILY_STYLES, 'jp-modernist')).toBe('design')
    expect(familyIn(FAMILY_STYLES, 'no-such-style')).toBeUndefined()
    const families = readJson<{ id: string }[]>('data/families.json').map((f) => f.id)
    for (const f of families) expect(PROMPT_EN.video!.subjects[f as PromptFamily], f).toBeTruthy()
  })

  it("a video prompt gives the medium's craft for every family", async () => {
    const craft = PROMPT_EN.video!.craft!
    const families = readJson<{ id: string }[]>('data/families.json').map((f) => f.id)
    expect(Object.keys(craft).sort()).toEqual(families.sort())
    for (const [family, line] of Object.entries(craft))
      expect(line.length, family).toBeLessThanOrEqual(360)
    const ai = (id: string, lang = 'en') =>
      stylePrompt({ [id]: promptData(id, lang) }, id, { lang, purpose: 'ai', kind: 'video' })
    expect(await ai('photo-golden-hour')).toContain(`\n- ${craft.photo}\n`)
    expect(await ai('risograph')).toContain(`\n- ${craft.print}\n`)
    expect(await ai('ukiyo-e')).toContain(`\n- ${craft['east-asian']}\n`)
    const memphis = await ai('memphis')
    for (const [family, line] of Object.entries(craft))
      expect(memphis.includes(line), family).toBe(family === 'design')
  })

  it('a language without craft lines keeps its own video words and leaves the line out', async () => {
    const { craft: _, ...own } = PROMPT_EN.video!
    expect(videoWords(own)).toBe(own)
    const d = { ...promptData('photo-golden-hour', 'en'), family: 'photo' as const }
    const text = sections(d, { ...PROMPT_EN, video: own })
    expect(text).toContain(own.subjects.photo)
    expect(text).not.toContain('Let the lens do the moving')
    expect(text).not.toContain('undefined')
  })

  it('the shared family table is the style data, as tools/prompts/families.ts writes it', () => {
    // fails after a change to data/styles.json: run bun tools/prompts/families.ts
    expect(readFileSync(new URL('../src/prompt/families.ts', import.meta.url), 'utf8')).toBe(
      familiesSource(),
    )
    for (const s of readJson<{ id: string; family: string }[]>('data/styles.json'))
      expect(familyIn(FAMILY_STYLES, s.id), s.id).toBe(s.family)
  })

  it('a language whose video words lack a key falls back to the English video words', async () => {
    const own = (await ownPromptStrings('fr'))!.video!
    const { subject: _, ...stale } = PROMPT_EN.video!
    expect(videoWords({ ...stale, subject: undefined } as unknown as VideoStrings)).toBe(
      PROMPT_EN.video,
    )
    expect(videoWords(undefined)).toBe(PROMPT_EN.video)
    expect(videoWords(PROMPT_EN.video)).toBe(PROMPT_EN.video)
    // a complete translation is kept; a stale one gives English, never a blank line
    const fr = videoWords(own)
    expect(fr === own || fr === PROMPT_EN.video).toBe(true)
    const d = { 'photo-golden-hour': promptData('photo-golden-hour', 'fr') }
    const text = await stylePrompt(d, 'photo-golden-hour', {
      lang: 'fr',
      purpose: 'ai',
      kind: 'video',
    })
    expect(text).not.toContain('undefined')
  })

  it('the Motion and Video sections stay within their character budget', async () => {
    const ids = Object.keys(DEFAULTS)
    expect(ids.length).toBeGreaterThan(1000)
    // one style per motion option is enough for the other languages: the words depend on it only
    const perOption = new Map<string, string>()
    let longest = 0
    for (const id of ids) {
      const d = { ...promptData(id, 'en'), family: familyIn(FAMILY_STYLES, id) }
      longest = Math.max(longest, sections(d, PROMPT_EN).length)
      const key = JSON.stringify(d.motion)
      if (!perOption.has(key)) perOption.set(key, id)
    }
    expect(longest).toBeLessThanOrEqual(3200)
    for (const lang of PROMPT_LANGS) {
      const s = await ownPromptStrings(lang)
      // a translation older than the English words is measured once it is translated again
      if (!s?.video || videoWords(s.video) !== s.video) continue
      for (const id of perOption.values())
        expect(sections(promptData(id, 'en'), s).length, `${lang} ${id}`).toBeLessThanOrEqual(5800)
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
