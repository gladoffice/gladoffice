// SPDX-License-Identifier: Apache-2.0
// A clef that changes inside a piece, drawn and edited (docs/spec/music/format-ops.md, Clef changes).
import { flushSync } from 'svelte'
import { describe, expect, it, vi } from 'vitest'
import { applyMusicOps, newScore, type MusicDoc } from '@gladoffice/music-core'
import { firstPitch } from '../src/entry'
import { layoutScore } from '../src/full-score'
import { drawSystem } from '../src/notation'
import { open, score, setupEditor } from './editor-open'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))
setupEditor()

const edited = (doc: MusicDoc, ops: object[]) => {
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw new Error(result.failure.error)
  return result.doc
}
const from = (bar: number, clef: string | null, track = 'melody') => ({
  op: 'setTrackClef',
  track,
  clef,
  section: 'a',
  bar,
})
const draw = (doc: MusicDoc, width = 2000) =>
  layoutScore(doc, width, false).map(({ spec }) => {
    const target = document.body.appendChild(document.createElement('div'))
    return { spec, target, bars: drawSystem(target, spec) }
  })
const clefSizes = (target: Element) =>
  [...target.querySelectorAll('.vf-clef text')].map((e) => parseFloat(e.getAttribute('font-size')!))

describe('music clef changes on the score', () => {
  it('a changed clef stands small before the bar line and moves the notes after it', () => {
    const doc = edited(score(), [from(2, 'bass')])
    const [plain] = draw(score())
    const [system] = draw(doc)
    const { target, bars } = system!
    // two staves' opening clefs and one small one, before the end of bar 1
    const sizes = clefSizes(target)
    expect(sizes).toHaveLength(3)
    expect(Math.min(...sizes)).toBeCloseTo((Math.max(...sizes) * 2) / 3, 0)
    const small = [...target.querySelectorAll('.vf-clef text')][sizes.indexOf(Math.min(...sizes))]!
    const x = Number(small.getAttribute('x'))
    const last = bars[0]!.staves[0]!.events.at(-1)!
    expect(x).toBeGreaterThan(last.box.x + last.box.w)
    expect(x).toBeLessThan(bars[1]!.x)
    expect(bars.map((b) => b.staves.map((s) => s.clef))).toEqual(
      [
        ['treble', 'treble'],
        ['bass', 'treble'],
        ['bass', 'treble'],
      ].map(([a]) => [a, bars[0]!.staves[1]!.clef]),
    )
    // twelve steps between the treble's and the bass clef's lines
    const place = (d: typeof system, bar: number) => {
      const staff = d!.bars[bar]!.staves[0]!
      return staff.events[0]!.heads[0]! - staff.top
    }
    expect(place(system, 0)).toBeCloseTo(place(plain, 0), 3)
    expect(place(plain, 1) - place(system, 1)).toBeCloseTo(12 * 5, 3)
  })

  it('a line that starts in the changed clef has it in full, and the line before warns of it', () => {
    const doc = edited(score(), [from(3, 'bass')])
    const systems = draw(doc, 420)
    const at = systems.findIndex((s) => s.spec.bars[0]!.bar === 3)
    expect(at).toBeGreaterThan(0)
    expect(systems[at]!.spec.staves[0]!.clef).toBe('bass')
    expect(new Set(clefSizes(systems[at]!.target)).size).toBe(1)
    expect(new Set(clefSizes(systems[at - 1]!.target)).size).toBe(2)
  })

  it('a key signature in the middle of a line stands on the lines of the clef that holds', () => {
    const sharp = (clef: string) => {
      const doc = edited(score(), [
        from(2, clef),
        { op: 'setBar', section: 'a', bar: 2, key: 'G major' },
      ])
      const { target, bars } = draw(doc)[0]!
      const sign = target.querySelector('.vf-keysignature text')!
      return Number(sign.getAttribute('y')) - bars[1]!.staves[0]!.top
    }
    // F sharp: the treble clef's top line, the bass clef's fourth
    expect(sharp('bass') - sharp('treble')).toBeCloseTo(10, 3)
  })

  it('a score without a change is laid out as before', () => {
    expect(JSON.stringify(layoutScore(score(), 900, false))).not.toMatch(/clefs|endClefs/)
  })

  it('the first typed letter lands on the clef that holds in its bar', () => {
    const doc = edited(newScore(), [from(2, 'tenor')])
    expect(firstPitch(doc, 'melody', { section: 'a', bar: 1, note: 1 })).toBe(71)
    expect(firstPitch(doc, 'melody', { section: 'a', bar: 2, note: 1 })).toBe(57)
    expect(firstPitch(doc, 'melody', { section: 'a', bar: 4, note: 1 })).toBe(57)
  })

  it("the bar menu's Clef from here sets a clef and takes it away, one undo step each", async () => {
    const { host, controller } = await open()
    const rows = (role: string) => [
      ...host.querySelectorAll<HTMLButtonElement>(`.music-menu [role="${role}"]`),
    ]
    const clefs = () => {
      host
        .querySelectorAll('.music-bar-number')[1]!
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
      flushSync()
      const row = host.querySelector<HTMLButtonElement>(
        '[data-command="music.barMenu.clefFromHere"]',
      )!
      expect(row.textContent).toBe(`Clef from here · ${controller.doc.tracks[0]!.name}`)
      row.click()
      flushSync()
      return rows('menuitemradio')
    }
    const before = controller.doc
    const choices = clefs()
    expect(choices.map((c) => c.textContent)).toEqual([
      'Treble clef',
      'Bass clef',
      'Alto clef',
      'Tenor clef',
      'As before',
    ])
    expect(choices.at(-1)!.getAttribute('aria-checked')).toBe('true')
    choices[1]!.click()
    flushSync()
    expect(rows('menuitem')).toHaveLength(0)
    expect(controller.doc.sections[0]!.bars.map((b) => b.clefs)).toEqual([
      undefined,
      { melody: 'bass' },
      undefined,
    ])
    const again = clefs()
    expect(again[1]!.getAttribute('aria-checked')).toBe('true')
    again.at(-1)!.click()
    flushSync()
    expect(controller.doc.sections[0]!.bars[1]!.clefs).toBeUndefined()
    controller.undo()
    expect(controller.doc.sections[0]!.bars[1]!.clefs).toEqual({ melody: 'bass' })
    controller.undo()
    expect(controller.doc.sections).toEqual(before.sections)
  })
})
