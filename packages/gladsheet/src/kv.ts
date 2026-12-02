// SPDX-License-Identifier: Apache-2.0
// The `key=value` lists of `.gst` directives (docs/format/gladsheet.md, The sheet file), on
// their own so that `sniff.ts` can read a sheet's name without the codec.

const KV = /([^\s="{}]+)=("(?:[^"\\]|\\.)*"|[^\s"{}]*)/y

/** Emit `k=v k="v w"`: a value with a space, a quote, a brace or a backslash, or an empty one, as JSON. */
export function kvEmit(d: Record<string, string>): string {
  return Object.entries(d)
    .map(([k, v]) => `${k}=${v === '' || /[\s"{}\\]/.test(v) ? JSON.stringify(v) : v}`)
    .join(' ')
}

/** Parse `k=v k="v w"`; undefined when the text is not such a list. */
export function kvParse(s: string): Record<string, string> | undefined {
  const d: Record<string, string> = {}
  let i = 0
  while (i < s.length) {
    KV.lastIndex = i
    const m = KV.exec(s)
    if (!m) return undefined
    let v = m[2]!
    if (v.startsWith('"')) {
      try {
        v = JSON.parse(v) as string
      } catch {
        return undefined
      }
    }
    d[m[1]!] = v
    i = KV.lastIndex
    if (i < s.length) {
      if (s[i] !== ' ') return undefined
      i++
    }
  }
  return d
}
