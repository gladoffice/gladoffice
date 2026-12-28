// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'

/**
 * From 5.61 every compiled Svelte component imports a module that reads `window` as it
 * loads. The design preview worker loads the page's engine chunk, whose shared chunks hold
 * components it never mounts (docs/spec/editors/design-styles.md): there the module does nothing.
 */
export function svelteInWorkers(): Plugin {
  const call = /^init_operations\(\);$/m
  return {
    name: 'gladoffice-svelte-in-workers',
    apply: 'build',
    transform(code, id) {
      if (!/[\\/]svelte[\\/]src[\\/]internal[\\/]init-operations\.js$/.test(id)) return null
      if (!call.test(code))
        this.error("Svelte's init-operations.js changed: read svelte-in-workers.ts")
      return {
        code: code.replace(call, "if (typeof window !== 'undefined') init_operations();"),
        map: null,
      }
    },
  }
}
