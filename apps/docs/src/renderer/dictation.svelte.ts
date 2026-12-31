// SPDX-License-Identifier: Apache-2.0
import { whileFront, type FrontSignal } from '@gladoffice/platform/front'
import type { DictationHost } from './dictation-run'

/** Home › Dictate (docs/spec/stt.md, 9): its state; what it does (dictation-run.ts) loads on use */
class Dictation {
  on = $state(false)
  #run: { ending: AbortController; left: AbortController } | null = null

  /** ends it; the words said until now still come */
  stop() {
    this.#run?.ending.abort()
  }

  /** ends it for a document that is closed or locked: what comes later goes nowhere */
  drop() {
    this.#run?.left.abort()
    this.stop()
  }

  /** the microphone does not listen for a tab nobody sees; returns the unwatch */
  stopBehind = (front: FrontSignal | undefined) => whileFront(front, () => () => this.stop())

  async start(host: DictationHost, opener: HTMLElement) {
    if (this.#run) return
    const { ending, left } = (this.#run = {
      ending: new AbortController(),
      left: new AbortController(),
    })
    try {
      const { runDictation } = await import('./dictation-run')
      await runDictation(host, opener, ending.signal, left.signal, () => (this.on = true))
    } catch (error) {
      host.onError?.(error)
    } finally {
      if (this.on) host.onAlert?.('')
      this.on = false
      this.#run = null
    }
  }
}

export const dictation = new Dictation()
