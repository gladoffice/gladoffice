// SPDX-License-Identifier: Apache-2.0
export function runtimeRoot(setup: () => void): () => void {
  return $effect.root(setup)
}

/** A reactive value for controller options that change live (the UI language). */
export function liveValue<T>(initial: T): { value: T } {
  let value = $state(initial)
  return {
    get value() {
      return value
    },
    set value(next: T) {
      value = next
    },
  }
}
