// SPDX-License-Identifier: Apache-2.0
// One save contract for every editor (docs/spec/agent-rpc.md, One save contract).
import { describe, expect, it } from 'vitest'
import { createSaveCounter } from '../src/save-counter'

describe('save counter', () => {
  it('every change is heard with its counter, also one made while already unsaved', () => {
    const reports: number[] = []
    const counter = createSaveCounter((revision) => reports.push(revision))
    expect(counter.revision).toBe(0)
    counter.changed()
    counter.changed()
    expect(reports).toEqual([1, 2])
    expect(counter.revision).toBe(2)
  })
})
