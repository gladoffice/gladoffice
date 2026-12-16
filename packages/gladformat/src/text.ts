// SPDX-License-Identifier: Apache-2.0
// Text, hashes and the line rules shared by the git-friendly formats (.gladdoc, .gladsheet):
// UTF-8, SHA-256, stable pretty JSON, safe entry paths, the git conflict-marker line.
import { strFromU8, strToU8 } from 'fflate'
import { sha256Hex } from '@gladoffice/platform/sha256'

export const enc = (s: string): Uint8Array => strToU8(s)
export const dec = (b: Uint8Array): string => strFromU8(b)

/** the SHA-256 of bytes or of a string's UTF-8, in hex */
export const sha256 = (data: Uint8Array | string): string =>
  sha256Hex(typeof data === 'string' ? strToU8(data) : data)

/** a line a git conflict leaves (`<<<<<<<`, `=======`, `>>>>>>>`, `|||||||`) */
export const CONFLICT_LINE = /^(<{7}|={7}|>{7}|\|{7})( |$)/

/** an entry path: relative, no `..`, no empty segment */
export const safePath = (p: string): boolean =>
  !!p &&
  !p.startsWith('/') &&
  !p.includes('\\') &&
  p.split('/').every((s) => s && s !== '.' && s !== '..')

export const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * Pretty JSON for git: two-space indent, one array element per line (an array of scalars or
 * of small scalar arrays stays one element per line), keys in the given order.
 */
export function stableJson(v: unknown, ind = ''): string {
  const next = ind + '  '
  if (Array.isArray(v)) {
    if (!v.length) return '[]'
    if (v.every((x) => !x || typeof x !== 'object'))
      return '[' + v.map((x) => JSON.stringify(x)).join(', ') + ']'
    return '[\n' + v.map((x) => next + stableJson(x, next)).join(',\n') + '\n' + ind + ']'
  }
  if (isObj(v)) {
    const ks = Object.keys(v).filter((k) => v[k] !== undefined)
    if (!ks.length) return '{}'
    return (
      '{\n' +
      ks.map((k) => `${next}${JSON.stringify(k)}: ${stableJson(v[k], next)}`).join(',\n') +
      '\n' +
      ind +
      '}'
    )
  }
  return JSON.stringify(v)
}

/** `media/<first 16 hex digits of the SHA-256>.<ext>`: the `.glad` rule for binaries */
export const MEDIA_ENTRY = /^media\/([0-9a-f]{16})\.[a-z0-9]{1,10}$/

/**
 * The entries with CRLF line ends read as LF in every entry `isText` names: a checkout with
 * `core.autocrlf`, or an editor, may convert the text files of a folder (docs/format, Keeping
 * it in git). The same map when nothing has CRLF.
 */
export function lfEntries(
  files: Map<string, Uint8Array>,
  isText: (name: string) => boolean,
): Map<string, Uint8Array> {
  let out: Map<string, Uint8Array> | undefined
  for (const [name, data] of files) {
    if (!data.includes(13)) continue
    const lf = () => enc(dec(data).replace(/\r\n/g, '\n'))
    if (isText(name)) {
      out ??= new Map(files)
      out.set(name, lf())
      continue
    }
    // a medium is its bytes, named by their hash; one that a checkout gave CRLF reads as the
    // LF bytes only when those are the bytes its name says
    const m = MEDIA_ENTRY.exec(name)
    if (!m || sha256(data).slice(0, 16) === m[1]) continue
    const back = lf()
    if (sha256(back).slice(0, 16) !== m[1]) continue
    out ??= new Map(files)
    out.set(name, back)
  }
  return out ?? files
}

/** the media entry name of `data` */
export const mediaName = (data: Uint8Array, ext: string): string =>
  `media/${sha256(data).slice(0, 16)}.${ext}`

/** the media entries whose name does not match their bytes */
export const badMedia = (files: Map<string, Uint8Array>): string[] =>
  [...files]
    .filter(([name, data]) => {
      if (!name.startsWith('media/')) return false
      const m = MEDIA_ENTRY.exec(name)
      return !m || sha256(data).slice(0, 16) !== m[1]
    })
    .map(([name]) => name)

/** every conflict-marker line of the text entries, as [entry, 1-based line] */
export function conflictLines(
  files: Map<string, Uint8Array>,
  isText: (name: string) => boolean,
): [string, number][] {
  const out: [string, number][] = []
  for (const [name, data] of files) {
    if (!isText(name)) continue
    dec(data)
      .split('\n')
      .forEach((l, i) => {
        if (CONFLICT_LINE.test(l)) out.push([name, i + 1])
      })
  }
  return out
}
