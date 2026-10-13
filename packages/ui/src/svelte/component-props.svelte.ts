// SPDX-License-Identifier: Apache-2.0
import { SvelteMap } from 'svelte/reactivity'

/** Reactive props for a Svelte component mounted from plain code: each key is a signal,
 * and values keep their identity (no deep proxy), so engine handles pass through. */
export function createComponentProps<P extends object>(initial: P): P {
  const props = { ...initial }
  const values = new SvelteMap<string | symbol, unknown>(
    Reflect.ownKeys(props).map((key) => [key, Reflect.get(props, key)]),
  )
  return new Proxy(props, {
    get(target, key, receiver) {
      return values.has(key) ? values.get(key) : Reflect.get(target, key, receiver)
    },
    set(target, key, value) {
      const updated = Reflect.set(target, key, value)
      if (updated) values.set(key, value)
      return updated
    },
    deleteProperty(target, key) {
      const removed = Reflect.deleteProperty(target, key)
      if (removed) values.delete(key)
      return removed
    },
    has(target, key) {
      return values.has(key) || Reflect.has(target, key)
    },
    ownKeys() {
      return [...values.keys()]
    },
  })
}
