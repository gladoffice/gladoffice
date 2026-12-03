// SPDX-License-Identifier: Apache-2.0
import type { ToolContext } from '../tools/context'

/** An editor command owns its turn until its returned work finishes, including on failure. */
export class CommandQueue {
  private tail = $state.raw<Promise<void> | null>(null)

  get pending() {
    return this.tail !== null
  }

  run<T>(command: () => T | Promise<T>): Promise<T> {
    const previous = this.tail
    let release!: () => void
    const turn = new Promise<void>((resolve) => {
      release = resolve
    })
    this.tail = turn
    const finish = () => {
      if (this.tail === turn) this.tail = null
      release()
    }
    try {
      // Reserve the turn first: a tool's release can itself issue a command.
      const result = previous ? previous.then(command) : command()
      if (result instanceof Promise) {
        void result.then(finish, finish)
        return result
      }
      finish()
      return Promise.resolve(result)
    } catch (error) {
      finish()
      return Promise.reject(error)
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
