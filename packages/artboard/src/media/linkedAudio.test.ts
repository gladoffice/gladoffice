// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Linked tab (docs/spec/audio.md, Linked tabs): an audio clip of the design, background
// music or a voice clip, edited in a linked Audio tab.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorLink, OfficeFile } from '@gladoffice/platform'
import { playsWithSlide } from '../animation/effects'
import { openCanvasMenu } from '../components/canvas/contextMenu'
import { overlays } from '../components/overlays.svelte'
import { editor, findElement } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import type { MediaElement } from '../types'
import { backgroundMusicElement } from './backgroundMusic'
import { linkHost } from './link-host'
import { openLinkedAudio } from './linkedAudio'
import { createMedia } from './media'

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
})
afterEach(() => {
  linkHost.openLinked = undefined
  overlays.menu = null
})

function withMusic() {
  const clip = backgroundMusicElement({
    src: 'data:audio/mpeg;base64,AA==',
    mimeType: 'audio/mpeg',
    source: { piece: 'canon', name: 'Canon in D' },
    options: { volume: 0.4, loop: true },
    pageWidth: 1000,
    page: [],
  })
  editor.setBackgroundMusic(clip)
  return clip
}

function withVoice() {
  const clip = createMedia({
    kind: 'audio',
    src: 'data:audio/wav;base64,AQI=',
    mimeType: 'audio/wav',
    name: 'Greeting',
  })
  editor.addElements([clip])
  return clip
}

async function open(id: string) {
  const opened: { file: OfficeFile; link: EditorLink }[] = []
  await openLinkedAudio((file, link) => void opened.push({ file, link }), id)
  expect(opened).toHaveLength(1)
  return opened[0]!
}

it("Edit in the Audio editor opens the clip's own bytes named after it", async () => {
  const music = await open(withMusic().id)
  expect(music.file).toMatchObject({ name: 'Canon in D.mp3', mimeType: 'audio/mpeg' })
  expect([...music.file.bytes]).toEqual([0])
  expect(music.link.label).toBe('Canon in D')

  const voice = await open(withVoice().id)
  expect(voice.file).toMatchObject({ name: 'Greeting.wav', mimeType: 'audio/wav' })
  expect([...voice.file.bytes]).toEqual([1, 2])
  expect(voice.link.label).toBe('Greeting')
})

it('an audio-only clip from a MOV or WebM opens as a .mov or .webm the shell knows', async () => {
  for (const [mimeType, ext] of [
    ['audio/quicktime', 'mov'],
    ['audio/webm', 'webm'],
  ] as const) {
    const clip = createMedia({ kind: 'audio', src: `data:${mimeType};base64,AQI=`, mimeType })
    clip.name = 'Interview'
    editor.addElements([clip])
    expect((await open(clip.id)).file).toMatchObject({ name: `Interview.${ext}`, mimeType })
  }
})

it('Save in the linked Audio tab replaces the clip in one undo step and keeps its music record', async () => {
  const clip = withMusic()
  const { file, link } = await open(clip.id)
  // saved as a WAV this time: the clip takes the saved file's bytes and type
  const edited: OfficeFile = {
    ...file,
    name: 'Canon in D.wav',
    bytes: new Uint8Array([1, 2, 3]),
    mimeType: 'audio/wav',
  }
  editor.addPage()
  const steps = editor.past.length
  expect(await link.save(edited)).toBe('saved')
  expect(editor.past.length).toBe(steps + 1)
  const now = findElement(editor.doc.pages[0]!, clip.id) as MediaElement
  expect(now.src).toBe('data:audio/wav;base64,AQID')
  expect(now).toMatchObject({
    mimeType: 'audio/wav',
    name: 'Canon in D',
    music: { piece: 'canon', name: 'Canon in D' },
    volume: 0.4,
    loop: true,
    x: clip.x,
    y: clip.y,
  })
  expect(playsWithSlide(now)).toBe(playsWithSlide(clip))
  editor.undo()
  expect(findElement(editor.doc.pages[0]!, clip.id)).toMatchObject({
    src: 'data:audio/mpeg;base64,AA==',
    mimeType: 'audio/mpeg',
  })
})

it('Save after the clip is deleted is gone', async () => {
  const clip = withVoice()
  const { file, link } = await open(clip.id)
  editor.deleteElements([clip.id])
  expect(await link.save(file)).toBe('gone')
  // undoing the deletion makes Save work again: the link is to the element's id
  editor.undo()
  expect(await link.save({ ...file, bytes: new Uint8Array([9]) })).toBe('saved')
  expect((findElement(editor.doc.pages[0]!, clip.id) as MediaElement).src).toBe(
    'data:audio/wav;base64,CQ==',
  )
})

it('the menu offers Edit in the Audio editor on audio clips only with linked tabs', async () => {
  const entry = (id: string) => {
    openCanvasMenu(10, 10, id)
    return overlays.menu!.items.find(
      (item) =>
        typeof item === 'object' && 'label' in item && item.label === 'Edit in the Audio editor',
    ) as { onClick: () => void } | undefined
  }
  const voice = withVoice()
  const video = createMedia({
    kind: 'video',
    src: 'data:video/mp4;base64,AA==',
    mimeType: 'video/mp4',
  })
  editor.addElements([video])
  expect(entry(voice.id)).toBeUndefined()

  const openLinked = vi.fn()
  linkHost.openLinked = openLinked
  expect(entry(video.id)).toBeUndefined()
  editor.updateElements([voice.id], { locked: true })
  expect(entry(voice.id)).toBeUndefined()
  editor.updateElements([voice.id], { locked: false })
  entry(voice.id)!.onClick()
  await vi.waitFor(() => expect(openLinked).toHaveBeenCalledTimes(1))
  expect(openLinked.mock.calls[0]![1]).toMatchObject({ label: 'Greeting' })
  // background music has it too, beside Edit in the Music editor
  expect(entry(withMusic().id)).toBeDefined()
})
