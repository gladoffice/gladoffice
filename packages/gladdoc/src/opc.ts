// SPDX-License-Identifier: Apache-2.0
// Package plumbing of .gladdoc: @gladoffice/gladformat's, with Word's id shapes and errors as
// GladdocErrors.
import {
  parseRels as parseRelsWith,
  readZip as readZipWith,
  sha256,
  type Entries,
  type Rel,
} from '@gladoffice/gladformat'
import { GladdocError, type GladdocErrorCode } from './errors'
import { xmlFail } from './xml'

export {
  buildRels,
  dec,
  enc,
  ownerOfRels,
  relativeTarget,
  relsPathOf,
  resolveTarget,
  sha256,
  shortOf,
  writeZip,
  type Entries,
  type Rel,
} from '@gladoffice/gladformat'

/** 8 hex digits below 0x80000000 (the shape of a `w14:paraId`), derived from `seed`. */
export const hexId = (seed: string): string =>
  (parseInt(sha256(seed).slice(0, 8), 16) & 0x7fffffff).toString(16).padStart(8, '0')

/** 8 random hex digits below 0x80000000. */
export function randomHexId(): string {
  const b = crypto.getRandomValues(new Uint8Array(4))
  const n = ((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) & 0x7fffffff
  return n.toString(16).padStart(8, '0')
}

/** Read a ZIP from an untrusted source: entry count and sizes capped (zip-gate's limits). */
export const readZip = (bytes: Uint8Array, code: GladdocErrorCode): Entries =>
  readZipWith(bytes, (message) => new GladdocError(code, message))

export const parseRels = (xml: string, where: string): Rel[] => parseRelsWith(xml, where, xmlFail)

/**
 * The part a package relationship of the short type `short` points to, from `rels.txt`'s
 * lines (`owner`, short type, target, `ext`): `docProps/core.xml` for `core-properties`.
 */
export const packagePart = (lines: readonly string[], short: string): string | undefined =>
  lines
    .map((line) => line.split('\t'))
    .find(([owner, type, , ext]) => owner === '' && type === short && ext !== 'ext')?.[2]
