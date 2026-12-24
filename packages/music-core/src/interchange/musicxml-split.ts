// SPDX-License-Identifier: Apache-2.0
import { child, number, type Xml } from './musicxml-xml'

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
    for (const [i, node] of measure.children.entries()) {
      if (node.name === 'attributes') divisions = number(node, 'divisions', divisions)
      if (node.name === 'note' && child(node, 'chord')) after = i + 1
      if (child(node, 'chord') || child(node, 'grace')) continue
      // on a 16th note, so not inside a tuplet
      if (node.name === 'note' && at % 12 === 0) place = { at, index: after }
      at += (number(node, 'duration') * 48) / divisions
      if (node.name === 'note') after = i + 1
      if (at - from <= LONGEST_BAR) continue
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
