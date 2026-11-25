// SPDX-License-Identifier: Apache-2.0
// The desktop app's installed font files (docs/spec/font-embedding.md, section 8).
import { afterEach, describe, expect, it } from 'vitest'
import { desktopFontReader } from '../src/desktop-fonts'

const g = globalThis as Record<string, unknown>
afterEach(() => {
  delete g.__TAURI_INTERNALS__
})

describe('desktopFontReader', () => {
  it('is missing outside the desktop app', () => {
    expect(desktopFontReader()).toBeNull()
  })

  it('reads a face through font_file, an empty answer being none', async () => {
    const calls: unknown[] = []
    g.__TAURI_INTERNALS__ = {
      async invoke(command: string, args: { family: string }) {
        calls.push([command, args])
        return args.family === 'Lora' ? new Uint8Array([0, 1, 0, 0]).buffer : new ArrayBuffer(0)
      },
    }
    const read = desktopFontReader()!
    expect(await read({ family: 'Lora', bold: true, italic: false })).toEqual(
      new Uint8Array([0, 1, 0, 0]),
    )
    expect(await read({ family: 'Nope', bold: false, italic: false })).toBeNull()
    expect(calls[0]).toEqual(['font_file', { family: 'Lora', bold: true, italic: false }])
  })
})
