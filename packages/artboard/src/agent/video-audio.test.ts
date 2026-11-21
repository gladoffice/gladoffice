// SPDX-License-Identifier: Apache-2.0
// A template's library piece is rendered only as far as its clips play (docs/spec/video.md,
// 1, Templates with sound and captions).
import { expect, it } from 'vitest'
import type { AudioClip } from '../types'
import { pieceSeconds } from './video-audio'

const clip = (over: Partial<AudioClip>): AudioClip => ({
  id: 'm',
  track: 'music',
  src: '',
  piece: 'house-14',
  name: 'Voltage Sails',
  start: 0,
  duration: 28_236,
  ...over,
})

it('renders a library piece only as far as the clip plays', () => {
  expect(pieceSeconds([clip({})], 'house-14')).toBe(29)
  // the trim and the rate reach further into the source; the furthest clip counts
  expect(pieceSeconds([clip({ offset: 4000, rate: 1.5 }), clip({ id: 'n' })], 'house-14')).toBe(47)
  // a looped clip repeats the source's end: the whole piece
  expect(pieceSeconds([clip({ loop: true })], 'house-14')).toBeUndefined()
  expect(pieceSeconds([clip({})], 'other')).toBeUndefined()
})
