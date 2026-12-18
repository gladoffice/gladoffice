// SPDX-License-Identifier: Apache-2.0
import type { Runner } from './index'

export type ConverterPage = Window & { __gladofficeConverterRunner?: Runner }

/**
 * Makes this page the owner of the shared converter runner (frame.ts, `frameRunner`) before any
 * editor frame imports the converter. The runner itself loads on the first conversion, so the
 * shell's initial JavaScript does not carry it (docs/spec/architecture.md, The converter). By
 * then the converting editor has loaded the same chunk, so it is no extra request offline.
 */
export function ownPageRunner(): void {
  let runner: Promise<Runner> | undefined
  ;(window.top as ConverterPage).__gladofficeConverterRunner ??= {
    run: (base, job, options) =>
      (runner ??= import('./frame')
        .then((frame) => frame.frameRunner())
        // a failed start is not kept: the next conversion tries again
        .catch((error: unknown) => {
          runner = undefined
          throw error
        })).then((loaded) => loaded.run(base, job, options)),
  }
}
