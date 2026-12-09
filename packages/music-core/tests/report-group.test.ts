// SPDX-License-Identifier: Apache-2.0
// The Conversion report groups repeated notes (docs/spec/music/interchange.md).
import { describe, expect, it } from 'vitest'
import { groupReport, measureRanges, type InterchangeNote } from '../src'

describe('grouped interchange report', () => {
  it('groupReport puts one note per kind, part and what, with its measures', () => {
    const chords: InterchangeNote[] = Array.from({ length: 28 }, (_, i) => ({
      kind: 'dropped',
      part: 'Verse',
      measure: i + 1,
      what: 'chord symbols dropped',
    }))
    const report: InterchangeNote[] = [
      { kind: 'dropped', what: 'song metadata other than the title is not represented' },
      ...chords,
      { kind: 'approximated', part: 'Verse', measure: 4, what: 'repeats written out' },
      { kind: 'dropped', part: 'Chorus', measure: 2, what: 'chord symbols dropped' },
      { kind: 'approximated', part: 'Verse', measure: 9, what: 'repeats written out' },
      { kind: 'approximated', part: 'Verse', measure: 9, what: 'repeats written out' },
    ]
    expect(groupReport(report)).toEqual([
      {
        kind: 'dropped',
        what: 'song metadata other than the title is not represented',
        measures: [],
      },
      {
        kind: 'dropped',
        part: 'Verse',
        what: 'chord symbols dropped',
        measures: chords.map((n) => n.measure),
      },
      { kind: 'approximated', part: 'Verse', what: 'repeats written out', measures: [4, 9] },
      { kind: 'dropped', part: 'Chorus', what: 'chord symbols dropped', measures: [2] },
    ])
  })

  it('measureRanges joins runs of measures', () => {
    expect(measureRanges([1, 2, 3, 4, 7, 9, 10, 10])).toBe('1–4, 7, 9–10')
    expect(measureRanges([5])).toBe('5')
    expect(measureRanges([])).toBe('')
  })
})
