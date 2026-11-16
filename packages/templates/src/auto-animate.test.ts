// SPDX-License-Identifier: MIT
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildTimeline } from '@gladoffice/artboard/animation/timeline'
import type { Page } from '@gladoffice/artboard/types'
import { hasAnimations, pickShare, planTemplate, writePlan } from '../tools/auto-animate-core.mjs'

const dir = join(import.meta.dirname, '..', 'templates')
/**
 * old video templates retired from the library (template-semantics.md, Design templates from
 * video templates), kept here as fixtures for the tests that exercised their motion
 */
const retired = join(import.meta.dirname, 'fixtures', 'retired-video')
const RETIRED = new Set(['video-a-bowl-your-way-g10181'])
const read = (id: string) =>
  readFileSync(join(RETIRED.has(id) ? retired : dir, `${id}.json`), 'utf8')
const REFERENCE = 'presentation-tidal-marsh-restoration-report-g2262'

/** a template without its element animations */
function stripped(t: { pages: Page[] }) {
  const copy = structuredClone(t)
  const walk = (els: Record<string, unknown>[]) => {
    for (const el of els) {
      delete el.animation
      delete el.animations
      if (Array.isArray(el.children)) walk(el.children as Record<string, unknown>[])
    }
  }
  for (const p of copy.pages) walk(p.elements as unknown as Record<string, unknown>[])
  return copy
}
/** the template with a plan applied, as data */
function applied(t: { pages: Page[] }, plan: ReturnType<typeof planTemplate>) {
  const copy = structuredClone(t)
  for (const p of plan.pages ?? []) {
    const page = copy.pages[p.index]!
    const walk = (els: Page['elements']) => {
      for (const el of els) {
        const a = p.elements.get(el.id)
        if (a) el.animation = a
        if (el.type === 'group') walk(el.children)
      }
    }
    walk(page.elements)
    if (p.transition) page.transition = p.transition
    if (p.advanceAfter !== undefined) page.advanceAfter = p.advanceAfter
  }
  return copy
}

describe('auto-animate tool', () => {
  it('auto-animate gives the reference template a choreography like its own', () => {
    const t = stripped(JSON.parse(read(REFERENCE)))
    const out = applied(t, planTemplate(t))
    const [cover, stats, section, , quote, closing] = out.pages.map((p: Page) => ({
      page: p,
      timeline: buildTimeline(p),
      fx: new Map(p.elements.map((e) => [e.id, e.animation])),
    }))
    // the cover: the painting fades in first, the title flies up slowly
    expect(cover!.timeline.auto[0]).toMatchObject({
      id: 'cover-art',
      effect: 'fade',
      duration: 1400,
    })
    expect(cover!.fx.get('title')).toMatchObject({ effect: 'fly-up', duration: 900 })
    expect(cover!.fx.get('sky-shade')).toBeUndefined()
    // the numbers: the aerial first, eyebrow then title; each figure counts up with its label
    expect(stats!.timeline.auto.slice(0, 3).map((s) => s.id)).toEqual(['aerial', 't1', 't2'])
    expect(stats!.fx.get('aerial')).toMatchObject({ effect: 'zoom', duration: 1000 })
    expect(stats!.fx.get('tide11')).toMatchObject({ effect: 'wipe', duration: 1200 })
    expect(stats!.timeline.clicks.length).toBe(2)
    expect(stats!.timeline.clicks[0]!.map((s) => s.id)).toEqual(['t3', 't4', 't5', 't6'])
    expect(stats!.fx.get('t3')).toMatchObject({ effect: 'count-up', trigger: 'click' })
    expect(stats!.fx.get('t13')).toBeUndefined()
    expect(stats!.fx.get('t14')).toBeUndefined()
    // the cross-section band wipes across
    expect(section!.fx.get('section')).toMatchObject({ effect: 'wipe', duration: 1400 })
    expect(quote!.fx.get('t2')).toMatchObject({ effect: 'fade', duration: 900 })
    expect(closing!.timeline.auto[0]).toMatchObject({ id: 'close-art', effect: 'fade' })
    // its transitions are its own
    expect(out.pages.map((p: Page) => p.transition)).toEqual(t.pages.map((p: Page) => p.transition))
    // and the hand-made template itself is left alone
    expect(planTemplate(JSON.parse(read(REFERENCE)))).toEqual({ skip: 'already animated' })
  })

  it('the auto-animate tool writes animations without reformatting the file', () => {
    // two app templates the gates left without motion, so the tool plans them in full
    const plain = readdirSync(dir)
      .filter((f) => f.startsWith('mobile-app-'))
      .map((f) => f.slice(0, -'.json'.length))
      .filter((id) => !/"(animation|transition)"/.test(read(id)))
      .slice(0, 2)
    expect(plain).toHaveLength(2)
    for (const id of plain) {
      const text = read(id)
      const t = JSON.parse(text)
      const plan = planTemplate(t)
      const out: string = writePlan(text, plan)
      // the data is the template with the plan applied
      expect(JSON.parse(out)).toEqual(applied(t, plan))
      // every line of the file is still there, in order (a comma added before a new member)
      const lines = out.split('\n').map((l) => l.replace(/,$/, ''))
      let at = 0
      for (const line of text.split('\n').map((l) => l.replace(/,$/, ''))) {
        while (at < lines.length && lines[at] !== line) {
          expect(lines[at]).toMatch(
            /"(animation|effect|duration|delay|trigger|order|byParagraph|transition|advanceAfter)"|^\s*}$/,
          )
          at++
        }
        expect(at, line).toBeLessThan(lines.length)
        at++
      }
      // and written again, nothing changes
      expect(planTemplate(JSON.parse(out))).toEqual({ skip: 'already animated' })
    }
    // a video page gets a transition and a time
    const video = applied(
      JSON.parse(read('video-a-bowl-your-way-g10181')),
      planTemplate(JSON.parse(read('video-a-bowl-your-way-g10181'))),
    )
    for (const p of video.pages as Page[]) {
      expect(p.transition).toBeDefined()
      expect(p.advanceAfter).toBeGreaterThanOrEqual(2500)
      expect(buildTimeline(p).clicks).toEqual([])
    }
  })

  it('the auto-animate tool skips templates that already have animations', () => {
    const t = JSON.parse(read(REFERENCE))
    expect(hasAnimations(t)).toBe(true)
    expect(planTemplate(t)).toEqual({ skip: 'already animated' })
  })

  it('the auto-animate tool takes transitions off print-first templates', () => {
    const t = {
      id: 'poster-x',
      category: 'poster',
      width: 100,
      height: 100,
      pages: [
        {
          id: 'p1',
          background: '#fff',
          elements: [],
          transition: { effect: 'fade', duration: 600 },
        },
        { id: 'p2', background: '#fff', elements: [] },
      ],
    }
    const text = JSON.stringify(t, null, 1)
    const plan = planTemplate(t)
    expect(plan).toMatchObject({ mode: null, strip: [0] })
    const { transition, ...rest } = t.pages[0]!
    void transition
    expect(JSON.parse(writePlan(text, plan))).toEqual({ ...t, pages: [rest, t.pages[1]] })
    expect(writePlan(text, plan)).toBe(JSON.stringify({ ...t, pages: [rest, t.pages[1]] }, null, 1))
    expect(planTemplate({ ...t, pages: [t.pages[1]] })).toEqual({ skip: 'print-first' })
  })

  it('picks the same share of templates every time, preferring pictures and sections', () => {
    const ts = Array.from({ length: 200 }, (_, i) => ({
      id: `website-${i}`,
      pages: [
        {
          elements:
            i % 2
              ? [
                  { type: 'image', role: 'picture' },
                  { type: 'image', role: 'picture' },
                ]
              : [],
        },
      ],
    }))
    const a = pickShare(ts, 0.6)
    expect(a.length).toBe(120)
    expect(pickShare(ts, 0.6)).toEqual(a)
    const withPictures = a.filter((t: { id: string }) => Number(t.id.split('-')[1]) % 2).length
    expect(withPictures).toBeGreaterThan(70)
  })
})
