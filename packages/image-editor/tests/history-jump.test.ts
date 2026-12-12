// SPDX-License-Identifier: Apache-2.0
// The History panel's click (docs/spec/image-editor.md, History panel).
import { describe, expect, it } from 'vitest'
import { PictureDoc } from '../src/doc'
import { jump } from '../src/history-jump'
import { solid } from './harness'

function painted() {
  const doc = new PictureDoc(2, 2, solid(2, 2, [0, 0, 0, 255]))
  for (const value of [10, 20, 30]) doc.edit('brush', (p) => p.data.fill(value))
  const revisions = doc.history.steps.map((step) => doc.history.revisionOf(step))
  return { doc, revisions, value: () => doc.layer.pixels.data[0] }
}

describe('history jump', () => {
  it('a jump reaches the clicked step back and forward, and the opening state', () => {
    const { doc, revisions, value } = painted()
    jump(doc, revisions[0]!)
    expect([doc.history.position, value()]).toEqual([1, 10])
    jump(doc, revisions[2]!)
    expect([doc.history.position, value()]).toEqual([3, 30])
    jump(doc, doc.history.baseRevision)
    expect([doc.history.position, value()]).toEqual([0, 0])
  })

  it('a jump to a revision the history no longer holds changes nothing', () => {
    const { doc, revisions } = painted()
    jump(doc, revisions[2]! + 1)
    expect(doc.history.position).toBe(3)
  })

  it('a jump outside the queue turn changes nothing', () => {
    const { doc, revisions } = painted()
    doc.inTurn = () => false
    // a development build throws on the write the queue does not own
    expect(() => jump(doc, revisions[0]!)).toThrow()
    doc.inTurn = undefined
    expect(doc.history.position).toBe(3)
  })
})
