// SPDX-License-Identifier: Apache-2.0
// One save contract for every editor (docs/spec/agent-rpc.md, One save contract).
import { describe, expect, it } from 'vitest'
import { createSaveCounter } from '../src/save-counter'
import type { OfficeFile } from '../src/types'

const file = (name: string): OfficeFile => ({
  id: 'f',
  name,
  bytes: new TextEncoder().encode(name),
  mimeType: 'text/plain',
  lastModified: 1,
})

describe('save counter', () => {
  it('an edit made while a save writes keeps the document unsaved', () => {
    const reports: number[] = []
    const counter = createSaveCounter((revision) => reports.push(revision), {
      file: file('a.txt'),
    })
    counter.changed()
    // already unsaved: the second change is reported all the same
    const capture = counter.stamp(file('a.txt'))
    counter.changed()
    expect(reports).toEqual([1, 2])
    expect(counter.saved(capture, capture.revision)).toBe(false)
    expect(counter.dirty).toBe(true)
    // the shell hears the counter again
    expect(reports).toEqual([1, 2, 2])
  })

  it('a save of an older capture marks nothing saved', () => {
    const counter = createSaveCounter(() => {})
    counter.changed()
    const older = counter.stamp(file('one.txt'))
    counter.changed()
    const newer = counter.stamp(file('two.txt'))
    expect(counter.saved(older, older.revision)).toBe(false)
    expect(counter.saved(newer, undefined)).toBe(false)
    expect(counter.dirty).toBe(true)
    expect(counter.saved(newer, newer.revision)).toBe(true)
    expect(counter.dirty).toBe(false)
  })

  it('the saved file comes back only while nothing changed', () => {
    const opened = file('opened.txt')
    const counter = createSaveCounter(() => {}, { file: opened })
    expect(counter.unchanged()).toBe(opened)
    counter.changed()
    expect(counter.unchanged()).toBeUndefined()
    const capture = counter.stamp(file('saved.txt'))
    expect(counter.saved(capture, capture.revision)).toBe(true)
    expect(counter.unchanged()).toBe(capture)
    counter.changed()
    expect(counter.unchanged()).toBeUndefined()
    // an opened file that exists nowhere yet is unsaved from the start
    const copy = createSaveCounter(() => {}, { file: opened, unsaved: true })
    expect(copy.dirty).toBe(true)
    expect(copy.unchanged()).toBeUndefined()
  })
})
