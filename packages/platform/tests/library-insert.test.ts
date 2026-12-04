// SPDX-License-Identifier: Apache-2.0
// The one write gate of library inserts (docs/spec/libraries.md, 3, Late completions).
import { describe, expect, it, vi } from 'vitest'
import type { EditorHandle, LibraryInsertItem } from '../src/types'
import { deliverLibraryItem, prepareLibraryStep, runLibraryStep } from '../src/library-insert'

const item: LibraryInsertItem = { library: 'sounds', sound: 'pop', name: 'Pop' }
const handle = (insertLibraryItem: EditorHandle['insertLibraryItem']): EditorHandle => ({
  save: vi.fn(),
  dispose: vi.fn(),
  ...(insertLibraryItem ? { insertLibraryItem } : {}),
})

describe('deliverLibraryItem', () => {
  it('the step runs only while the file is writable, right after the preparation', async () => {
    const step = vi.fn(() => true)
    let writable = true
    let release!: () => void
    const prepared = new Promise<void>((done) => (release = done))
    const editor = handle(async () => {
      await prepared
      return step
    })
    const taken = deliverLibraryItem(editor, item, () => writable)
    // another window takes the file while the item is prepared
    writable = false
    release()
    expect(await taken).toBe(false)
    expect(step).not.toHaveBeenCalled()

    writable = true
    expect(await deliverLibraryItem(editor, item, () => writable)).toBe(true)
    expect(step).toHaveBeenCalledOnce()

    // a tab read-only from the start is never asked to prepare
    const prepare = vi.fn(() => step)
    expect(await deliverLibraryItem(handle(prepare), item, () => false)).toBe(false)
    expect(prepare).not.toHaveBeenCalled()
  })

  it('anything but a step that answers true is refused', async () => {
    const answers: EditorHandle['insertLibraryItem'][] = [
      () => false,
      () => undefined as never,
      async () => {
        throw new Error('undecodable')
      },
      () => () => false,
      () => () => undefined as never,
      () => () => {
        throw new Error('bad markup')
      },
    ]
    for (const answer of answers)
      expect(await deliverLibraryItem(handle(answer), item, () => true)).toBe(false)
    expect(await deliverLibraryItem(handle(undefined), item, () => true)).toBe(false)
  })

  it('a step that is not run or does not take the item is cancelled, its preparation put back', async () => {
    // review r5: a PDF's edit session entered for the item is left again
    const cancel = vi.fn()
    const step = Object.assign(
      vi.fn(() => true),
      { cancel },
    )
    let writable = true
    const editor = handle(async () => {
      writable = false
      return step
    })
    expect(await deliverLibraryItem(editor, item, () => writable)).toBe(false)
    expect(step).not.toHaveBeenCalled()
    expect(cancel).toHaveBeenCalledOnce()
    const refusing = Object.assign(() => false, { cancel: vi.fn() })
    expect(runLibraryStep(refusing, true)).toBe(false)
    expect(refusing.cancel).toHaveBeenCalledOnce()
    const taking = Object.assign(() => true, { cancel: vi.fn() })
    expect(runLibraryStep(taking, true)).toBe(true)
    expect(taking.cancel).not.toHaveBeenCalled()
    // a frame prepares first, then runs the step on the shell's answer
    expect(
      await prepareLibraryStep(
        handle(() => false),
        item,
      ),
    ).toBeNull()
  })
})
