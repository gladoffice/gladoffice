// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Add background music (docs/spec/editors.md, Background music): the dialog opened on a page
// that already has music.
import { fireEvent, render } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@gladoffice/music-library', () => ({
  LibraryFiles: class {
    piece = async (id: string) => JSON.stringify({ title: id })
  },
  queryLibrary: async () => ({
    pieces: [{ id: 'rain', name: 'Rain', styleName: 'Lo-fi', seconds: 30 }],
  }),
}))
vi.mock('@gladoffice/music-library/view', () => ({
  PreviewPlayer: class {
    current = null
    status = 'idle'
    toggle() {}
    prepare() {}
    stop() {}
    dispose() {}
  },
}))

import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import { backgroundMusicElement, type MusicSource } from '../../media/backgroundMusic'
import BackgroundMusicDialog from './BackgroundMusicDialog.svelte'

afterEach(() => document.body.replaceChildren())

const SCORE = `data:application/vnd.gladoffice.music+json;base64,${btoa('{"title":"edited"}')}`
const TRIM = { start: 2, end: 20, fadeIn: 1, fadeOut: 3, length: 60 }

/** a page whose background music is `source`, and the dialog opened on it */
function dialogOn(source: MusicSource) {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
  editor.setBackgroundMusic(
    backgroundMusicElement({
      src: 'data:audio/mpeg;base64,AA==',
      mimeType: 'audio/mpeg',
      source,
      options: { volume: 0.5, loop: true },
      pageWidth: 1000,
      page: [],
    }),
  )
  render(BackgroundMusicDialog)
  const field = (name: string) =>
    document.querySelector<HTMLInputElement>(`[data-music-${name}]`)!.value
  const chosen = () => document.querySelector('[data-music-chosen]')?.textContent?.trim()
  return { field, chosen }
}

it('the dialog shows the suffixed name when a score is stored and the plain name otherwise', async () => {
  const edited = dialogOn({ piece: 'canon', name: 'Canon in D', score: SCORE, trim: TRIM })
  expect(edited.chosen()).toBe('Canon in D (edited)')
  // it reopens with the music's own trim, fades and volume
  expect(edited.field('start')).toBe('2')
  expect(edited.field('end')).toBe('20')
  expect(edited.field('fade-in')).toBe('1')
  expect(edited.field('fade-out')).toBe('3')
  expect(edited.field('volume')).toBe('50')

  // choosing another piece shows its plain name
  const choose = await vi.waitFor(() => {
    const button = document.querySelector<HTMLButtonElement>('[data-music-choose]')
    if (!button) throw new Error('no library list yet')
    return button
  })
  await fireEvent.click(choose)
  expect(edited.chosen()).toBe('Rain')
  document.body.replaceChildren()

  const plain = dialogOn({ piece: 'canon', name: 'Canon in D', trim: TRIM })
  expect(plain.chosen()).toBe('Canon in D')
})
