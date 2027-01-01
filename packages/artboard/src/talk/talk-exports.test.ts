// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What of a recorded talk is in the files made of its deck
// (docs/spec/editors/design-slide-tools.md, Record a talk).
import { unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { exportHtml } from '../export/html/bundle'
import { exportHyperFrames } from '../export/hyperframes'
import { exportRemotion } from '../export/remotion'
import type { ArtboardDocument } from '../types'
import { createDocument, createPage } from '../utils/factory'
import { talkVideo } from './talk-video'

const SAID = ['said on the first', 'said on the second', 'said on the third']

/** three slides, each with a clip that begins a moment after it */
const deck = (): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080 }),
  kind: 'deck',
  pages: ['a', 'b', 'c'].map((id) => ({ ...createPage(), id })),
  recording: {
    duration: 9000,
    voice: SAID.map((words, k) => ({
      src: `data:audio/webm;base64,${btoa(words)}`,
      at: k * 3000 + 30,
      duration: k < 2 ? 3000 : 2970,
    })),
    slides: ['a', 'b', 'c'].map((page, k) => ({ page, at: k * 3000 })),
  },
})

const made = {
  website: async (doc: ArtboardDocument) =>
    new Uint8Array(await (await exportHtml(doc, 'deck', { format: 'single' })).arrayBuffer()),
  HyperFrames: async (doc: ArtboardDocument) =>
    new Uint8Array(await (await exportHyperFrames(doc)).blob.arrayBuffer()),
  Remotion: async (doc: ArtboardDocument) =>
    new Uint8Array(await (await exportRemotion(doc)).blob.arrayBuffer()),
}

/** which clips a file holds */
function holds(bytes: Uint8Array): boolean[] {
  const files = bytes[0] === 0x50 ? Object.values(unzipSync(bytes)) : [bytes]
  const text = files.map((file) => new TextDecoder('latin1').decode(file)).join('\n')
  return SAID.map((words) => text.includes(words) || text.includes(btoa(words)))
}

it.each(Object.entries(made))("the deck's own %s holds nothing of its talk", async (_, make) => {
  expect(holds(await make(deck()))).toEqual([false, false, false])
})

it('the talk made into a video is in its file', async () => {
  expect(holds(await made.website(talkVideo(deck())!))).toEqual([true, true, true])
})
