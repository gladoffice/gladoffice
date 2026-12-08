// SPDX-License-Identifier: Apache-2.0
// Code & Text's Compare with file on disk (docs/spec/editors/code-text.md, Compare).
import { expect, it } from 'vitest'
import { createPlatform } from '../src/platform'
import type { BrowserFileHandle } from '../src/types'
import { MemoryStorage } from './memory-storage'

function fileHandle(name: string, text: string): BrowserFileHandle & { text: string } {
  return {
    name,
    text,
    async getFile() {
      return new File([this.text], name, { type: 'text/plain' })
    },
    async createWritable() {
      return { write: async () => {}, close: async () => {} }
    },
  }
}

it("diskReader reads a file's handle again and has none without one", async () => {
  const platform = createPlatform({ storage: new MemoryStorage() })
  const handle = fileHandle('notes.txt', 'one\n')
  const [opened] = await platform.files.openHandles([handle])
  const read = platform.files.diskReader?.(opened!.id)
  expect(read).toBeTypeOf('function')
  handle.text = 'two\n'
  expect(new TextDecoder().decode(await read!())).toBe('two\n')

  const dropped = await platform.files.fromFile(new File(['x'], 'drop.txt'))
  expect(platform.files.diskReader?.(dropped.id)).toBeUndefined()
  expect(platform.files.diskReader?.('unknown')).toBeUndefined()
})
