// SPDX-License-Identifier: Apache-2.0
/** Whole numbers from 0 up to a limit, the same ones for a seed. */
export function randomBelow(seed: number) {
  let state = seed * 7919 + 1
  return (below: number) => {
    state = (state * 48271) % 2147483647
    return state % below
  }
}
