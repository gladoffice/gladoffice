// SPDX-License-Identifier: Apache-2.0
/**
 * A component Docs loads on first use, never at its opening (editors.md, Docs, First
 * open). `component` is undefined until `load()` has resolved; then a render takes it at
 * once, so a second use waits for nothing. A failed load can be tried again.
 */
export interface LazyPart<C> {
  readonly component: C | undefined
  load(): Promise<C>
}

export function lazyPart<C>(importer: () => Promise<{ default: C }>): LazyPart<C> {
  let component = $state.raw<C>()
  let pending: Promise<C> | undefined
  return {
    get component() {
      return component
    },
    load() {
      pending ??= importer().then(
        (module) => (component = module.default),
        (error: unknown) => {
          pending = undefined
          throw error
        },
      )
      return pending
    },
  }
}
