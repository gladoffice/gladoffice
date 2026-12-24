// SPDX-License-Identifier: Apache-2.0
// The subtitle op catalogue (docs/spec/subtitles.md, 8).
import { describe, expect, it } from 'vitest'
import { readDocument, writeDocument, type SubtitleDoc } from '../src/document'
import {
  applySubtitleOps,
  checkSubtitles,
  describeSubtitles,
  subtitleOpCatalogBody,
} from '../src/ops'

const SRT = `1
00:00:01,000 --> 00:00:03,000
One two

2
00:00:04,000 --> 00:00:06,000
<i>Three</i>

3
00:00:07,000 --> 00:00:08,000
Four
`
const doc = readDocument(SRT, 'srt')
const run = (ops: unknown[], from: SubtitleDoc = doc) => {
  const result = applySubtitleOps(from, ops)
  if ('failure' in result) throw new Error(result.failure.error)
  return result
}
const failure = (ops: unknown[]) => {
  const result = applySubtitleOps(doc, ops)
  return 'failure' in result ? result.failure : undefined
}

describe('subtitle ops', () => {
  it('every op of the catalogue runs, by its example or here', () => {
    const batch = [
      { op: 'setCue', id: 1, text: 'One two three' },
      { op: 'addCue', start: 3.2, end: 3.8, text: 'New' },
      { op: 'splitCue', id: 1, first: 'One' },
      { op: 'mergeCues', ids: [1, 5] },
      { op: 'deleteCues', ids: [3] },
      { op: 'replaceText', find: 'three', replace: '3' },
      { op: 'shift', seconds: 1, from: 2 },
      { op: 'stretch', factor: 2 },
      {
        op: 'sync',
        points: [
          { id: 1, start: 1 },
          { id: 2, start: 4 },
        ],
      },
      { op: 'sortCues' },
    ]
    expect(new Set(batch.map((op) => op.op))).toEqual(
      new Set(subtitleOpCatalogBody().ops.map((entry) => entry.op)),
    )
    const { doc: after, records } = run(batch)
    expect(records.map((r) => [r.cues, r.id])).toEqual([
      [1, undefined],
      [1, 4],
      [2, 5],
      [2, undefined],
      [1, undefined],
      [2, undefined],
      [1, undefined],
      [3, undefined],
      [3, undefined],
      [0, undefined],
    ])
    expect(after.cues.map((c) => c.text)).toEqual(['One\ntwo 3', 'New', '<i>3</i>'])
  })

  it('a batch changes nothing when one op is refused, and says which and why', () => {
    const bad = failure([
      { op: 'shift', seconds: 1 },
      { op: 'setCue', id: 9, text: 'x' },
    ])
    expect(bad).toMatchObject({ index: 1, op: 'setCue', reason: 'target_not_found' })
    expect(writeDocument(doc)).toBe(SRT)
    expect(failure([{ op: 'shfit', seconds: 1 }])).toMatchObject({ did_you_mean: 'shift' })
    expect(failure([{ op: 'shift', second: 1 }])?.error).toContain('did you mean "seconds"')
    expect(failure([{ op: 'shift', seconds: -2 }])?.error).toBe('a cue would start before 0')
    expect(failure([{ op: 'setCue', id: 1, end: 0.5 }])?.error).toContain('not after the start')
    expect(failure([{ op: 'splitCue', id: 1, first: 'Two' }])?.reason).toBe('target_not_found')
    expect(failure([{ op: 'shift', seconds: 1, ids: [1], from: 2 }])?.error).toContain('not both')
    expect(failure([{ op: 'replaceText', find: 'zzz', replace: '' }])?.reason).toBe(
      'target_not_found',
    )
  })

  it('reads a part and says where to go on', () => {
    const part = describeSubtitles(doc, { from: 2, count: 1 })
    expect(part).toMatchObject({ format: 'srt', cues: 3, seconds: 8, more: { from: 3 } })
    expect(part.content).toEqual([
      { id: 2, start: 4, end: 6, text: '<i>Three</i>', plain: 'Three', charsPerSecond: 3 },
    ])
    expect(describeSubtitles(doc).more).toBeUndefined()
  })

  it('a finding is a sentence', () => {
    const { doc: late } = run([{ op: 'shift', seconds: -1.5, ids: [2] }])
    expect(checkSubtitles(late).map((issue) => issue.message)).toEqual([
      'the next cue starts 500 ms before this one ends',
    ])
  })
})
