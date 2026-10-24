// SPDX-License-Identifier: Apache-2.0
// The Marks tools (docs/spec/music.md, Editing marks): each control as set_expression ops.
import { describe, expect, it } from 'vitest'
import { applyMusicOps, newScore, type MusicDoc, type NoteEvent } from '@gladoffice/music-core'
import {
  addSlur,
  addWords,
  nextRehearsal,
  removeSlurs,
  removeWord,
  setDynamic,
  setHairpin,
  setOrnament,
  setOttava,
  setRehearsal,
  setTechnique,
  setTremolo,
  slurSpans,
  toggleSlur,
  type MarkOp,
  type MarkTarget,
} from '../src/marks'
import type { Address } from '../src/controller.svelte'

const q = (pitch: number | null): NoteEvent => ({ pitch, dur: { base: 4 } })

function score(): MusicDoc {
  const doc = newScore()
  doc.sections[0]!.bars[0]!.notes.melody = [q(60), q(62), q(64), q(65)]
  doc.sections[0]!.bars[1]!.notes.melody = [q(67), q(null), q(69), q(71)]
  return doc
}
const at = (bar: number, note: number): Address => ({ section: 'a', bar, note })
const target = (doc: MusicDoc, ...selected: Address[]): MarkTarget => ({
  doc,
  track: 'melody',
  selected,
})
/** every event from `from` to `to` in bars 1-2 */
function range(doc: MusicDoc, from: Address, to: Address): MarkTarget {
  const all = [1, 2].flatMap((bar) => [1, 2, 3, 4].map((note) => at(bar, note)))
  const i = all.findIndex((a) => a.bar === from.bar && a.note === from.note)
  const j = all.findIndex((a) => a.bar === to.bar && a.note === to.note)
  return target(doc, ...all.slice(i, j + 1))
}
function apply(doc: MusicDoc, ops: MarkOp[] | null): MusicDoc {
  expect(ops).not.toBeNull()
  const result = applyMusicOps(doc, ops!)
  if ('failure' in result) throw new Error(result.failure.error)
  return result.doc
}
const ev = (doc: MusicDoc, bar: number, note: number) =>
  doc.sections[0]!.bars[bar - 1]!.notes.melody![note - 1]!

describe('music marks tools', () => {
  it('music marks: a slur runs from the first selected note to the last with a free number', () => {
    let doc = score()
    ev(doc, 1, 1).slur = { start: [1] }
    ev(doc, 1, 2).slur = { end: [1] }
    doc = apply(doc, addSlur(range(doc, at(1, 2), at(2, 1))))
    expect(ev(doc, 1, 2).slur).toEqual({ end: [1], start: [2] })
    expect(ev(doc, 2, 1).slur).toEqual({ end: [2] })
    expect(slurSpans(doc, 'melody').map((s) => s.n)).toEqual([1, 2])
    expect(addSlur(target(doc, at(1, 1)))).toBeNull()
  })

  it('music marks: remove slur takes both ends of every slur touching the selection', () => {
    let doc = score()
    doc = apply(doc, addSlur(range(doc, at(1, 1), at(1, 3))))
    doc = apply(doc, addSlur(range(doc, at(1, 4), at(2, 3))))
    doc = apply(doc, removeSlurs(target(doc, at(2, 3))))
    expect(ev(doc, 1, 4).slur).toBeUndefined()
    expect(ev(doc, 2, 3).slur).toBeUndefined()
    expect(ev(doc, 1, 1).slur).toEqual({ start: [1] })
  })

  it('music marks: S toggles the slur over exactly the selection', () => {
    let doc = score()
    const sel = range(doc, at(1, 1), at(1, 4))
    doc = apply(doc, toggleSlur(sel))
    expect(slurSpans(doc, 'melody')).toHaveLength(1)
    doc = apply(doc, toggleSlur({ ...sel, doc }))
    expect(slurSpans(doc, 'melody')).toHaveLength(0)
    expect(ev(doc, 1, 1).slur).toBeUndefined()
  })

  it('music marks: tremolo and ornaments go on every selected note, rests skipped', () => {
    let doc = score()
    doc = apply(doc, setTremolo(range(doc, at(2, 1), at(2, 3)), '2'))
    expect(ev(doc, 2, 1).trem).toEqual({ marks: 2 })
    expect(ev(doc, 2, 2).trem).toBeUndefined()
    expect(ev(doc, 2, 3).trem).toEqual({ marks: 2 })
    doc = apply(doc, setTremolo(target(doc, at(2, 1)), 'unmeasured'))
    expect(ev(doc, 2, 1).trem).toEqual({ marks: 3, unmeasured: true })
    doc = apply(doc, setTremolo(target(doc, at(2, 1)), 'none'))
    expect(ev(doc, 2, 1).trem).toBeUndefined()
    expect(setTremolo(target(doc, at(2, 2)), '1')).toBeNull()

    doc = apply(doc, setOrnament(target(doc, at(1, 1)), 'trillLine'))
    expect(ev(doc, 1, 1).orn).toEqual({ type: 'trill', upper: 62, line: true })
    doc = apply(doc, setOrnament(target(doc, at(1, 1)), 'mordent'))
    expect(ev(doc, 1, 1).orn).toEqual({ type: 'mordent', lower: 59 })
    doc = apply(doc, setOrnament(target(doc, at(1, 1)), 'none'))
    expect(ev(doc, 1, 1).orn).toBeUndefined()
  })

  it('music marks: a level dynamic marks the first note, an accent every selected note', () => {
    let doc = score()
    doc = apply(doc, setDynamic(range(doc, at(1, 1), at(1, 3)), 'ppp'))
    expect(ev(doc, 1, 1).dyn).toBe('ppp')
    expect(ev(doc, 1, 2).dyn).toBeUndefined()
    doc = apply(doc, setDynamic(range(doc, at(1, 2), at(1, 3)), 'sfz'))
    expect([ev(doc, 1, 2).dyn, ev(doc, 1, 3).dyn]).toEqual(['sfz', 'sfz'])
    doc = apply(doc, setDynamic(target(doc, at(1, 1)), 'none'))
    expect(ev(doc, 1, 1).dyn).toBeUndefined()
  })

  it('music marks: pizz. and arco mark the first selected note', () => {
    let doc = score()
    doc = apply(doc, setTechnique(range(doc, at(1, 2), at(1, 4)), 'pizz'))
    expect(ev(doc, 1, 2).tech).toBe('pizz')
    expect(ev(doc, 1, 3).tech).toBeUndefined()
    doc = apply(doc, setTechnique(target(doc, at(2, 1)), 'arco'))
    expect(ev(doc, 2, 1).tech).toBe('arco')
    doc = apply(doc, setTechnique(target(doc, at(1, 2)), 'none'))
    expect(ev(doc, 1, 2).tech).toBeUndefined()
  })

  it('music marks: 8va spans the selection and ends on the next event', () => {
    let doc = score()
    doc = apply(doc, setOttava(range(doc, at(1, 3), at(2, 1)), '8va'))
    expect(ev(doc, 1, 3).ottava).toBe('8va')
    expect(ev(doc, 2, 2).ottava).toBe('end')
    doc = apply(doc, setOttava(range(doc, at(1, 3), at(2, 1)), 'none'))
    expect(ev(doc, 1, 3).ottava).toBeUndefined()
    expect(ev(doc, 2, 2).ottava).toBeUndefined()
    // to the end of the score: no end mark
    doc = apply(doc, setOttava(target(doc, at(2, 4)), '8vb'))
    expect(ev(doc, 2, 4).ottava).toBe('8vb')
  })

  it('music marks: a hairpin or text crescendo spans the selection', () => {
    let doc = score()
    doc = apply(doc, setHairpin(range(doc, at(1, 1), at(1, 4)), 'cresc'))
    expect(ev(doc, 1, 1).hairpin).toBe('cresc')
    expect(ev(doc, 1, 4).hairpin).toBe('end')
    doc = apply(doc, setHairpin(range(doc, at(1, 1), at(1, 4)), 'dimText'))
    expect(ev(doc, 1, 1)).toMatchObject({
      hairpin: 'dim',
      hairpinText: { text: 'dim.', dashes: true },
    })
    doc = apply(doc, setHairpin(range(doc, at(1, 1), at(1, 4)), 'cresc'))
    expect(ev(doc, 1, 1).hairpinText).toBeUndefined()
    doc = apply(doc, setHairpin(range(doc, at(1, 1), at(1, 4)), 'none'))
    expect(ev(doc, 1, 1).hairpin).toBeUndefined()
    expect(ev(doc, 1, 4).hairpin).toBeUndefined()
  })

  it('music marks: expression words and rehearsal marks at the first selected note', () => {
    let doc = score()
    const sel = target(doc, at(1, 2))
    doc = apply(doc, addWords(sel, 'dolce'))
    doc = apply(doc, addWords({ ...sel, doc }, ' molto espressivo '))
    expect(ev(doc, 1, 2).words).toEqual(['dolce', 'molto espressivo'])
    expect(addWords({ ...sel, doc }, 'dolce')).toEqual([])
    expect(addWords({ ...sel, doc }, '  ')).toBeNull()
    doc = apply(doc, removeWord({ ...sel, doc }, 'dolce'))
    expect(ev(doc, 1, 2).words).toEqual(['molto espressivo'])

    expect(nextRehearsal(doc, 'melody')).toBe('A')
    doc = apply(doc, setRehearsal({ ...sel, doc }, nextRehearsal(doc, 'melody')))
    expect(ev(doc, 1, 2).rehearsal).toBe('A')
    expect(nextRehearsal(doc, 'melody')).toBe('B')
    doc = apply(doc, setRehearsal({ ...sel, doc }, ''))
    expect(ev(doc, 1, 2).rehearsal).toBeUndefined()
  })
})
