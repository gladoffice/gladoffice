// SPDX-License-Identifier: Apache-2.0
// Whether a video has anything to hear (docs/spec/shell.md, Playback control on the tab): a
// text-only timeline shows no speaker on the shell's tab.
import { expect, it } from 'vitest'
import { documentHasSound } from './sounds'
import type { ArtboardDocument, CanvasElement } from '../types'

const doc = (elements: unknown[], extra: Partial<ArtboardDocument> = {}) =>
  ({ pages: [{ elements: elements as CanvasElement[] }], ...extra }) as unknown as Pick<
    ArtboardDocument,
    'pages' | 'audio'
  >

const media = (more: object = {}) => ({
  id: 'm',
  type: 'media',
  kind: 'video',
  src: 'blob:x',
  mimeType: 'video/mp4',
  ...more,
})

it('a video has sound from an unmuted clip, an audio track or an effect sound, and none from text', () => {
  expect(documentHasSound(doc([{ id: 't', type: 'text' }]))).toBe(false)
  expect(documentHasSound(doc([media()]))).toBe(true)
  // a clip muted, at volume 0 or hidden makes no sound; one in a group does
  expect(documentHasSound(doc([media({ clip: { muted: true } })]))).toBe(false)
  expect(documentHasSound(doc([media({ volume: 0 })]))).toBe(false)
  expect(documentHasSound(doc([media({ hidden: true })]))).toBe(false)
  expect(documentHasSound(doc([{ id: 'g', type: 'group', children: [media()] }]))).toBe(true)
  // an audio track, unless silent
  const clip = { id: 'a', src: 'click', name: 'Click', start: 0, duration: 1000 }
  expect(documentHasSound(doc([], { audio: [clip] } as Partial<ArtboardDocument>))).toBe(true)
  expect(
    documentHasSound(doc([], { audio: [{ ...clip, volume: 0 }] } as Partial<ArtboardDocument>)),
  ).toBe(false)
  // what never plays: a hidden scene's clip, a hidden element's effect sound
  expect(
    documentHasSound({
      pages: [{ elements: [{ id: 't', type: 'text' }] }, { hidden: true, elements: [media()] }],
    } as unknown as Pick<ArtboardDocument, 'pages' | 'audio'>),
  ).toBe(false)
  const effect = { trigger: 'auto', sound: 'whoosh' }
  expect(documentHasSound(doc([{ id: 't', type: 'text', animation: effect }]))).toBe(true)
  expect(documentHasSound(doc([{ id: 't', type: 'text', hidden: true, animation: effect }]))).toBe(
    false,
  )
  // a transition sound
  expect(
    documentHasSound({
      pages: [{ elements: [], transitionSound: 'whoosh' }],
    } as unknown as Pick<ArtboardDocument, 'pages' | 'audio'>),
  ).toBe(true)
})
