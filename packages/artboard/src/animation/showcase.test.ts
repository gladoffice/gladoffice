// SPDX-License-Identifier: Apache-2.0
// The motion showcase (docs/spec/motion.md, 9.12): every registered effect, camera move
// and transition is in it, labelled, and every page plays.
// @vitest-environment jsdom
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseGladOfficeFile } from '../export/gladoffice-file'
import type { ArtboardDocument, CanvasElement, TextElement } from '../types'
import { samplePage } from './sample'
import {
  NO_NAMES,
  SHOWCASE_KEYS,
  idsIn,
  motionShowcase,
  namesFrom,
  registryIds,
  showcaseFile,
} from './showcase/index'
import { bundledNames } from './showcase/names'
import { buildTimeline, pageContext } from './timeline'

const docs = motionShowcase(NO_NAMES)

const texts = (doc: ArtboardDocument) => {
  const out: string[] = []
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'text') out.push((el as TextElement).text)
      if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of doc.pages) visit(p.elements)
  return out
}

describe('motion showcase', () => {
  it('every registered effect, camera move and transition is in the showcase', () => {
    const want = registryIds()
    const seen = {
      effects: new Set<string>(),
      camera: new Set<string>(),
      transitions: new Set<string>(),
    }
    for (const { doc } of docs) {
      const ids = idsIn(doc)
      ids.effects.forEach((id) => seen.effects.add(id))
      ids.camera.forEach((id) => seen.camera.add(id))
      ids.transitions.forEach((id) => seen.transitions.add(id))
    }
    expect(want.effects.filter((id) => !seen.effects.has(id))).toEqual([])
    expect(want.camera.filter((id) => !seen.camera.has(id))).toEqual([])
    expect(want.transitions.filter((id) => !seen.transitions.has(id))).toEqual([])
    // the slides carry every element effect but hover and scroll, each on its own cell
    const slides = docs.find((d) => d.key === 'slides')!.doc
    const onSlides = idsIn(slides).effects
    const website = idsIn(docs.find((d) => d.key === 'website')!.doc).effects
    for (const id of want.effects) expect(onSlides.includes(id) || website.includes(id)).toBe(true)
    // every transition has a slide titled with its id, every camera move too
    const titles = slides.pages.map((p) => p.elements.find((e) => e.id === 'title') as TextElement)
    for (const id of want.transitions) expect(titles.some((t) => t.text === id)).toBe(true)
    for (const id of want.camera) expect(titles.some((t) => t.text === `Camera: ${id}`)).toBe(true)
    expect(docs.map((d) => d.key)).toEqual([...SHOWCASE_KEYS])
  })

  it('the showcase documents survive saving and reopening', () => {
    for (const { doc } of docs) {
      const file = showcaseFile(doc)
      expect(file.name).toMatch(/^Motion showcase · .+\.glad$/)
      const back = parseGladOfficeFile(file.text)
      expect(idsIn(back)).toEqual(idsIn(doc))
      expect(back.pages.map((p) => p.elements.length)).toEqual(
        doc.pages.map((p) => p.elements.length),
      )
      expect(back.kind).toBe(doc.kind)
    }
  })

  it('every showcase page builds its timeline and samples without errors', () => {
    const played = new Set<string>()
    for (const { doc } of docs)
      for (const page of doc.pages) {
        const ctx = pageContext(doc, page)
        const t = buildTimeline(page, ctx)
        for (const s of [
          ...t.auto,
          ...t.clicks.flat(),
          ...(t.loops ?? []),
          ...(t.hover ?? []),
          ...(t.scroll ?? []),
          ...(t.camera ?? []),
        ])
          played.add(s.effect)
        for (const at of [0, 700, 4000, 30000])
          expect(() => samplePage(page, at, ctx)).not.toThrow()
        expect(() => samplePage(page, 0, { ...ctx, final: true })).not.toThrow()
      }
    // the media effects are steps without motion; everything else compiles to a step
    const silent = new Set(['play', 'pause', 'stop'])
    const want = registryIds()
    expect(
      [...want.effects, ...want.camera].filter((id) => !silent.has(id) && !played.has(id)),
    ).toEqual([])
  })

  it('cells play one after another', () => {
    const slides = docs.find((d) => d.key === 'slides')!.doc
    const page = slides.pages.find((p) => p.id === 'fx-1')!
    const auto = page.elements
      .flatMap((el) => (el.animation ? [el.animation] : []))
      .filter((a) => a.trigger === 'auto')
      .sort((a, b) => a.order - b.order)
    expect(auto.length).toBeGreaterThan(4)
    // the first waits for the transition; each later one starts after the one before ends
    expect(auto[0]!.delay).toBe(600)
    for (let i = 1; i < auto.length; i++) expect(auto[i]!.delay).toBe(auto[i - 1]!.duration + 350)
    // every cell is numbered and labelled with its effect's id
    const labels = page.elements.filter((e) => e.id.endsWith('-label')) as TextElement[]
    expect(labels.length).toBe(page.elements.filter((e) => e.id.endsWith('-card')).length)
    expect(labels[0]!.text).toMatch(/^1\. [a-z0-9-]+$/)
  })

  it('loops keep going in the showcase', () => {
    const slides = docs.find((d) => d.key === 'slides')!.doc
    for (const page of slides.pages)
      for (const el of page.elements) {
        const a = el.animation
        if (a && 'stop' in (a.params ?? {})) expect(a.params!.stop).toBe(0)
      }
  })

  it('the names come from the Animate panel catalogue when it is there, else the ids', () => {
    const named = motionShowcase(
      namesFrom({
        EFFECT_ROWS: [{ id: 'fade', group: 'entrance', label: 'Gentle fade' }],
        TRANSITION_ROWS: [{ id: 'push', group: 'transition', label: 'Push along' }],
        GROUP_ORDER: ['entrance'],
        GROUP_LABEL: { entrance: 'Entrances' },
      }),
    )
    const all = texts(named[0]!.doc)
    expect(all).toContain('Gentle fade')
    expect(all).toContain('Push along')
    expect(all.some((t) => t.startsWith('Entrances'))).toBe(true)
    // without a catalogue: the ids alone
    const plain = texts(docs[0]!.doc)
    expect(plain).not.toContain('Gentle fade')
    expect(plain.some((t) => /^\d+\. fade$/.test(t))).toBe(true)
  })

  it('the app finds the catalogue in its own build, when there is one', () => {
    const there = existsSync(join(dirname(fileURLToPath(import.meta.url)), 'catalogue.ts'))
    expect(bundledNames().label('fade') !== undefined).toBe(there)
  })

  it('the same registry gives the same files', () => {
    const again = motionShowcase(NO_NAMES)
    expect(again.map((d) => showcaseFile(d.doc).text)).toEqual(
      docs.map((d) => showcaseFile(d.doc).text),
    )
  })
})
