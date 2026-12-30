// SPDX-License-Identifier: Apache-2.0
export function commonEnds(a: string, b: string) {
  const size = Math.min(a.length, b.length)
  let prefix = 0
  while (prefix < size && a[prefix] === b[prefix]) prefix++
  let suffix = 0
  while (suffix < size - prefix && a.at(-suffix - 1) === b.at(-suffix - 1)) suffix++
  return { prefix, suffix }
}
