// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The music picker's search, preview, options and Cancel (docs/spec/editors.md, Background
// music; docs/spec/video.md, 3. Audio rows).
import { fireEvent, render as mount } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'

const library = vi.hoisted(() => ({
  pieces: [
    { id: 'rain', name: 'Rain', styleName: 'Lo-fi', seconds: 60 },
    { id: 'march', name: 'March', styleName: 'Brass', seconds: 45 },
  ],
  queries: [] as (string | undefined)[],
  toggled: [] as string[],
}))
vi.mock('@gladoffice/music-library', () => ({
  LibraryFiles: class {
    piece = async (id: string) => scoreText(id)
  },
  queryLibrary: async (_files: unknown, _lang: string, q: { query?: string }) => {
    library.queries.push(q.query)
    const words = (q.query ?? '').toLowerCase()
    return { pieces: library.pieces.filter((p) => p.name.toLowerCase().includes(words)) }
  },
}))
vi.mock('@gladoffice/music-library/view', () => ({
  PreviewPlayer: class {
    current = null
    status = 'idle'
    toggle(id: string) {
      library.toggled.push(id)
    }
    prepare() {}
    stop() {}
    dispose() {}
    // 60 s of sound at 4 samples a second
    render = async () => ({
      left: new Float32Array(240).fill(1),
      right: new Float32Array(240).fill(1),
      sampleRate: 4,
    })
  },
}))
vi.mock('@gladoffice/music/audio-encode', () => ({
  encodeAudio: async () => new Uint8Array([1, 2, 3]),
}))

import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import { isBackgroundMusic } from '../../media/backgroundMusic'
import { ui } from '../uiState.svelte'
import BackgroundMusicDialog from './BackgroundMusicDialog.svelte'

/** the smallest .gladmusic text, a score named `title` */
function scoreText(title: string): string {
  return JSON.stringify({
    format: 'gladmusic',
    schema: 1,
    meta: { title },
    sections: [],
    tracks: [],
  })
}

afterEach(() => {
  ui.dialog = null
  document.body.replaceChildren()
})

const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)!
const pieces = () =>
  [...document.querySelectorAll('[data-music-piece]')].map((el) =>
    el.getAttribute('data-music-piece'),
  )

async function openOn(props: Record<string, unknown> = {}) {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
  mount(BackgroundMusicDialog, { props })
  await vi.waitFor(() => expect(pieces()).toEqual(['rain', 'march']))
}

/** choose Rain, then trim 2–20 s, fade 1 s in and 3 s out, 40 % volume, Loop off */
async function setOptions() {
  await fireEvent.click(q('[data-music-piece="rain"] [data-music-choose]'))
  const set = async (name: string, value: string) => {
    const input = q<HTMLInputElement>(`[data-music-${name}]`)
    input.value = value
    await fireEvent.change(input)
  }
  await set('start', '2')
  await set('end', '20')
  await set('fade-in', '1')
  await set('fade-out', '3')
  const volume = q<HTMLInputElement>('[data-music-volume]')
  volume.value = '40'
  await fireEvent.input(volume)
  const loop = q<HTMLInputElement>('[data-music-loop]')
  expect(loop.checked).toBe(true)
  loop.checked = false
  await fireEvent.change(loop)
}

it('the search box asks the library for the words typed and lists what it finds', async () => {
  await openOn()
  const search = q<HTMLInputElement>('[data-music-search]')
  search.value = 'mar'
  await fireEvent.input(search)
  await vi.waitFor(() => expect(pieces()).toEqual(['march']))
  expect(library.queries.at(-1)).toBe('mar')
})

it("a piece's play button previews that piece, and nothing is added", async () => {
  await openOn()
  const steps = editor.past.length
  await fireEvent.click(q('[data-music-piece="march"] [data-music-preview]'))
  expect(library.toggled.at(-1)).toBe('march')
  expect(editor.past.length).toBe(steps)
})

it('the Music lane gets a clip with the trim, fades, volume and loop chosen', async () => {
  const onclip = vi.fn()
  await openOn({ onclip, onclose: vi.fn() })
  await setOptions()
  await fireEvent.click(q('[data-music-apply]'))
  await vi.waitFor(() => expect(onclip).toHaveBeenCalled())
  const made = onclip.mock.calls[0]![0]
  expect(made.options).toEqual({
    start: 2,
    end: 20,
    fadeIn: 1,
    fadeOut: 3,
    volume: 0.4,
    loop: false,
  })
  expect(made.source).toMatchObject({
    piece: 'rain',
    trim: { start: 2, end: 20, fadeIn: 1, fadeOut: 3, length: 60 },
  })
  expect(made.seconds).toBe(18)
})

it("with Loop on, the Music lane clip and the page's background music loop, and Apply is one undo step", async () => {
  const onclip = vi.fn()
  await openOn({ onclip, onclose: vi.fn() })
  await fireEvent.click(q('[data-music-piece="rain"] [data-music-choose]'))
  expect(q<HTMLInputElement>('[data-music-loop]').checked).toBe(true)
  await fireEvent.click(q('[data-music-apply]'))
  await vi.waitFor(() => expect(onclip).toHaveBeenCalled())
  expect(onclip.mock.calls[0]![0].options.loop).toBe(true)

  document.body.replaceChildren()
  ui.dialog = 'background-music'
  await openOn()
  const steps = editor.past.length
  await fireEvent.click(q('[data-music-piece="rain"] [data-music-choose]'))
  await fireEvent.click(q('[data-music-apply]'))
  await vi.waitFor(() => expect(editor.page.elements.some(isBackgroundMusic)).toBe(true))
  expect(editor.page.elements.find(isBackgroundMusic)!.loop).toBe(true)
  expect(editor.past.length).toBe(steps + 1)
  editor.undo()
  expect(editor.page.elements.some(isBackgroundMusic)).toBe(false)
})

it("a page's background music keeps the trim and fades, its volume, and does not loop with Loop off", async () => {
  await openOn()
  await setOptions()
  await fireEvent.click(q('[data-music-apply]'))
  await vi.waitFor(() => expect(editor.page.elements.some(isBackgroundMusic)).toBe(true))
  const music = editor.page.elements.find(isBackgroundMusic)!
  expect(music.music?.trim).toEqual({ start: 2, end: 20, fadeIn: 1, fadeOut: 3, length: 60 })
  expect(music.volume).toBeCloseTo(0.4)
  expect(music.loop).toBeUndefined()
  expect(ui.dialog).toBeNull()
})

it('Cancel closes the picker and adds nothing', async () => {
  const onclip = vi.fn()
  const onclose = vi.fn()
  await openOn({ onclip, onclose })
  await fireEvent.click(q('[data-music-piece="rain"] [data-music-choose]'))
  await fireEvent.click(
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!,
  )
  expect(onclose).toHaveBeenCalled()
  expect(onclip).not.toHaveBeenCalled()
  // the page's own dialog closes too, leaving the page as it was
  document.body.replaceChildren()
  ui.dialog = 'background-music'
  await openOn()
  const steps = editor.past.length
  await fireEvent.click(q('[data-music-piece="rain"] [data-music-choose]'))
  await fireEvent.click(
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!,
  )
  expect(ui.dialog).toBeNull()
  expect(editor.past.length).toBe(steps)
  expect(editor.page.elements.some(isBackgroundMusic)).toBe(false)
})
