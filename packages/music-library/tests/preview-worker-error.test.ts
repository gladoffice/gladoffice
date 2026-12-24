// SPDX-License-Identifier: Apache-2.0
// The preview's Worker cannot load, or its view is closed (docs/spec/music-library.md, Library
// view › Preview).
import { newScore, writeMusicText } from '@gladoffice/music-core'
import { afterEach, expect, it, vi } from 'vitest'
import { PreviewPlayer } from '../src/preview.svelte'

/** a Worker whose script does not load: `error` once, and never a reply */
class DeadWorker extends EventTarget {
  static made = 0
  constructor() {
    super()
    DeadWorker.made++
    setTimeout(() => this.dispatchEvent(new Event('error')), 0)
  }
  postMessage() {}
  terminate() {}
}
afterEach(() => vi.unstubAllGlobals())

it('a player whose worker cannot load says so and tries a new worker next time', async () => {
  vi.stubGlobal('Worker', DeadWorker)
  const player = new PreviewPlayer()
  player.toggle('rain', async () => writeMusicText(newScore('rain')))
  await vi.waitFor(() => expect(player.error).toBeTruthy())
  // the view names the piece that failed
  expect([player.status, player.current]).toEqual(['idle', 'rain'])
  await expect(player.render(newScore('rain'))).rejects.toThrow()
  expect(DeadWorker.made).toBe(2)
  player.dispose()
})

it('a piece still downloading when the view closes starts no worker', async () => {
  const connect = vi.fn(() => ({ post() {}, dispose() {} }))
  const player = new PreviewPlayer(connect)
  let arrive!: (text: string) => void
  player.prepare('rain', () => new Promise((resolve) => (arrive = resolve)))
  player.dispose()
  arrive(writeMusicText(newScore('rain')))
  await new Promise((r) => setTimeout(r, 20))
  await expect(
    Promise.race([player.render(newScore('rain')), new Promise((r) => setTimeout(r, 20))]),
  ).rejects.toThrow('disposed')
  expect(connect).not.toHaveBeenCalled()
})
