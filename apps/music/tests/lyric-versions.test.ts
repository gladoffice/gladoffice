// SPDX-License-Identifier: Apache-2.0
// The Lyrics menu of the Marks tab (docs/spec/music/editor.md, Lyrics entry › Lyric versions).
import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { applyMusicOps, type MusicDoc } from '@gladoffice/music-core'
import { en } from '../src/strings'
import { lyricLangOf, versionLabel } from '../src/lyric-versions'
import { open, score, setupEditor } from './editor-open'
import { entries, pick } from './select-helpers'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))

setupEditor()

/** The test score with an English and a German version, the first note sung in both. */
function sung(): MusicDoc {
  const result = applyMusicOps(score(), [
    { op: 'addLyricVersion', lang: 'en' },
    { op: 'addLyricVersion', lang: 'de', name: 'Fest' },
    { op: 'setLyric', section: 'a', bar: 1, note: 1, text: 'Hap' },
    { op: 'setLyric', section: 'a', bar: 1, note: 1, version: 'de', text: 'Zum' },
  ])
  if ('failure' in result) throw new Error(result.failure.error)
  return result.doc
}

async function marks(doc: MusicDoc) {
  const opened = await open(doc)
  const tab = [...opened.host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
    (b) => b.textContent?.trim() === en.marks,
  )!
  tab.click()
  flushSync()
  // the Lyrics menu is the shared Select (an action Select: it keeps showing the shown version)
  const menu = () => opened.host.querySelector<HTMLButtonElement>('.music-lyric-versions')!
  const choose = (value: string) => pick(menu(), value)
  const drawn = () =>
    [...opened.host.querySelectorAll('.vf-music-lyrics text')].map((t) => t.textContent)
  return { ...opened, menu, choose, drawn }
}

describe('music lyric versions', () => {
  it('lyric languages and labels follow the interface language', () => {
    expect(lyricLangOf('zh-TW')).toBe('zh-Hant')
    expect(lyricLangOf('de')).toBe('de')
    expect(versionLabel({ lang: 'de', name: 'Fest' }, 'en')).toBe('German · Fest')
    expect(versionLabel({ lang: 'zh-Hant' }, 'en')).toBe('Traditional Chinese')
  })

  it('the Lyrics menu lists the versions and choosing one shows it in one undo step', async () => {
    const { menu, choose, controller, key } = await marks(sung())
    const options = entries(menu()).map((o) => [o.value, o.label])
    expect(options.slice(0, 2)).toEqual([
      ['en', 'English'],
      ['de', 'German · Fest'],
    ])
    expect(menu().value).toBe('en')
    choose('de')
    expect(controller.doc.lyrics!.default).toBe('de')
    expect(menu().value).toBe('de')
    key('z', { ctrlKey: true })
    expect(controller.doc.lyrics!.default).toBe('en')
  })

  it('New version copies the shown words in the chosen language', async () => {
    const { host, choose, controller } = await marks(sung())
    choose(':new')
    const form = host.querySelector<HTMLFormElement>('form.music-lyric-version-form')!
    pick(form.querySelector<HTMLButtonElement>('[role="combobox"]')!, 'fr')
    form.querySelector<HTMLInputElement>('input')!.value = 'Fête'
    form.requestSubmit()
    flushSync()
    expect(controller.doc.lyrics).toEqual({
      default: 'fr',
      versions: {
        en: { lang: 'en' },
        de: { lang: 'de', name: 'Fest' },
        fr: { lang: 'fr', name: 'Fête' },
      },
    })
    const first = controller.doc.sections[0]!.bars[0]!.notes.melody![0]!
    expect(first.lyric!.map((l) => `${l.version}:${l.text}`)).toEqual([
      'en:Hap',
      'de:Zum',
      'fr:Hap',
    ])
  })

  it('Rename and Delete act on the shown version', async () => {
    const { host, choose, controller } = await marks(sung())
    choose(':rename')
    const form = host.querySelector<HTMLFormElement>('form.music-lyric-version-form')!
    form.querySelector<HTMLInputElement>('input')!.value = 'Party'
    form.requestSubmit()
    flushSync()
    expect(controller.doc.lyrics!.versions.en).toEqual({ lang: 'en', name: 'Party' })
    choose(':delete')
    expect(Object.keys(controller.doc.lyrics!.versions)).toEqual(['de'])
    expect(controller.doc.lyrics!.default).toBe('de')
  })

  it('a version whose id is an action word is chosen, and Rename stays on its version', async () => {
    const doc = applyMusicOps(sung(), [{ op: 'addLyricVersion', lang: 'fr', id: 'delete' }])
    if ('failure' in doc) throw new Error(doc.failure.error)
    const { host, choose, controller } = await marks(doc.doc)
    choose('delete')
    expect(controller.doc.lyrics!.default).toBe('delete')
    expect(Object.keys(controller.doc.lyrics!.versions)).toEqual(['en', 'de', 'delete'])
    // choosing another version closes the rename form, so it never renames that one
    choose(':rename')
    expect(host.querySelector('form.music-lyric-version-form')).not.toBeNull()
    choose('de')
    expect(host.querySelector('form.music-lyric-version-form')).toBeNull()
    expect(controller.doc.lyrics!.versions.de).toEqual({ lang: 'de', name: 'Fest' })
  })

  it('the first syllable of a song without words adds a version in the interface language', async () => {
    const { host, controller, key, surface } = await open(score())
    surface.focus()
    key('ArrowRight')
    key('l')
    await vi.waitFor(() => expect(host.querySelector('.music-lyric-field')).not.toBeNull())
    const input = host.querySelector<HTMLInputElement>('.music-lyric-field')!
    input.value = 'la'
    key('Enter', {}, input)
    expect(controller.doc.lyrics).toEqual({ default: 'en', versions: { en: { lang: 'en' } } })
    expect(controller.doc.sections[0]!.bars[0]!.notes.melody![0]!.lyric).toEqual([
      { text: 'la', version: 'en' },
    ])
    // one undo step takes the syllable and the version away together
    key('z', { ctrlKey: true })
    expect(controller.doc.lyrics).toBeUndefined()
  })

  it('the score draws the default version alone', async () => {
    const { choose, drawn } = await marks(sung())
    expect(drawn()).toContain('Hap')
    expect(drawn()).not.toContain('Zum')
    choose('de')
    // the score draws again on its next frame
    await vi.waitFor(() => expect(drawn()).toContain('Zum'))
    expect(drawn()).not.toContain('Hap')
  })
})
