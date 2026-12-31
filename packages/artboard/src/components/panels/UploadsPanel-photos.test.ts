// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Photos to pages, and in a video Photos and music to video (docs/spec/photo-film.md).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { AudioClip, DocKind } from '../../types'
import { createDocument } from '../../utils/factory'
import { videoLength } from '../../video/model'
import UploadsPanel from './UploadsPanel.svelte'
import { clearToast, lastToast } from '../../../dev/src/toasts'

vi.mock('../config', () => ({ getEditorConfig: () => ({}) }))
vi.mock('@gladoffice/platform/error-report', () => ({
  canCopyEditorError: () => false,
  copyEditorError: vi.fn(),
}))
// jsdom decodes neither pictures nor sound; reading them is photos.test.ts's and heard-beat.test.ts's
vi.mock('../../export/images', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../export/images')>()),
  importImageFile: async (file: File) => {
    if (file.name === 'broken.jpg') throw new Error('no picture')
    return { src: `data:image/jpeg;base64,${btoa(file.name)}`, aspect: 1.5 }
  },
}))
const music = vi.hoisted(() => ({
  heard: { duration: 60_000 } as Record<string, number>,
  pick: undefined as ((clip: AudioClip) => void) | undefined,
}))
vi.mock('../../agent/photo-host', () => ({
  readPhotos: async (sources: string[]) =>
    new Map(
      sources.map((src) => [
        src,
        {
          aspect: 1.5,
          inks: [{ hex: '#305080', share: 1 }],
          columns: Array(32).fill(1),
          rows: Array(32).fill(1),
        },
      ]),
    ),
  heardMusic: async () => music.heard,
}))
vi.mock('../video/audio/open', () => ({
  openAddClip: (_lane: string, options: { add: (clip: AudioClip) => void }) => {
    music.pick = options.add
  },
}))

afterEach(() => {
  music.heard = { duration: 60_000 }
  music.pick = undefined
  document.body.replaceChildren()
})

function panelOn(kind: DocKind) {
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind })
  clearToast()
  const panel = render(UploadsPanel)
  flushSync()
  const choose = async (...names: string[]) => {
    const input = panel.container.querySelector<HTMLInputElement>('[data-photos-input]')!
    const files = names.map((name) => new File(['x'], name, { type: 'image/jpeg' }))
    Object.defineProperty(input, 'files', { value: files, configurable: true })
    await fireEvent.change(input)
  }
  return { panel, choose }
}
const song: AudioClip = {
  id: 'song',
  track: 'music',
  src: 'data:audio/mpeg;base64,AAAA',
  name: 'Song',
  start: 0,
  duration: 5000,
}

it('the chosen photos become pages in one undo step', async () => {
  const { panel, choose } = panelOn('deck')
  const before = editor.doc.pages.map((p) => p.id)
  await choose('a.jpg', 'broken.jpg', 'b.jpg')
  await vi.waitFor(() => expect(editor.doc.pages).toHaveLength(2))
  expect(editor.doc.pages[0]!.elements[0]).toMatchObject({ type: 'image', width: 1920 })
  expect(lastToast()?.text).toContain('broken.jpg')
  editor.undo()
  expect(editor.doc.pages.map((p) => p.id)).toEqual(before)
  panel.unmount()
})

it('a video asks for music and is cut to it', async () => {
  const { panel, choose } = panelOn('video')
  music.heard = { duration: 60_000, bpm: 120, beatsPerBar: 4, pieceStart: 0 }
  const before = editor.doc.pages.map((p) => p.id)
  await choose('a.jpg', 'b.jpg', 'c.jpg')
  await vi.waitFor(() => expect(music.pick).toBeDefined())
  // nothing is made until the music is chosen
  expect(editor.doc.pages.map((p) => p.id)).toEqual(before)
  music.pick!(song)
  await vi.waitFor(() => expect(editor.doc.pages).toHaveLength(3))
  expect(editor.doc.pages.map((p) => p.advanceAfter)).toEqual([2000, 2000, 4000])
  expect(editor.doc.audio![0]).toMatchObject({ bpm: 120, duration: videoLength(editor.doc) })
  expect(lastToast()).toBeFalsy()
  editor.undo()
  expect(editor.doc.pages.map((p) => p.id)).toEqual(before)
  expect(editor.doc.audio ?? []).toEqual([])
  panel.unmount()
})

it('says when no beat was heard', async () => {
  const { panel, choose } = panelOn('video')
  await choose('a.jpg', 'b.jpg')
  await vi.waitFor(() => expect(music.pick).toBeDefined())
  music.pick!(song)
  await vi.waitFor(() => expect(editor.doc.pages).toHaveLength(2))
  expect(lastToast()?.text).toContain('No steady beat')
  panel.unmount()
})

it('a website has no photo pages button', () => {
  const { panel } = panelOn('site')
  expect(panel.container.querySelector('[data-photos-to-pages]')).toBeNull()
  panel.unmount()
})
