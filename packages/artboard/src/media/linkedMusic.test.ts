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
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { extractAssets } from '../export/html/assets'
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

const SCORE = 'data:application/vnd.gladoffice.music+json;base64,'
const encode = (text: string) => new TextEncoder().encode(text)
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

/** the page's background music from the library piece 'canon', and its linked tab */
async function linkedCanon() {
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
  const open = (file: OfficeFile, link: EditorLink) => void opened.push({ file, link })
  await openLinkedMusic(open, clip.id)
  const clipNow = () => findElement(editor.doc.pages[0]!, clip.id) as MediaElement | undefined
  return { clip, opened, open, clipNow }
}

it('saving back the score is one undoable change', async () => {
  const { opened, clipNow } = await linkedCanon()
  const { file, link } = opened[0]!
  const steps = editor.past.length
  expect(await link.save({ ...file, bytes: encode('{"title":"edited"}') })).toBe('saved')
  expect(editor.past.length).toBe(steps + 1)
  expect(clipNow()!.music).toEqual({
    piece: 'canon',
    name: 'Canon in D',
    score: `${SCORE}${btoa('{"title":"edited"}')}`,
  })
  editor.undo()
  expect(clipNow()).toMatchObject({ src: 'data:audio/mpeg;base64,AA==' })
  expect(clipNow()!.music).toEqual({ piece: 'canon', name: 'Canon in D' })
  editor.redo()
  expect(clipNow()).toMatchObject({ src: 'data:audio/mpeg;base64,AQID' })
  expect(clipNow()!.music?.score).toBe(`${SCORE}${btoa('{"title":"edited"}')}`)
})

it('an edited background-music score is stored in the document and used after reopening', async () => {
  const { clip, opened, open } = await linkedCanon()
  const { file, link } = opened[0]!
  await link.save({ ...file, bytes: encode('{"title":"edited"}') })
  // saved as .glad and opened again
  editor.loadDoc(parseGladOfficeFile(serializeDoc(editor.doc)))
  music.piece.mockClear()
  await openLinkedMusic(open, clip.id)
  const again = opened[1]!
  expect(music.piece).not.toHaveBeenCalled()
  expect(decode(again.file.bytes)).toBe('{"title":"edited"}')
  expect(again.file.name).toBe('Canon in D.gladmusic')
  // a second edit replaces the stored score
  await again.link.save({ ...again.file, bytes: encode('{"title":"twice"}') })
  const now = findElement(editor.doc.pages[0]!, clip.id) as MediaElement
  expect(now.music?.score).toBe(`${SCORE}${btoa('{"title":"twice"}')}`)
})

it('choosing another piece removes the stored score', async () => {
  const { opened } = await linkedCanon()
  const { file, link } = opened[0]!
  await link.save({ ...file, bytes: encode('{"title":"edited"}') })
  editor.setBackgroundMusic(
    backgroundMusicElement({
      src: 'data:audio/mpeg;base64,BB==',
      mimeType: 'audio/mpeg',
      source: { piece: 'rain', name: 'Rain' },
      options: { volume: 1, loop: true },
      pageWidth: 1000,
      page: editor.page.elements,
    }),
  )
  const text = serializeDoc(editor.doc)
  expect(text).not.toContain('vnd.gladoffice.music')
  expect(text).not.toContain('AQID')
})

it('export uses the stored score', async () => {
  const { opened } = await linkedCanon()
  const { file, link } = opened[0]!
  await link.save({ ...file, bytes: encode('{"title":"edited"}') })
  expect(music.render).toHaveBeenLastCalledWith({ title: 'edited' })
  // the website's files: the clip rendered from the stored score, and not the score itself
  const { files } = extractAssets(editor.doc)
  expect([...files.values()]).toEqual([new Uint8Array([1, 2, 3])])
})
