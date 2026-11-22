// SPDX-License-Identifier: Apache-2.0
import type { Component } from 'svelte'
import { setToastLoader, showToast, type ToastReport } from '@gladoffice/ui/toast-bus'

/**
 * A component an editor loads on first use, never at its opening (editors/document.md,
 * First open; editors/design.md, First open). `component` is undefined until `load()` has
 * resolved; then a render takes it at once, so a second use waits for nothing. A failed
 * load can be tried again.
 */
export interface LazyPart<C> {
  readonly component: C | undefined
  load(): Promise<C>
  /**
   * The component, or undefined while it loads; markup that shows the part calls it. A
   * failed load goes to `report`, by default an error toast on the toast bus.
   */
  need(report?: (error: unknown) => void): C | undefined
}

function toast(error: unknown) {
  showToast(error instanceof Error ? error.message : String(error), 'error', error)
}

export function lazyPart<C>(importer: () => Promise<{ default: C }>): LazyPart<C> {
  let component = $state.raw<C>()
  let pending: Promise<C> | undefined
  const load = () =>
    (pending ??= importer().then(
      (module) => (component = module.default),
      (error: unknown) => {
        pending = undefined
        throw error
      },
    ))
  return {
    get component() {
      return component
    },
    load,
    need(report = toast) {
      if (!component) load().catch(report)
      return component
    },
  }
}

/**
 * The editors' shared toast host, loaded with the first toast (docs/spec/shell.md, One
 * editor toast): an editor draws `component` once it is there, and that toast shows.
 */
export function lazyToastHost(): LazyPart<Component<{ copyError?: ToastReport }>> {
  const host = lazyPart(() => import('./ToastHost.svelte'))
  // a failed load is tried again with the next toast
  const load = (): void => void host.load().catch(() => setToastLoader(load, true))
  setToastLoader(load)
  return host
}
