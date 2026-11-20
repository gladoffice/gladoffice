// SPDX-License-Identifier: Apache-2.0
/**
 * A part of the shell that loads the first time it is asked for, and stays (docs/spec/shell.md:
 * the AI dock, Install, Settings, the libraries). A failed load goes to `failed`, which
 * closes what asked for it and says so; the next time it is asked for, it is tried again.
 * Call it while a component initialises.
 */
export function lazyOnOpen<C>(
  wanted: () => boolean,
  load: () => Promise<{ default: C }>,
  failed: (error: unknown) => void,
): { readonly component: C | undefined } {
  let component = $state.raw<C>()
  let loading = false
  $effect(() => {
    if (!wanted() || component || loading) return
    loading = true
    load()
      .then((module) => (component = module.default), failed)
      .finally(() => (loading = false))
  })
  return {
    get component() {
      return component
    },
  }
}
