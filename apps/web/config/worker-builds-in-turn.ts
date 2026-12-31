// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'

const AT_ONCE = 3
let running = 0
const waiting: (() => void)[] = []

/**
 * Three worker builds at a time (docs/spec/architecture.md, Build memory). Vite starts a build of
 * its own for every worker as it meets it: some 50 at once, whose syntax trees together are as
 * large as the page's. A worker that another worker starts never waits, since the build it
 * belongs to waits for it.
 */
export function workerBuildsInTurn(): Plugin {
  let nested = false
  let holds = false
  const release = () => {
    if (!holds) return
    holds = false
    running--
    waiting.shift()?.()
  }
  return {
    name: 'gladoffice-worker-builds-in-turn',
    configResolved(config) {
      // the workers this build is for, outermost first: Vite's own field, not in its types
      const { bundleChain } = config as unknown as { bundleChain?: string[] }
      if (!bundleChain) throw new Error('Vite no longer names the workers a build is nested in')
      nested = bundleChain.length > 1
    },
    async buildStart() {
      if (nested) return
      while (running >= AT_ONCE) await new Promise<void>((go) => waiting.push(go))
      running++
      holds = true
    },
    // a failed build is never closed
    buildEnd(error) {
      if (error) release()
    },
    closeBundle: release,
  }
}
