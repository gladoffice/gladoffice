// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Add background music (docs/spec/editors.md, Background music): the dialog opened on a page
// that already has music.
import { fireEvent, render as mount } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@gladoffice/music-library', () => ({
  LibraryFiles: class {
    piece = async (id: string) => writeMusicText(newScore(id))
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
    render = render
  },
}))
const render = vi.hoisted(() =>
  vi.fn(async (_doc: unknown, _progress?: (done: number) => void) => ({
    left: new Float32Array(240).fill(1),
    right: new Float32Array(240).fill(1),
    sampleRate: 4,
  })),
)
vi.mock('@gladoffice/music/audio-encode', () => ({
  encodeAudio: async () => new Uint8Array([1, 2, 3]),
}))

import { newScore, writeMusicText } from '@gladoffice/music-core'
import { editor } from '../../store/editorStore.svelte'
import type { MediaElement } from '../../types'
import { createDocument } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import { clearToast, lastToast } from '../../../dev/src/toasts'
import {
  backgroundMusicElement,
  isBackgroundMusic,
  scoreDataUrl,
  type MusicSource,
} from '../../media/backgroundMusic'
import BackgroundMusicDialog from './BackgroundMusicDialog.svelte'

afterEach(() => document.body.replaceChildren())

const SCORE = `data:application/vnd.gladoffice.music+json;base64,${btoa(writeMusicText(newScore('edited')))}`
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
  const { unmount } = mount(BackgroundMusicDialog)
  const field = (name: string) =>
    document.querySelector<HTMLInputElement>(`[data-music-${name}]`)!.value
  const chosen = () => document.querySelector('[data-music-chosen]')?.textContent?.trim()
  return { field, chosen, unmount }
}

it('the dialog shows the suffixed name when a score was edited and the plain name otherwise', async () => {
  const edited = dialogOn({
    piece: 'canon',
    name: 'Canon in D',
    score: SCORE,
    edited: true,
    trim: TRIM,
  })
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
  expect(choose.querySelector('.name')!.getAttribute('title')).toBe('Rain')
  expect(choose.querySelector('.piece-style')!.getAttribute('title')).toBe('Lo-fi')
  expect(document.querySelector('[data-music-chosen]')!.getAttribute('title')).toBe('Rain')
  document.body.replaceChildren()

  const plain = dialogOn({ piece: 'canon', name: 'Canon in D', trim: TRIM })
  expect(plain.chosen()).toBe('Canon in D')
  document.body.replaceChildren()
  // a score stored when the piece was added is not an edit
  const kept = dialogOn({ piece: 'canon', name: 'Canon in D', score: SCORE, trim: TRIM })
  expect(kept.chosen()).toBe('Canon in D')
})

it('adding library music stores its score in the document', async () => {
  const { chosen } = dialogOn({ piece: 'canon', name: 'Canon in D', trim: TRIM })
  const choose = await vi.waitFor(() => {
    const button = document.querySelector<HTMLButtonElement>('[data-music-choose]')
    if (!button) throw new Error('no library list yet')
    return button
  })
  await fireEvent.click(choose)
  expect(chosen()).toBe('Rain')
  await fireEvent.click(document.querySelector('[data-music-apply]')!)
  await vi.waitFor(() =>
    expect((editor.page.elements.find(isBackgroundMusic) as MediaElement).music?.piece).toBe(
      'rain',
    ),
  )
  const music = (editor.page.elements.find(isBackgroundMusic) as MediaElement).music!
  // the library's file as it is now, byte for byte, not marked as edited
  expect(music.score).toBe(scoreDataUrl(writeMusicText(newScore('rain'))))
  expect(music.edited).toBeUndefined()
})

it('a document plays its stored score after the library piece changes', async () => {
  // the page's music stored its score when it was added; the library's canon is another now
  dialogOn({ piece: 'canon', name: 'Canon in D', score: SCORE, trim: TRIM })
  render.mockClear()
  await fireEvent.click(document.querySelector('[data-music-apply]')!)
  await vi.waitFor(() =>
    expect(render).toHaveBeenCalledWith(newScore('edited'), expect.any(Function)),
  )
  expect(render).not.toHaveBeenCalledWith(newScore('canon'), expect.any(Function))
})

it("applying the page's own music again renders its edited score and keeps it", async () => {
  dialogOn({ piece: 'canon', name: 'Canon in D', score: SCORE, edited: true, trim: TRIM })
  await fireEvent.click(document.querySelector('[data-music-apply]')!)
  await vi.waitFor(() =>
    expect(render).toHaveBeenCalledWith(newScore('edited'), expect.any(Function)),
  )
  await vi.waitFor(() =>
    expect((editor.page.elements.find(isBackgroundMusic) as MediaElement).src).toBe(
      'data:audio/mpeg;base64,AQID',
    ),
  )
  const now = editor.page.elements.find(isBackgroundMusic)!
  expect(now.music).toEqual({
    piece: 'canon',
    name: 'Canon in D',
    score: SCORE,
    edited: true,
    trim: TRIM,
  })
  expect(now.volume).toBe(0.5)
})

it('the Music lane opens the music picker with nothing selected', () => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
  editor.setBackgroundMusic(
    backgroundMusicElement({
      src: 'data:audio/mpeg;base64,AA==',
      mimeType: 'audio/mpeg',
      source: { piece: 'canon', name: 'Canon in D', trim: TRIM },
      options: { volume: 0.5, loop: true },
      pageWidth: 1000,
      page: [],
    }),
  )
  mount(BackgroundMusicDialog, { props: { onclip: () => {} } })
  expect(document.querySelector('[data-music-chosen]')).toBeNull()
  expect(document.querySelector<HTMLInputElement>('[data-music-volume]')?.value).not.toBe('50')
})

it('rendering library music shows its progress as a percentage', async () => {
  // a render that reports a quarter, then half, and finishes when the test says
  let report: (done: number) => void = () => {}
  let finish: () => void = () => {}
  type Rendered = Awaited<ReturnType<typeof render>>
  render.mockImplementationOnce(
    (_doc: unknown, progress?: (done: number) => void) =>
      new Promise<Rendered>((resolve) => {
        report = progress!
        finish = () =>
          resolve({
            left: new Float32Array(240).fill(1),
            right: new Float32Array(240).fill(1),
            sampleRate: 4,
          })
      }),
  )
  dialogOn({ piece: 'canon', name: 'Canon in D', trim: TRIM })
  const status = () => document.querySelector('[data-music-progress]')
  // the live region is there before its first message
  expect(status()?.getAttribute('role')).toBe('status')
  expect(status()?.textContent?.trim()).toBe('')
  const calls = render.mock.calls.length
  await fireEvent.click(document.querySelector('[data-music-apply]')!)
  await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(calls + 1))
  report(0.25)
  await vi.waitFor(() => expect(status()?.textContent?.trim()).toBe('Rendering… 25%'))
  report(0.5)
  await vi.waitFor(() => expect(status()?.textContent?.trim()).toBe('Rendering… 50%'))
  finish()
  await vi.waitFor(() =>
    expect((editor.page.elements.find(isBackgroundMusic) as MediaElement).src).toBe(
      'data:audio/mpeg;base64,AQID',
    ),
  )
})

it.each(['ends', 'fails'])(
  'music cancelled while it renders is not added when the render %s',
  async (how) => {
    type Rendered = Awaited<ReturnType<typeof render>>
    let settle: () => void = () => {}
    render.mockImplementationOnce(
      () =>
        new Promise<Rendered>((resolve, reject) => {
          const sound = new Float32Array(240).fill(1)
          settle = () =>
            how === 'ends'
              ? resolve({ left: sound, right: sound, sampleRate: 4 })
              : reject(new Error('disposed'))
        }),
    )
    clearToast()
    const { unmount } = dialogOn({ piece: 'canon', name: 'Canon in D', score: SCORE, trim: TRIM })
    const before = editor.page.elements
    const calls = render.mock.calls.length
    await fireEvent.click(document.querySelector('[data-music-apply]')!)
    await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(calls + 1))
    // Escape: the editor takes the dialog away
    unmount()
    ui.dialog = 'print'
    settle()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(editor.page.elements).toEqual(before)
    expect(ui.dialog).toBe('print')
    expect(lastToast()).toBeFalsy()
    ui.dialog = null
  },
)
