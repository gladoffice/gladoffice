// SPDX-License-Identifier: Apache-2.0
// The random edits' dice: one seed gives one sequence of edits, on every machine.
export interface Random {
  int(below: number): number
  chance(share: number): boolean
  pick<T>(from: readonly T[]): T
}

/** mulberry32 over the file's name and a seed */
export function randomOf(name: string, seed: number): Random {
  let a = [...name].reduce((sum, char) => (Math.imul(sum, 31) + char.charCodeAt(0)) | 0, seed)
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
  return {
    int: (below) => Math.floor(next() * below),
    chance: (share) => next() < share,
    pick: (from) => from[Math.floor(next() * from.length)]!,
  }
}
