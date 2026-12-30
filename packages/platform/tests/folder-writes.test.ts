// SPDX-License-Identifier: Apache-2.0
// The writes of a folder save with a fault at every step (docs/spec/gladdoc.md, Write).
import { describe, expect, it } from 'vitest'
import { writeAll, type FolderFiles } from '../src/folder-writes'

type Disk = Record<string, string>
/** a manifest here is the list of the texts it names */
const manifest = (...names: string[]) => names.join(' ')
const OLD: Disk = {
  'a.gdt': 'old a',
  'b.gdt': 'old b',
  'p.gdt': 'old p',
  'q.gdt': 'old q',
  'media/1.png': 'one',
  'document.json': manifest('a.gdt', 'b.gdt', 'p.gdt', 'q.gdt', 'media/1.png'),
}
const NEW: Disk = {
  'a.gdt': 'new a',
  'b.gdt': 'new b',
  'n.gdt': 'new n',
  'media/2.png': 'two',
  'document.json': manifest('a.gdt', 'b.gdt', 'n.gdt', 'media/2.png'),
}
const bytes = (text: string) => new TextEncoder().encode(text)
const complete = (disk: Disk, version: Disk) =>
  Object.entries(version).every(([path, text]) => disk[path] === text)
const missing = (disk: Disk) =>
  disk['document.json']!.split(' ').filter((path) => disk[path] === undefined)

/** `refused`: the step was not done; `done`: it was, and the drive still reported a failure */
type Fault = 'refused' | 'done'

/** One save, `fault` deciding on each step by its number and path; what is on the disk after it. */
async function save(fault: (step: number, path: string, op: string) => Fault | undefined) {
  const disk: Disk = { ...OLD }
  let steps = 0
  const step = (op: string, path: string, change: () => void) => {
    const kind = fault(steps++, path, op)
    if (kind !== 'refused') change()
    if (kind) throw new Error(`${op} ${path} failed`)
  }
  const put = (op: string) => async (path: string, content: Uint8Array) =>
    step(op, path, () => void (disk[path] = new TextDecoder().decode(content)))
  const files: FolderFiles = {
    read: async (path) => {
      step('read', path, () => {})
      if (disk[path] === undefined) throw new DOMException(path, 'NotFoundError')
      return bytes(disk[path])
    },
    create: put('create'),
    write: put('write'),
    remove: async (path) => step('remove', path, () => void delete disk[path]),
  }
  const order = ['a.gdt', 'b.gdt', 'media/2.png', 'n.gdt', 'document.json']
  const writes = order.map((path) => ({ path, bytes: bytes(NEW[path]!), fresh: !(path in OLD) }))
  const error = await writeAll(files, writes, [], ['media/1.png', 'p.gdt', 'q.gdt']).then(
    () => undefined,
    (reason: Error) => reason,
  )
  return { disk, steps, error }
}

describe.each<Fault>(['refused', 'done'])('a folder save whose failed step was %s', (kind) => {
  it('one fault at any step leaves a complete version', async () => {
    const whole = await save(() => undefined)
    expect(whole.disk).toEqual(NEW)
    for (let at = 0; at < whole.steps; at++) {
      const { disk, error } = await save((step) => (step === at ? kind : undefined))
      expect(complete(disk, error ? OLD : NEW), `step ${at}: ${error?.message}`).toBe(true)
      // nothing is left that a later save would refuse as someone else's
      if (error && kind === 'refused') expect(disk).toEqual(OLD)
    }
  })

  it('two faults at any steps leave no manifest whose texts are missing', async () => {
    let unsaid = 0
    for (let first = 0; ; first++) {
      const { steps, error: one } = await save((step) => (step === first ? kind : undefined))
      if (first >= steps) break
      for (let second = first + 1; second < steps; second++) {
        const { disk, error } = await save((n) => (n === first || n === second ? kind : undefined))
        expect(missing(disk), `steps ${first} and ${second}: ${one?.message}`).toEqual([])
        const either = complete(disk, OLD) || complete(disk, NEW)
        if (!either && !/could not be put back/.test(error?.message ?? '')) unsaid++
      }
    }
    expect(unsaid).toBe(0)
  })
})

it.each(Object.keys(OLD).filter((path) => !path.startsWith('media/')))(
  '%s in use for the whole save leaves the folder as it was',
  async (held) => {
    const { disk, error } = await save((_, path, op) =>
      path === held && op !== 'read' ? 'refused' : undefined,
    )
    expect(error?.message).toMatch(/failed$/)
    expect(disk).toEqual(OLD)
  },
)

it('a text that cannot be read stops the save before anything is touched', async () => {
  const ops: string[] = []
  const { disk, error } = await save((_, path, op) => {
    ops.push(op)
    return path === 'q.gdt' ? 'refused' : undefined
  })
  expect(error?.message).toBe('read q.gdt failed')
  expect(new Set(ops)).toEqual(new Set(['read']))
  expect(disk).toEqual(OLD)
})
