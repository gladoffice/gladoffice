// SPDX-License-Identifier: Apache-2.0
// The Animate panel's catalogue (docs/spec/editors.md, Animate panel).
import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import { createDocument, createImage, createPage } from '../utils/factory'
import {
  CAMERA_ROWS,
  CATEGORY_TRIGGERS,
  EFFECT_ROWS,
  GROUP_LABEL,
  TRANSITION_ROWS,
  camerasFor,
  categoriesOf,
  effectsFor,
  motionCategory,
  registeredIds,
  transitionsFor,
  triggerLabel,
  triggersOf,
  type CatalogueRow,
  type MotionCategory,
  type Trigger,
} from './catalogue'
import { searchRows } from './catalogue-search'
import { CATEGORY_MODES } from './choreograph'
import { EFFECTS } from './effects/index'
import { KITSCH_TRANSITIONS, TRANSITIONS } from './effects/transitions'
import { samplePage } from './sample'

const ids = (rows: readonly CatalogueRow[]) => rows.map((r) => r.id)
const ALL_ROWS = [...EFFECT_ROWS, ...CAMERA_ROWS, ...TRANSITION_ROWS]
const CATEGORIES: MotionCategory[] = ['presentation', 'website', 'app', 'video', 'design', 'print']

describe('catalogue', () => {
  it('every registered effect, camera move and transition has a catalogue row', () => {
    const reg = registeredIds()
    expect(reg.effects.filter((id) => !ids(EFFECT_ROWS).includes(id))).toEqual([])
    expect(reg.camera.filter((id) => !ids(CAMERA_ROWS).includes(id))).toEqual([])
    expect(reg.transitions.filter((id) => !ids(TRANSITION_ROWS).includes(id))).toEqual([])
  })

  it('every catalogue row names a registered id', () => {
    const reg = registeredIds()
    expect(ids(EFFECT_ROWS).filter((id) => !reg.effects.includes(id))).toEqual([])
    expect(ids(CAMERA_ROWS).filter((id) => !reg.camera.includes(id))).toEqual([])
    expect(ids(TRANSITION_ROWS).filter((id) => !reg.transitions.includes(id))).toEqual([])
    for (const rows of [EFFECT_ROWS, CAMERA_ROWS, TRANSITION_ROWS])
      expect(new Set(ids(rows)).size).toBe(rows.length)
  })

  it('every label, description and parameter label is an English key', () => {
    const keys: string[] = [...Object.values(GROUP_LABEL)]
    for (const r of ALL_ROWS) {
      keys.push(r.label, r.description)
      for (const p of r.params ?? []) {
        keys.push(p.label)
        if (p.control === 'choice') keys.push(...p.options.map((o) => o.label))
      }
    }
    for (const c of CATEGORIES)
      for (const trigger of ['auto', 'click', 'loop', 'hover', 'scroll'] as Trigger[])
        keys.push(triggerLabel(trigger, c))
    expect([...new Set(keys)].filter((k) => !(k in en))).toEqual([])
    // descriptions are one line
    for (const r of ALL_ROWS) expect(r.description, r.id).not.toContain('\n')
  })

  it('catalogue parameters exist in the registry with values of their type', () => {
    const wrong: string[] = []
    // a transition's options default to the transition's own (docs/spec/motion.md, 9.20)
    for (const r of [...EFFECT_ROWS, ...CAMERA_ROWS, ...TRANSITION_ROWS]) {
      const defaults = (r.group === 'transition' ? TRANSITIONS[r.id] : EFFECTS[r.id])?.params ?? {}
      for (const p of r.params ?? []) {
        // the text effects' stagger defaults by their split (docs/spec/motion.md, 9.35)
        if (p.key === 'stagger' && ['text-rise', 'text-blur', 'text-pop'].includes(r.id)) continue
        const v = defaults[p.key]
        const ok =
          p.control === 'range'
            ? typeof v === 'number' && v >= p.min && v <= p.max && p.step > 0
            : p.control === 'choice'
              ? p.options.some((o) => o.value === v)
              : p.control === 'toggle'
                ? typeof v === 'boolean'
                : p.control === 'text'
                  ? typeof v === 'string' || typeof v === 'number'
                  : typeof v === 'string'
        if (!ok) wrong.push(`${r.id}.${p.key} = ${JSON.stringify(v)}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('every element effect suits a category and allows a trigger', () => {
    for (const r of EFFECT_ROWS) {
      expect(categoriesOf(r).length, r.id).toBeGreaterThan(0)
      expect(triggersOf(r).length, r.id).toBeGreaterThan(0)
    }
  })
})

describe('directions', () => {
  // motion.md 2.1, editors.md Animate panel (owner decision, 2026-11-14)
  it("a wipe's direction labels name the side the edge starts from", () => {
    const optionsOf = (id: string, key: string) => {
      const p = EFFECT_ROWS.find((r) => r.id === id)!.params!.find((q) => q.key === key)!
      return p.control === 'choice' ? p.options : []
    }
    for (const [id, key] of [
      ['wipe', 'from'],
      ['wipe-out', 'to'],
    ] as const)
      expect(optionsOf(id, key).map((o) => [o.value, o.label])).toEqual([
        ['left', 'From left'],
        ['right', 'From right'],
        ['top', 'From top'],
        ['bottom', 'From bottom'],
      ])
    // halfway, the left half is what the edge has crossed: shown by a wipe in, hidden by a wipe out
    const halfway = (effect: 'wipe' | 'wipe-out', params: Record<string, string>) => {
      const el = {
        ...createImage({ x: 0, y: 0, width: 800, height: 500 }),
        animation: {
          effect,
          duration: 1000,
          delay: 0,
          trigger: 'auto' as const,
          order: 0,
          params,
          easing: 'linear' as const,
        },
      }
      return samplePage({ ...createPage(), elements: [el] }, 500, {
        width: 1920,
        height: 1080,
      }).get(el.id)!.inset!
    }
    const wipeIn = halfway('wipe', { from: 'left' })
    expect(wipeIn[3]).toBe(0)
    expect(wipeIn[1]).toBeCloseTo(50, 0)
    const wipeOut = halfway('wipe-out', { to: 'left' })
    expect(wipeOut[1]).toBe(0)
    expect(wipeOut[3]).toBeCloseTo(50, 0)
  })
})

describe('scope', () => {
  const doc = (kind?: 'deck' | 'site' | 'app' | 'design') => ({
    ...createDocument({ width: 1080, height: 1080 }),
    ...(kind ? { kind } : {}),
  })

  it('the category comes from the template, else the document kind', () => {
    expect(motionCategory(doc('design'), 'mobile-video')).toBe('video')
    expect(motionCategory(doc('design'), 'social-post')).toBe('design')
    expect(motionCategory(doc('design'), 'flyer')).toBe('design')
    expect(motionCategory(doc('design'), 'resume')).toBe('print')
    expect(motionCategory(doc('site'), 'website')).toBe('website')
    expect(motionCategory(doc('deck'))).toBe('presentation')
    expect(motionCategory(doc('site'))).toBe('website')
    expect(motionCategory(doc('app'))).toBe('app')
    expect(motionCategory(doc('design'))).toBe('design')
    const timed = doc('design')
    timed.pages[0]!.advanceAfter = 4000
    expect(motionCategory(timed)).toBe('video')
    // the template categories that animate are auto-animate's (docs/spec/motion.md, 7.6)
    for (const c of Object.keys(CATEGORY_MODES)) expect(motionCategory(doc(), c)).not.toBe('print')
  })

  it('websites offer scroll and hover and no click steps', () => {
    expect(CATEGORY_TRIGGERS.website).toEqual(['auto', 'loop', 'hover', 'scroll'])
    expect(ids(effectsFor({ category: 'website', trigger: 'hover' }))).toEqual(
      expect.arrayContaining(['hover-lift', 'hover-zoom', 'hover-fill', 'cursor-trail']),
    )
    expect(ids(effectsFor({ category: 'website', trigger: 'scroll' }))).toEqual(
      expect.arrayContaining(['scroll-parallax', 'scroll-scrub', 'pin-scrub', 'scroll-value']),
    )
    expect(ids(effectsFor({ category: 'website', trigger: 'hover' }))).toEqual(
      expect.arrayContaining(['hover-tilt', 'tap-press', 'axis-lens']),
    )
    // scroll and hover effects are listed together, in the website's Scroll & hover group
    for (const trigger of ['scroll', 'hover'] as Trigger[])
      for (const r of effectsFor({ category: 'website', trigger }))
        if (r.id !== 'cursor-trail') expect(r.group, r.id).toBe('web')
    expect(
      effectsFor({ category: 'presentation', trigger: 'auto' }).map((r) => r.id),
    ).not.toContain('scroll-scrub')
    expect(effectsFor({ category: 'website', trigger: 'click' })).toEqual([])
    expect(ids(transitionsFor('website')).sort()).toEqual([...KITSCH_TRANSITIONS].sort())
    expect(camerasFor('website')).toEqual([])
  })

  it('videos offer no click', () => {
    expect(CATEGORY_TRIGGERS.video).not.toContain('click')
    expect(CATEGORY_TRIGGERS.design).not.toContain('click')
    expect(ids(effectsFor({ category: 'video', trigger: 'auto' }))).toContain('bar-race')
    expect(ids(effectsFor({ category: 'design', trigger: 'auto' }))).not.toContain('bar-race')
    expect(ids(effectsFor({ category: 'app', trigger: 'hover' }))).not.toContain('cursor-trail')
  })

  it('print documents show a note instead of the list', () => {
    expect(CATEGORY_TRIGGERS.print).toEqual([])
    expect(effectsFor({ category: 'print', trigger: 'auto' })).toEqual([])
    expect(transitionsFor('print')).toEqual([])
    expect(camerasFor('print')).toEqual([])
  })

  it('the picker lists only effects that allow the chosen trigger', () => {
    for (const c of CATEGORIES)
      for (const trigger of CATEGORY_TRIGGERS[c])
        for (const r of effectsFor({ category: c, trigger }))
          expect(triggersOf(r), `${c} ${trigger} ${r.id}`).toContain(trigger)
    const loops = ids(effectsFor({ category: 'presentation', trigger: 'loop' }))
    expect(loops).toEqual(expect.arrayContaining(['float', 'heartbeat', 'pulse', 'wordart-bounce']))
    expect(loops).not.toContain('fade')
    expect(ids(effectsFor({ category: 'presentation', trigger: 'auto' }))).not.toContain('float')
    // apps never loop (docs/spec/motion.md, 6.8)
    expect(CATEGORY_TRIGGERS.app).not.toContain('loop')
  })

  it('effects for one element type are listed only for it', () => {
    const shape = ids(effectsFor({ category: 'presentation', trigger: 'auto', types: ['shape'] }))
    expect(shape).not.toContain('count-up')
    expect(shape).not.toContain('chart-grow')
    expect(shape).not.toContain('play')
    expect(shape).toContain('shape-morph')
    const text = ids(effectsFor({ category: 'presentation', trigger: 'auto', types: ['text'] }))
    expect(text).toEqual(expect.arrayContaining(['count-up', 'typewriter', 'highlighter']))
    expect(text).not.toContain('shape-morph')
    const media = ids(effectsFor({ category: 'presentation', trigger: 'click', types: ['media'] }))
    expect(media).toEqual(expect.arrayContaining(['play', 'pause', 'stop', 'fade']))
  })
})

describe('search', () => {
  const fr: Record<string, string> = { Rise: 'Montée', 'Fly in from left': 'Entrée par la gauche' }
  const translate = (k: string) => fr[k] ?? k

  it('search matches the UI language and English', () => {
    expect(ids(searchRows(EFFECT_ROWS, 'montee', translate))).toEqual(['rise'])
    expect(ids(searchRows(EFFECT_ROWS, 'MONTÉE', translate))).toEqual(['rise'])
    expect(ids(searchRows(EFFECT_ROWS, 'entree gauche', translate))).toEqual(['fly-left'])
    expect(ids(searchRows(EFFECT_ROWS, 'fly left', translate))).toContain('fly-left')
    expect(ids(searchRows(EFFECT_ROWS, 'confetti', translate))).toContain('confetti')
    expect(ids(searchRows(EFFECT_ROWS, 'wet paper', translate))).toEqual(['ink-bleed'])
    expect(searchRows(EFFECT_ROWS, '  ', translate)).toHaveLength(EFFECT_ROWS.length)
    expect(searchRows(EFFECT_ROWS, 'zzzz', translate)).toEqual([])
  })
})
