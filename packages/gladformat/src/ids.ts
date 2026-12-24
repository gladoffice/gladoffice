// SPDX-License-Identifier: Apache-2.0
// The git-friendly formats' stable ids (a .gladsheet's sheets, rows and marks, a .gladimage's
// layers): 6 characters of a 32-symbol alphabet without look-alikes.
import { sha256 } from './text'

const ID_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'
export const ID = /^[a-km-z2-9]{6}$/

/** an id derived from `seed`: the same on every machine (a first import) */
function derivedId(seed: string): string {
  const h = sha256(seed)
  let out = ''
  for (let i = 0; i < 6; i++) out += ID_ALPHABET[parseInt(h.slice(i * 2, i * 2 + 2), 16) % 32]
  return out
}

function randomId(): string {
  const b = crypto.getRandomValues(new Uint8Array(6))
  let out = ''
  for (const x of b) out += ID_ALPHABET[x % 32]
  return out
}

/** a fresh id not in `used` (derived from `seed` when given, else random); added to `used` */
export function freshId(used: Set<string>, seed?: string): string {
  let id = seed === undefined ? randomId() : derivedId(seed)
  for (let k = 1; used.has(id); k++)
    id = seed === undefined ? randomId() : derivedId(`${seed}#${k}`)
  used.add(id)
  return id
}
