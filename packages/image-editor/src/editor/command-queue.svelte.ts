// SPDX-License-Identifier: Apache-2.0
import { untrack } from 'svelte'
import type { ToolContext } from '../tools/context'

/** An editor command owns its turn until its returned work finishes, including on failure. */
export class CommandQueue {
  private tail = $state.raw<Promise<void> | null>(null)

  running = false
  private inputDepth = 0

  get ownsDocument() {
    return this.running || this.inputDepth > 0
  }

  /** A synchronous part of a canvas gesture, between document commands. */
  input<T>(action: () => T): T {
    this.inputDepth++
    try {
      return action()
    } finally {
      this.inputDepth--
    }
  }

  get lastTurn() {
    return this.tail
  }

  get pending() {
    return this.tail !== null
  }

  async run<T>(command: () => T | Promise<T>, ready?: Promise<unknown>): Promise<T> {
    const previous = untrack(() => this.tail)
    let release!: () => void
    const turn = new Promise<void>((resolve) => {
      release = resolve
    })
    this.tail = turn
    let started = false
    try {
      // Reserve the turn first: a tool's release can itself issue a command.
      if (ready) {
        const [, input] = await Promise.allSettled([previous, ready])
        if (input.status === 'rejected') throw input.reason
      } else if (previous) await previous
      this.running = started = true
      const result = command()
      if (result && typeof (result as Promise<T>).then === 'function') return await result
      return result
    } finally {
      if (started) this.running = false
      if (untrack(() => this.tail) === turn) this.tail = null
      release()
    }
  }
}

/** A layer row or shortcut keeps its layer even if an earlier command changes the stack. */
export function enqueueLayer(
  ctx: ToolContext,
  apply: (index: number) => unknown,
  layer = ctx.doc.layers[ctx.doc.active],
) {
  return ctx.enqueue(() => {
    const index = layer ? ctx.doc.layers.indexOf(layer) : -1
    if (index >= 0) return apply(index)
  })
}
