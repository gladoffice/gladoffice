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
/** a capture of `name` as it is now */
const take = (counter: ReturnType<typeof createSaveCounter>, name: string) =>
  counter.capture(
    () => name,
    (state) => file(state),
  )

describe('save counter', () => {
  it('an edit made while a save writes keeps the document unsaved', async () => {
    const reports: number[] = []
    const counter = createSaveCounter((revision) => reports.push(revision), {
      file: file('a.txt'),
    })
    counter.changed()
    // already unsaved: the second change is reported all the same
    const capture = await take(counter, 'a.txt')
    counter.changed()
    expect(reports).toEqual([1, 2])
    expect(counter.saved(capture, capture.revision)).toBe(false)
    expect(counter.dirty).toBe(true)
    // the shell hears the counter again
    expect(reports).toEqual([1, 2, 2])
  })

  it('a save of an older capture marks nothing saved', async () => {
    const counter = createSaveCounter(() => {})
    counter.changed()
    const older = await take(counter, 'one.txt')
    counter.changed()
    const newer = await take(counter, 'two.txt')
    expect(counter.saved(older, older.revision)).toBe(false)
    expect(counter.saved(newer, undefined)).toBe(false)
    expect(counter.dirty).toBe(true)
    expect(counter.saved(newer, newer.revision)).toBe(true)
    expect(counter.dirty).toBe(false)
  })

  it('the saved file comes back only while nothing changed', async () => {
    const opened = file('opened.txt')
    const counter = createSaveCounter(() => {}, { file: opened })
    expect(counter.unchanged()).toBe(opened)
    counter.changed()
    expect(counter.unchanged()).toBeUndefined()
    const capture = await take(counter, 'saved.txt')
    expect(counter.saved(capture, capture.revision)).toBe(true)
    expect(counter.unchanged()).toBe(capture)
    counter.changed()
    expect(counter.unchanged()).toBeUndefined()
    // an opened file that exists nowhere yet is unsaved from the start
    const copy = createSaveCounter(() => {}, { file: opened, unsaved: true })
    expect(copy.dirty).toBe(true)
    expect(copy.unchanged()).toBeUndefined()
  })

  it('an undo back to the saved place gives the saved file back, and the counter still counts it', async () => {
    // Codex r15 P2.3: which bytes a Save writes follows the document's place in its history
    // (a float WAV, a JPEG's EXIF, an SVG comment kept); the counter gates the unsaved state
    const opened = file('opened.txt')
    let place = 0
    const counter = createSaveCounter(() => {}, { file: opened, position: () => [place] })
    place = 1
    counter.changed()
    expect(counter.unchanged()).toBeUndefined()
    place = 0
    counter.changed()
    expect(counter.dirty).toBe(true)
    expect(counter.unchanged()).toBe(opened)
    // saved as a capture of that place: clean again
    const capture = await counter.capture(
      () => counter.unchanged()!,
      (same) => same,
    )
    expect(capture.bytes).toBe(opened.bytes)
    expect(counter.saved(capture, capture.revision)).toBe(true)
    expect(counter.dirty).toBe(false)
    // a later save moves the mark: the opened place is no longer the saved file's
    place = 2
    counter.changed()
    const second = await take(counter, 'second.txt')
    expect(counter.saved(second, second.revision)).toBe(true)
    place = 0
    counter.changed()
    expect(counter.unchanged()).toBeUndefined()
    place = 2
    counter.changed()
    expect(counter.unchanged()).toBe(second)
  })

  it('a capture reads its counter and its snapshot at once, before it awaits', async () => {
    // Codex r11 P1.1: a change made while the bytes are encoded is in neither
    const counter = createSaveCounter(() => {})
    let text = 'one'
    counter.changed()
    let finish!: () => void
    const encoding = new Promise<void>((done) => (finish = done))
    const capture = counter.capture(
      () => text,
      async (state) => {
        await encoding
        return file(state)
      },
    )
    text = 'two'
    counter.changed()
    finish()
    const taken = await capture
    expect(new TextDecoder().decode(taken.bytes)).toBe('one')
    expect(taken.revision).toBe(1)
    expect(counter.saved(taken, taken.revision)).toBe(false)
  })

  it('input the snapshot commits is in the capture and its counter', async () => {
    // Codex r12 P1.1: a field still being typed in is committed by the snapshot, counted
    const counter = createSaveCounter(() => {})
    let text = 'one'
    const taken = await counter.capture(
      () => {
        text = 'one two'
        counter.changed()
        return text
      },
      (state) => file(state),
    )
    expect(new TextDecoder().decode(taken.bytes)).toBe('one two')
    expect(taken.revision).toBe(1)
    expect(counter.saved(taken, taken.revision)).toBe(true)
  })
})
