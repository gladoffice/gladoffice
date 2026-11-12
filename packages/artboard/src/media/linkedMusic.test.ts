// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Linked tab (docs/spec/picture-editor.md, Linked tab; editors.md, Background music): the
// page's background music edited in a linked Music tab.
import { beforeEach, expect, it, vi } from 'vitest'
import type { EditorLink, OfficeFile } from '@gladoffice/platform'

const music = vi.hoisted(() => ({
  piece: vi.fn(async (id: string) => JSON.stringify({ title: `piece ${id}` })),
  render: vi.fn(async () => ({
    left: new Float32Array([0.5]),
    right: new Float32Array([0.25]),
    sampleRate: 44_100,
  })),
  encode: vi.fn(async () => new Uint8Array([1, 2, 3])),
}))
vi.mock('@gladoffice/music-library', () => ({
  LibraryFiles: class {
    piece = music.piece
  },
}))
vi.mock('@gladoffice/music-library/view', () => ({
  PreviewPlayer: class {
    render = music.render
    dispose() {}
  },
}))
vi.mock('@gladoffice/music/audio-encode', () => ({ encodeAudio: music.encode }))

import { playsWithSlide } from '../animation/effects'
import { editor, findElement } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import type { MediaElement } from '../types'
import { backgroundMusicElement } from './backgroundMusic'
import { openLinkedMusic } from './linkedMusic'

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
})

it("Edit in the Music editor replaces the page's clip and keeps its music record", async () => {
  const clip = backgroundMusicElement({
    src: 'data:audio/mpeg;base64,AA==',
    mimeType: 'audio/mpeg',
    source: { piece: 'canon', name: 'Canon in D' },
    options: { volume: 0.4, loop: true },
    pageWidth: 1000,
    page: [],
  })
  editor.setBackgroundMusic(clip)
  const opened: { file: OfficeFile; link: EditorLink }[] = []
  await openLinkedMusic((file, link) => void opened.push({ file, link }), clip.id)
  const [{ file, link }] = opened as [(typeof opened)[0]]
  expect(music.piece).toHaveBeenCalledWith('canon')
  expect(file).toMatchObject({
    name: 'Canon in D.gladmusic',
    mimeType: 'application/vnd.gladoffice.music+json',
  })
  expect(new TextDecoder().decode(file.bytes)).toBe('{"title":"piece canon"}')
  expect(link.label).toBe('Canon in D')

  // Save renders the edited piece and replaces the clip in one undo step
  const edited = { ...file, bytes: new TextEncoder().encode('{"title":"edited"}') }
  editor.addPage()
  const steps = editor.past.length
  expect(await link.save(edited)).toBe('saved')
  expect(music.render).toHaveBeenLastCalledWith({ title: 'edited' })
  expect(music.encode).toHaveBeenLastCalledWith(
    { left: new Float32Array([0.5]), right: new Float32Array([0.25]), sampleRate: 44_100 },
    'mp3',
  )
  expect(editor.past.length).toBe(steps + 1)
  const now = findElement(editor.doc.pages[0]!, clip.id) as MediaElement
  expect(now.src).toBe('data:audio/mpeg;base64,AQID')
  expect(now).toMatchObject({
    music: { piece: 'canon', name: 'Canon in D' },
    volume: 0.4,
    loop: true,
    mimeType: 'audio/mpeg',
  })
  expect(playsWithSlide(now)).toBe(playsWithSlide(clip))
  editor.undo()
  expect((findElement(editor.doc.pages[0]!, clip.id) as MediaElement).src).toBe(
    'data:audio/mpeg;base64,AA==',
  )

  // the clip is gone: 'gone'
  editor.setPageIndex(0)
  editor.deleteElements([clip.id])
  expect(await link.save(edited)).toBe('gone')
})
