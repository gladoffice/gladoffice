// SPDX-License-Identifier: Apache-2.0
// Props a test can change after mounting a component (a host's later address).

/** `value` as deeply reactive state */
export function reactive<T extends object>(value: T): T {
  const state = $state(value)
  return state
}
