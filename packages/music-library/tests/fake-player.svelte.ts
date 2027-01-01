// SPDX-License-Identifier: Apache-2.0
// A preview player that records what the view asks of it (tests only).
import type { PreviewControl, PreviewStatus } from '../src/preview.svelte'

export class FakePlayer implements PreviewControl {
  current = $state<string | null>(null)
  status = $state<PreviewStatus>('idle')
  error = $state<PreviewControl['error']>(null)
  prepared: string[] = []
  calls: string[] = []
  loaded: string[] = []
  toggle(id: string, load: () => Promise<string>): void {
    this.calls.push(id)
    if (this.current === id && this.status !== 'idle') return this.stop()
    this.current = id
    this.status = 'loading'
    void load().then((text) => {
      this.loaded.push(text)
      if (this.current === id) this.status = 'playing'
    })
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
  }
}
