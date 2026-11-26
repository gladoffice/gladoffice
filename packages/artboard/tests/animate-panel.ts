// SPDX-License-Identifier: Apache-2.0
import { flushSync, tick } from 'svelte'
import { vi } from 'vitest'

/** the panel's lazy picker has arrived and rendered */
export async function settled() {
  flushSync()
  await vi.dynamicImportSettled()
  await tick()
  flushSync()
}

/** every Web Animation started, with the element it plays on and its keyframes */
export function recordAnimations() {
  const started: {
    el: HTMLElement
    frames: Keyframe[]
    options: KeyframeAnimationOptions
    cancel: ReturnType<typeof vi.fn>
  }[] = []
  Object.assign(HTMLElement.prototype, {
    animate(this: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
      const cancel = vi.fn()
      started.push({ el: this, frames, options, cancel })
      return { cancel, pause: vi.fn(), play: vi.fn(), finished: Promise.resolve() }
    },
  })
  return started
}

/** the canvas as the player finds it: one node per element id */
export function canvas(ids: string[]) {
  const viewport = document.body.appendChild(document.createElement('div'))
  viewport.className = 'artboard-viewport'
  return Object.fromEntries(
    ids.map((id) => {
      const node = viewport.appendChild(document.createElement('div'))
      node.dataset.elId = id
      return [id, node]
    }),
  )
}
