// SPDX-License-Identifier: Apache-2.0
// A large drawing's first draw in steps (docs/spec/svg-editor.md, A large drawing opens in steps).
import { flushSync, untrack } from 'svelte'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import { drawnChildren } from '../../model/clip'
import type { NodeId, Project } from '../../model/types'

/** Svelte context key of the canvas's `FirstDraw`. */
export const FIRST_DRAW = Symbol('first-draw')

/** how many layers of the whole drawing the first step draws */
const FIRST_STEP = 500
/** the fewest layers a later turn adds: every turn also goes over what is drawn already */
const LEAST_STEP = 250
/** milliseconds a later turn aims to take */
const TURN_MS = 100

export class FirstDraw {
  #drawn = $state(Infinity)
  /** each layer's place in the drawing order when it opened */
  #places = new Map<NodeId, number>()

  /** Call in a component's setup: the steps end with it. */
  constructor(project: () => Project) {
    const { rootIds, nodes } = untrack(project)
    const place = (ids: NodeId[]) => {
      for (const id of ids) {
        // a layer listed twice, or a group inside itself, is walked once
        if (this.#places.has(id)) continue
        this.#places.set(id, this.#places.size)
        const node = nodes[id]
        if (node?.type === 'group') place(drawnChildren({ nodes }, node))
      }
    }
    place(rootIds)
    const { size } = this.#places
    if (size <= FIRST_STEP) return
    this.#drawn = FIRST_STEP
    $effect(() => {
      let ended = false
      void (async () => {
        let step = LEAST_STEP
        for (let next = FIRST_STEP; next < size;) {
          await yieldToMain()
          if (ended) return
          const start = performance.now()
          next += step
          this.#drawn = next < size ? next : Infinity
          flushSync()
          // a quick turn may be luck (small layers): the next grows by half at most
          const fits = (step * TURN_MS) / Math.max(1, performance.now() - start)
          step = Math.ceil(Math.max(LEAST_STEP, Math.min(step * 1.5, fits)))
        }
      })()
      return () => (ended = true)
    })
  }

  /** the part of a layer list drawn so far; a layer added since it opened is drawn at once */
  of(list: NodeId[]): NodeId[] {
    const drawn = this.#drawn
    return drawn === Infinity ? list : list.filter((id) => !(this.#places.get(id)! >= drawn))
  }
}
