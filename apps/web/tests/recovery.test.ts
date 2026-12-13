// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { RecoveryQueue, hasRecoveryChanges, saveBeforeClose } from '../src/recovery'
import type { OfficeFile } from '@gladoffice/platform'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('recovery ordering regressions', () => {
  it('waits for an in-flight snapshot before deleting discarded recovery', async () => {
    const queue = new RecoveryQueue()
    const write = deferred()
    const events: string[] = []
    const snapshot = queue.run(async () => {
      events.push('write-start')
      await write.promise
      events.push('write-end')
    })
    const discard = queue.discard(async () => {
      events.push('delete')
    })
    await queue.run(async () => {
      events.push('unexpected-new-write')
    })
    expect(events).toEqual(['write-start'])
    write.resolve()
    await Promise.all([snapshot, discard])
    expect(events).toEqual(['write-start', 'write-end', 'delete'])
    await queue.run(async () => {
      events.push('resurrect')
    })
    expect(events).not.toContain('resurrect')
  })

  it('coalesces concurrent local snapshots but resumes with newer edits after a save', async () => {
    const queue = new RecoveryQueue()
    const write = deferred()
    const events: string[] = []
    const first = queue.run(async () => {
      await write.promise
      events.push('old-recovery')
    })
    const second = queue.run(async () => {
      events.push('duplicate')
    })
    expect(second).toBe(first)
    const save = queue.pause().then(() => {
      events.push('disk-save')
    })
    write.resolve()
    await save
    expect(events).toEqual(['old-recovery', 'disk-save'])
    queue.resume()
    await queue.run(async () => {
      events.push('newer-edit-recovery')
    })
    expect(events).toEqual(['old-recovery', 'disk-save', 'newer-edit-recovery'])
  })

  it('keeps a tab open when the user edits while a successful save is pending', async () => {
    const saved = deferred()
    let dirty = false
    const closing = saveBeforeClose(
      async () => {
        await saved.promise
        return true
      },
      () => dirty,
    )
    dirty = true
    saved.resolve()
    expect(await closing).toBe(false)
  })

  it('keeps canceled and failed saves open and closes a clean successful save', async () => {
    expect(
      await saveBeforeClose(
        async () => false,
        () => false,
      ),
    ).toBe(false)
    expect(
      await saveBeforeClose(
        async () => true,
        () => false,
      ),
    ).toBe(true)
  })

  it('retains a usable recovery queue when deletion fails', async () => {
    const queue = new RecoveryQueue()
    await expect(
      queue.discard(async () => {
        throw new Error('Storage denied')
      }),
    ).rejects.toThrow('Storage denied')
    let retried = false
    await queue.run(async () => {
      retried = true
    })
    expect(retried).toBe(true)
  })

  it('never snapshots after the document is closed', async () => {
    const queue = new RecoveryQueue()
    queue.close()
    queue.resume()
    let ran = false
    await queue.run(async () => {
      ran = true
    })
    expect(ran).toBe(false)
  })

  it('a save waiting for a recovery copy asks the editor to stop it', async () => {
    const write = deferred()
    let stops = 0
    const queue = new RecoveryQueue(() => {
      stops++
      write.resolve()
    })
    await queue.pause()
    queue.resume()
    expect(stops).toBe(0)
    void queue.run(() => write.promise)
    await queue.pause()
    expect(stops).toBe(1)
  })
})

describe('recovery discovery', () => {
  const original: OfficeFile = {
    id: 'file',
    name: 'note.md',
    bytes: new Uint8Array([1, 2]),
    mimeType: 'text/markdown',
    lastModified: Date.UTC(2099, 0, 1),
  }
  it('detects differing bytes even if the original filesystem timestamp is in the future', () => {
    expect(
      hasRecoveryChanges(original, { ...original, bytes: new Uint8Array([1, 3]), lastModified: 1 }),
    ).toBe(true)
  })
  it('does not report identical content with a new timestamp as unsaved', () => {
    expect(
      hasRecoveryChanges(original, { ...original, bytes: new Uint8Array([1, 2]), lastModified: 1 }),
    ).toBe(false)
  })
  it('surfaces an orphaned untitled recovery without an original or session record', () => {
    expect(hasRecoveryChanges(undefined, original)).toBe(true)
    expect(hasRecoveryChanges(original, undefined)).toBe(false)
  })
})
