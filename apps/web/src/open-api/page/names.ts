// SPDX-License-Identifier: Apache-2.0
// Who may send, and what a file may be called (docs/spec/open-api.md, 4).
const NAME_MAX = 200

/** The origin of `address` when it may send or be downloaded from, else undefined. */
export function allowedOrigin(address: string | null): string | undefined {
  const url = address && URL.canParse(address) ? new URL(address) : undefined
  const here = url?.protocol === 'http:' && /^(?:localhost|127\.0\.0\.1)$/.test(url.hostname)
  return url && (here || url.protocol === 'https:') ? url.origin : undefined
}

/** A file name as it may be shown: nothing in it turns the text round or passes for a folder. */
export function shownName(name: string): string {
  const plain = name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}/\\]/gu, '').trim()
  if (plain.length <= NAME_MAX) return plain || 'file'
  // the ending tells the format
  const ending = /\.[^.]{1,10}$/.exec(plain)?.[0] ?? ''
  return plain.slice(0, NAME_MAX - ending.length) + ending
}
