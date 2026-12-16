// SPDX-License-Identifier: Apache-2.0
// Save reads the score back (format-ops.md, File format); a new song whose sounds are kept
// in this session never opened a file with them, so the check of kept voices is not loaded
// yet (File format › Kept instrument sounds). This file must not import voice-check.ts.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { EditorContext } from '@gladoffice/platform'
import { keepsSounds, parseMusicFile } from '@gladoffice/music-core'
import { mountEditor } from '../src/index'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => ({
    font: '',
    measureText: (text: string) => ({
      width: text.length * 10,
      actualBoundingBoxAscent: 8,
      actualBoundingBoxDescent: 2,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: 10,
      fontBoundingBoxAscent: 10,
      fontBoundingBoxDescent: 3,
    }),
  })) as unknown as HTMLCanvasElement['getContext']
})
afterEach(() => document.body.replaceChildren())

describe('kept sounds', () => {
  it('saves a new song after Keep the instrument sounds is turned on', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, {
      lang: 'en',
      platform: {} as EditorContext['platform'],
      onDirty: vi.fn(),
      onTitle: vi.fn(),
      onPlaying: vi.fn(),
      request: vi.fn(),
      exportFile: vi.fn(async () => true),
    })
    host.querySelector<HTMLButtonElement>('[data-command="music.tab.master"]')!.click()
    flushSync()
    const keep = host.querySelector<HTMLInputElement>('[data-command="music.keepSounds"]')!
    keep.checked = true
    keep.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    const saved = await handle.save()
    const { loadVoiceCheck } = await import('@gladoffice/music-core')
    await loadVoiceCheck()
    expect(keepsSounds(parseMusicFile(saved.bytes))).toBe(true)
    handle.dispose()
  })
})
