// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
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

  it('starts a new song from a starter that plays: chords and accompaniment, no melody', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, context())
    const doc = parseMusicFile((await handle.save()).bytes)
    expect(doc.global).toMatchObject({ key: 'C major', timeSig: [4, 4] })
    const bars = doc.sections.flatMap((s) => s.bars)
    expect(bars).toHaveLength(8)
    expect(bars.map((b) => b.chords?.map((c) => c.symbol).join(' '))).toEqual([
      'C',
      'G',
      'Am',
      'F',
      'C',
      'G',
      'Am',
      'F',
    ])
    expect(doc.tracks.map((t) => t.id)).toEqual([
      'melody',
      'pad',
      'arp',
      'bass',
      'kick',
      'snare',
      'hat',
    ])
    // the melody is empty: every bar a rest
    expect(bars.every((b) => (b.notes.melody ?? []).every((e) => e.pitch === null))).toBe(true)
    // and the editor says so, with the example song a click away
    expect(host.querySelector('.music-banner')?.textContent).toContain(en.emptyMelody)
    expect(host.querySelector('.music-banner button')?.textContent?.trim()).toBe(en.openExample)
    handle.dispose()
  })

  it('starts a new song, names it from its title and exports WAV', async () => {
    const ctx = context()
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, ctx)
    expect(ctx.onTitle).toHaveBeenCalledWith(`${en.untitledTitle}.gladmusic`)
    expect(await handle.undo!()).toBe(false)
    const saved = await handle.save()
    const doc = parseMusicFile(saved.bytes)
    expect(doc.sections[0]!.bars).toHaveLength(8)
    expect(handle.exportFormats!().map((f) => f.id)).toEqual(['musicxml', 'mid', 'wav'])
    const wav = await handle.exportAs!('wav')
    expect(wav.name).toBe(`${en.untitledTitle}.wav`)
    expect(new TextDecoder().decode(wav.bytes.subarray(0, 4))).toBe('RIFF')
    expect(wav.bytes.length).toBeGreaterThan(44_100 * 4 * 8)
    handle.dispose()
  })
})

describe('music score view', () => {
  it('music editor opens in the full score and remembers the view per document', async () => {
    localStorage.clear()
    const open = async (id: string) => {
      const host = document.body.appendChild(document.createElement('div'))
      const handle = await mountEditor(host, context({ ...musicFile(sampleBytes), id }))
      const button = (name: string) =>
        [...host.querySelectorAll<HTMLButtonElement>('.music-views button')].find(
          (b) => b.textContent?.trim() === name,
        )!
      return { handle, button }
    }
    // no stored choice: the full score
    const first = await open('song-1')
    expect(first.button(en.viewFull).getAttribute('aria-pressed')).toBe('true')
    first.button(en.viewMelody).click()
    flushSync()
    expect(first.button(en.viewMelody).getAttribute('aria-pressed')).toBe('true')
    first.handle.dispose()
    // the same document opens in the melody score again; another one in the full score
    const again = await open('song-1')
    expect(again.button(en.viewMelody).getAttribute('aria-pressed')).toBe('true')
    again.handle.dispose()
    const other = await open('song-2')
    expect(other.button(en.viewFull).getAttribute('aria-pressed')).toBe('true')
    other.handle.dispose()
  })
})
