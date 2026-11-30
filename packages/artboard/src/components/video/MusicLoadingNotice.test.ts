// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The preview's notice while a template's music under the playhead is still rendering
// (docs/spec/video.md, 1, Background music loading notice).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import type { AudioClip } from '../../types'
import { startStream } from '../../video/music-stream'
import MusicLoadingNotice from './MusicLoadingNotice.svelte'

afterEach(() => document.body.replaceChildren())

const music = (over: Partial<AudioClip> = {}): AudioClip => ({
  id: 'm',
  track: 'music',
  src: '',
  piece: 'notice-piece',
  name: 'Lemon Sundial',
  start: 0,
  duration: 8000,
  ...over,
})

it('the stage shows the music loading notice while the music under the playhead is not rendered', async () => {
  const stream = startStream('notice-piece')
  const view = render(MusicLoadingNotice, { clips: [music()], time: 0 })
  flushSync()
  const notice = () => view.container.querySelector<HTMLElement>('[data-music-loading]')
  // nothing rendered yet: 0 %
  expect(notice()?.textContent?.trim()).toBe('Background music loading… 0%')
  expect(notice()?.getAttribute('role')).toBe('status')
  // 4 s of 10 s rendered, the playhead at 5 s: still waiting, at 40 %
  stream.begin(10, 1)
  stream.push(0, new Float32Array(4), new Float32Array(4))
  await view.rerender({ clips: [music()], time: 5000 })
  flushSync()
  expect(notice()?.textContent?.trim()).toBe('Background music loading… 40%')
  // the music reaches the playhead: the notice goes
  stream.push(4, new Float32Array(2), new Float32Array(2))
  flushSync()
  expect(notice()).toBeNull()
  // a playhead where no music waits shows none either
  await view.rerender({ clips: [music({ start: 9000 })], time: 7000 })
  flushSync()
  expect(notice()).toBeNull()
})
