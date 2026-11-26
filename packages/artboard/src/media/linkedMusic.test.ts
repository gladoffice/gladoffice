// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Linked tab (docs/spec/image-editor.md, Linked tab; editors.md, Background music): the
// page's background music edited in a linked Music tab.
import { beforeEach, expect, it, vi } from 'vitest'
import type { EditorLink, OfficeFile } from '@gladoffice/platform'

const music = vi.hoisted(() => ({
  piece: vi.fn(async (id: string) => writeMusicText(newScore(`piece ${id}`))),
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

import { newScore, writeMusicText } from '@gladoffice/music-core'
import { playsWithSlide } from '../animation/effects'
import { editor, findElement } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { extractAssets } from '../export/html/assets'
import type { MediaElement } from '../types'
import { backgroundMusicElement, type MusicTrim } from './backgroundMusic'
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
  expect(new TextDecoder().decode(file.bytes)).toBe(writeMusicText(newScore('piece canon')))
  expect(link.label).toBe('Canon in D')

  // Save renders the edited piece and replaces the clip in one undo step
  const edited = { ...file, bytes: new TextEncoder().encode(writeMusicText(newScore('edited'))) }
  editor.addPage()
  const steps = editor.past.length
  expect(await link.save(edited)).toBe('saved')
  expect(music.render).toHaveBeenLastCalledWith(newScore('edited'))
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
  expect(await link.save({ ...file, bytes: encode(writeMusicText(newScore('edited'))) })).toBe(
    'saved',
  )
  expect(editor.past.length).toBe(steps + 1)
  expect(clipNow()!.music).toMatchObject({
    piece: 'canon',
    name: 'Canon in D',
    score: `${SCORE}${btoa(writeMusicText(newScore('edited')))}`,
    // the dialog says "(edited)" for it (docs/spec/video.md, 1, Score snapshot)
    edited: true,
  })
  expect(clipNow()!.music?.trim).toBeDefined()
  editor.undo()
  expect(clipNow()).toMatchObject({ src: 'data:audio/mpeg;base64,AA==' })
  expect(clipNow()!.music).toEqual({ piece: 'canon', name: 'Canon in D' })
  editor.redo()
  expect(clipNow()).toMatchObject({ src: 'data:audio/mpeg;base64,AQID' })
  expect(clipNow()!.music?.score).toBe(`${SCORE}${btoa(writeMusicText(newScore('edited')))}`)
})

it('an edited background-music score is stored in the document and used after reopening', async () => {
  const { clip, opened, open } = await linkedCanon()
  const { file, link } = opened[0]!
  await link.save({ ...file, bytes: encode(writeMusicText(newScore('edited'))) })
  // saved as .glad and opened again
  editor.loadDoc(parseGladOfficeFile(serializeDoc(editor.doc)))
  music.piece.mockClear()
  await openLinkedMusic(open, clip.id)
  const again = opened[1]!
  expect(music.piece).not.toHaveBeenCalled()
  expect(decode(again.file.bytes)).toBe(writeMusicText(newScore('edited')))
  expect(again.file.name).toBe('Canon in D.gladmusic')
  // a second edit replaces the stored score
  await again.link.save({ ...again.file, bytes: encode(writeMusicText(newScore('twice'))) })
  const now = findElement(editor.doc.pages[0]!, clip.id) as MediaElement
  expect(now.music?.score).toBe(`${SCORE}${btoa(writeMusicText(newScore('twice')))}`)
})

it('choosing another piece removes the stored score', async () => {
  const { opened } = await linkedCanon()
  const { file, link } = opened[0]!
  await link.save({ ...file, bytes: encode(writeMusicText(newScore('edited'))) })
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
  await link.save({ ...file, bytes: encode(writeMusicText(newScore('edited'))) })
  expect(music.render).toHaveBeenLastCalledWith(newScore('edited'))
  // the website's files: the clip rendered from the stored score, and not the score itself
  const { files } = extractAssets(editor.doc)
  expect([...files.values()]).toEqual([new Uint8Array([1, 2, 3])])
})

/** `seconds` of full-scale samples at 4 samples a second, as the synthesizer's render */
const rendered = (seconds: number) => {
  const left = new Float32Array(seconds * 4).fill(1)
  return { left, right: left.slice(), sampleRate: 4 }
}
/** the page's background music with `trim`, saved back from its linked tab */
async function saveBack(trim: MusicTrim | undefined, seconds: number) {
  const clip = backgroundMusicElement({
    src: 'data:audio/mpeg;base64,AA==',
    mimeType: 'audio/mpeg',
    source: { piece: 'canon', name: 'Canon in D', ...(trim ? { trim } : {}) },
    options: { volume: 0.4, loop: true },
    pageWidth: 1000,
    page: [],
  })
  editor.setBackgroundMusic(clip)
  const opened: { file: OfficeFile; link: EditorLink }[] = []
  await openLinkedMusic((file, link) => void opened.push({ file, link }), clip.id)
  const { file, link } = opened[0]!
  music.render.mockResolvedValueOnce(rendered(seconds))
  const steps = editor.past.length
  expect(await link.save({ ...file, bytes: encode(writeMusicText(newScore('edited'))) })).toBe(
    'saved',
  )
  expect(editor.past.length).toBe(steps + 1)
  const [{ left }] = music.encode.mock.lastCall as unknown as [{ left: Float32Array }]
  return { left: [...left], now: findElement(editor.doc.pages[0]!, clip.id) as MediaElement }
}

it("saving back from the Music tab keeps the clip's trim and fades", async () => {
  const trim = { start: 1, end: 3, fadeIn: 0.5, fadeOut: 0.5, length: 10 }
  const { left, now } = await saveBack(trim, 10)
  // 1 s to 3 s at 4 samples a second, half a second of fade at each end
  expect(left).toEqual([0, 0.5, 1, 1, 1, 1, 0.5, 0])
  expect(now.music?.trim).toEqual(trim)
  expect(now).toMatchObject({ volume: 0.4, loop: true })
  editor.undo()
  expect((findElement(editor.doc.pages[0]!, now.id) as MediaElement).music?.trim).toEqual(trim)
})

it('a clip without stored settings is saved back whole', async () => {
  const { left, now } = await saveBack(undefined, 10)
  expect(left).toHaveLength(40)
  expect(left.every((v) => v === 1)).toBe(true)
  expect(now.music?.trim).toEqual({ start: 0, end: 10, fadeIn: 0, fadeOut: 0, length: 10 })
})

it('a score shorter than the stored trim is clamped as a short piece is', async () => {
  const { left, now } = await saveBack({ start: 1, end: 8, fadeIn: 2, fadeOut: 2, length: 10 }, 5)
  expect(now.music?.trim).toEqual({ start: 1, end: 5, fadeIn: 2, fadeOut: 2, length: 5 })
  expect(left).toHaveLength(16)
})
