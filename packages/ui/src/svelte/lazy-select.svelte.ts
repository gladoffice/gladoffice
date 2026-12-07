// SPDX-License-Identifier: Apache-2.0
import type { Component } from 'svelte'

/**
 * The shared Select behind every LazySelect field (LazySelect.svelte): loaded once, while the
 * page is idle or at a field's first use. Kept apart from lazy-part.svelte.ts, whose toast
 * import would bring the shell's toast chunk into its initial JavaScript with the Home sort.
 */
let component = $state.raw<Component<never>>()
let pending: Promise<void> | undefined

/** Select, once it is in; markup that shows a LazySelect field reads it */
export function selectComponent(): Component<never> | undefined {
  return component
}

/**
 * Loads Select now (a field's first use, a test, or a host that knows a field is about to be
 * used). A failed load (offline before it was cached) rejects, and the next use tries again.
 */
export function loadSelect(): Promise<void> {
  return (pending ??= import('./Select.svelte').then(
    (module) => {
      component = module.default as Component<never>
    },
    (error: unknown) => {
      pending = undefined
      throw error
    },
  ))
}

/** loads Select for a field the user is using: a failed load is an error toast */
export function needSelect(): void {
  loadSelect().catch(async (error: unknown) => {
    const { showToast } = await import('../toast-bus')
    showToast(error instanceof Error ? error.message : String(error), 'error', error)
  })
}

/** loads Select once the page is idle (quietly): the fields of an opening come long before use */
export function loadSelectWhenIdle(): void {
  const load = (): void => void loadSelect().catch(() => {})
  if (typeof requestIdleCallback === 'function') requestIdleCallback(load, { timeout: 3000 })
  else setTimeout(load, 200)
}
