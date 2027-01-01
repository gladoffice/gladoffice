// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'

/**
 * A plugin whose `closeBundle` runs when the build command has nothing else left to do
 * (docs/spec/architecture.md, Build memory). Vite holds the bundle, with the syntax trees of
 * all its modules, until every `closeBundle` has ended; a failure here still fails the command.
 */
export function afterBuild(plugin: Plugin & { closeBundle(): Promise<void> }): Plugin {
  let forgetGlobs: (() => void) | undefined
  return {
    ...plugin,
    configResolved(config) {
      // Vite's glob plugin keeps the build, and so the bundle, until the next one starts
      const globs = config.plugins.find(({ name }) => name === 'vite:import-glob')
      forgetGlobs = globs?.buildStart as typeof forgetGlobs
    },
    closeBundle() {
      process.once('beforeExit', () => {
        forgetGlobs?.()
        // far below its limit, V8 collects nothing, and a plain gc() keeps the freed pages for
        // later: only the last resort gives the 6 GiB back (scripts/build.mjs exposes gc)
        globalThis.gc?.({ type: 'major', execution: 'sync', flavor: 'last-resort' })
        return plugin.closeBundle()
      })
    },
  }
}
