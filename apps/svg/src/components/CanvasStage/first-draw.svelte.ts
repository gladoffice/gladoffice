// SPDX-License-Identifier: Apache-2.0
// A large drawing's first draw in steps (docs/spec/svg-editor.md, A large drawing opens in steps).
import { untrack } from 'svelte'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import type { Project } from '../../model/types'

/** Svelte context key of the canvas's `FirstDraw`. */
export const FIRST_DRAW = Symbol('first-draw')

/** how many entries of each layer list the first step draws */
const FIRST_STEP = 100

export class FirstDraw {
  #drawn = $state(Infinity)

  /** Call in a component's setup: the steps end with it. */
  constructor(project: () => Project) {
    const { rootIds, nodes } = untrack(project)
    let longest = rootIds.length
    for (const node of Object.values(nodes))
      if (node.type === 'group') longest = Math.max(longest, node.children.length)
    if (longest <= FIRST_STEP) return
    this.#drawn = FIRST_STEP
    $effect(() => {
      let ended = false
      void (async () => {
        // half as many more each turn: a list's cost grows with what is drawn already
        for (let next = FIRST_STEP; next < longest;) {
          await yieldToMain()
          if (ended) return
          next = Math.ceil(next * 1.5)
          this.#drawn = next < longest ? next : Infinity
        }
      })()
      return () => (ended = true)
    })
  }

  /** the part of a layer list drawn so far */
  of<T>(list: T[]): T[] {
    return this.#drawn < list.length ? list.slice(0, this.#drawn) : list
  }
}
