// SPDX-License-Identifier: Apache-2.0
import { SLIP, typeBase } from './musicxml-notes'
import { child, number, value, type Xml } from './musicxml-xml'

/** the longest bar the format holds: 16 whole notes, in ticks */
export const LONGEST_BAR = 16 * 192

/**
 * The measures of a score's only part, each one longer than a bar can be (chant is often one
 * measure) split between its notes (docs/spec/music/interchange.md, MusicXML). One that steps
 * back for a second voice stays as it is.
 */
export function splitLongMeasures(
  measures: Xml[],
  split: (index: number, count: number) => void,
): Xml[] {
  let divisions = 1
  return measures.flatMap((measure, mi) => {
    const cuts = [0]
    let from = 0
    let at = 0
    // the last place to cut: its time, and the child after the note before it
    let place = { at: 0, index: 0 }
    let after = 0
    /** where the tuplet being read ends: one span of its unit from its first note */
    let tupletEnd = 0
    for (const [i, node] of measure.children.entries()) {
      if (node.name === 'attributes') divisions = number(node, 'divisions', divisions)
      if (!['note', 'forward'].includes(node.name) || child(node, 'grace')) continue
      const before = after
      after = i + 1
      if (child(node, 'chord')) continue
      const ratio = child(node, 'time-modification')
      // cut only where no tuplet is open; the grace notes before the note go with it
      if (node.name === 'note' && (!ratio || at > tupletEnd - SLIP)) {
        place = { at, index: before }
        const unit = typeBase(value(ratio, 'normal-type') || value(node, 'type')) ?? 4
        tupletEnd = at + (192 * number(ratio, 'normal-notes')) / unit
      }
      at += (number(node, 'duration') * 48) / divisions
      if (at - from < LONGEST_BAR + SLIP) continue
      if (place.at === from) return [measure]
      cuts.push(place.index)
      from = place.at
    }
    if (cuts.length === 1 || child(measure, 'backup')) return [measure]
    split(mi, cuts.length)
    // implicit: irregular by declaration, so its length is not reported again
    const attrs = { ...measure.attrs, implicit: 'yes' }
    return cuts.map((cut, k) => ({
      ...measure,
      attrs,
      children: measure.children.slice(cut, cuts[k + 1]),
    }))
  })
}
