// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { parseMusicFile } from '@gladoffice/music-core'
import { mountEditor } from '../src/index'
import sample from '../../../fixtures/music/morning-light.gladmusic?raw'
import { en } from '../src/strings'

const sampleBytes = new TextEncoder().encode(sample)

function context(file?: OfficeFile): EditorContext {
  return {
    file,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
}
const musicFile = (bytes: Uint8Array): OfficeFile => ({
  id: 'f1',
  name: 'song.gladmusic',
  bytes,
  mimeType: 'application/vnd.gladoffice.music+json',
  lastModified: 1,
})

afterEach(() => document.body.replaceChildren())

describe('music editor', () => {
  it('saves an unedited score byte for byte', async () => {
    const original = musicFile(sampleBytes)
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, context(original))
    expect(await handle.save()).toBe(original)
    expect(handle.saveFormats!()).toEqual([
      {
        id: 'gladmusic',
        extensions: ['gladmusic'],
        mimeType: 'application/vnd.gladoffice.music+json',
      },
    ])
    expect(host.querySelector('.music-panel')).not.toBeNull()
    handle.dispose()
  })

  it('refuses a file that is not a score, saying why', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    await expect(
      mountEditor(
        host,
        context(musicFile(new TextEncoder().encode('{"format":"gladmusic","schema":9}'))),
      ),
    ).rejects.toThrow(/could not be opened as a music score: schema: unsupported schema version 9/)
  })

  it('starts a new song, names it from its title and exports WAV', async () => {
    const ctx = context()
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, ctx)
    expect(ctx.onTitle).toHaveBeenCalledWith(`${en.untitledTitle}.gladmusic`)
    expect(await handle.undo!()).toBe(false)
    const saved = await handle.save()
    const doc = parseMusicFile(saved.bytes)
    expect(doc.sections[0]!.bars).toHaveLength(4)
    expect(handle.exportFormats!().map((f) => f.id)).toEqual(['wav'])
    const wav = await handle.exportAs!('wav')
    expect(wav.name).toBe(`${en.untitledTitle}.wav`)
    expect(new TextDecoder().decode(wav.bytes.subarray(0, 4))).toBe('RIFF')
    expect(wav.bytes.length).toBeGreaterThan(44_100 * 4 * 8)
    handle.dispose()
  })
})
