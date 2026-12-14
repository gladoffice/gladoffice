// SPDX-License-Identifier: Apache-2.0
import type { Logger, Plugin } from 'vite'

// Vite's words when `new URL('<file>', import.meta.url)` names a file it cannot find: it
// leaves the address as it is, and the built app gets a 404 for it at run time
const UNBUNDLED = /doesn't exist at build time/

const guarded = new WeakSet<Logger>()

/**
 * The generated inputs (`packages/trace-wasm/generated/`, `packages/xlsx-wasm/generated/`)
 * are git-ignored: a build without them must fail, not warn (docs/spec/architecture.md,
 * Generated build inputs). Vite only logs the missing file, so its logger throws instead;
 * the worker builds share that logger.
 */
export function buildInputs(): Plugin {
  return {
    name: 'gladoffice-build-inputs',
    apply: 'build',
    configResolved({ logger }) {
      if (guarded.has(logger)) return
      guarded.add(logger)
      for (const level of ['warn', 'warnOnce'] as const) {
        const log = logger[level]
        logger[level] = (message, options) => {
          if (UNBUNDLED.test(message))
            throw new Error(
              `${message.trim().split('. ')[0]}: a file the app loads is missing at build time. ` +
                'Run `bun run build:wasm` (or the generator of that file) and build again.',
            )
          log(message, options)
        }
      }
    },
  }
}
