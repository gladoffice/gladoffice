// SPDX-License-Identifier: Apache-2.0
// Deleting many bars waits for the dock's Allow once (docs/spec/ai.md, Confirming
// destructive actions); the predicate reads the score and changes nothing.
import { describe, expect, it } from 'vitest'
import { applyMusicOps, newScore } from '@gladoffice/music-core'
import { deletedBars } from '../src/agent/surface'

function score(bars: number) {
  const result = applyMusicOps(
    newScore(),
    Array.from({ length: bars }, () => ({ op: 'add_bar', section: 'a' })),
  )
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.doc
}

describe('music destructive predicate', () => {
  it('music asks before deleting all or many bars', () => {
    const doc = score(12)
    const size = doc.sections.find((section) => section.id === 'a')!.bars.length
    const deleteAll = Array.from({ length: size - 1 }, () => ({
      op: 'delete_bar',
      section: 'a',
      bar: 1,
    }))
    expect(deletedBars(doc, { ops: deleteAll })).toEqual({
      kind: 'delete-content',
      count: size - 1,
    })
    expect(
      deletedBars(doc, { ops: [{ op: 'clear_bars', section: 'a', bar: 1, toBar: 8 }] }),
    ).toEqual({ kind: 'delete-content', count: 8 })
    expect(deletedBars(doc, { ops: [{ op: 'delete_section', section: 'a' }] })).toEqual({
      kind: 'delete-content',
      count: size,
    })
    // a bar or two of a long score runs at once
    expect(deletedBars(doc, { ops: [{ op: 'delete_bar', section: 'a', bar: 2 }] })).toBeNull()
    expect(
      deletedBars(doc, { ops: [{ op: 'set_note', section: 'a', bar: 1, note: 1 }] }),
    ).toBeNull()
  })

  it('music asks before deleting every bar of a short score', () => {
    const doc = score(0)
    const size = doc.sections[0]!.bars.length
    const ops = Array.from({ length: size - 1 }, () => ({ op: 'delete_bar', section: 'a', bar: 1 }))
    expect(size).toBeGreaterThan(1)
    expect(deletedBars(doc, { ops })).toMatchObject({ kind: 'delete-content' })
  })
})
