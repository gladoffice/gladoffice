// SPDX-License-Identifier: Apache-2.0
// A reactive stand-in for the music library's preview player.
import type { PreviewControl, PreviewStatus } from '@gladoffice/music-library/preview'

export class FakePlayer implements PreviewControl {
  current = $state<string | null>(null)
  status = $state<PreviewStatus>('idle')
  error = $state.raw<PreviewControl['error']>(null)
  prepared: string[] = []
  loads: string[] = []
  disposed = false
  toggle(id: string, load: () => Promise<string>): void {
    if (this.current === id && this.status !== 'idle') return this.stop()
    this.current = id
    this.status = 'playing'
    void load().then((text) => this.loads.push(text))
  }
  prepare(id: string): void {
    this.prepared.push(id)
  }
  stop(): void {
    this.current = null
    this.status = 'idle'
  }
  dispose(): void {
    this.stop()
    this.disposed = true
  }
}
