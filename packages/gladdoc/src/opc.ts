// SPDX-License-Identifier: Apache-2.0
// Package plumbing shared by both directions: ZIP read (capped, for untrusted input) and
// deterministic ZIP write, text and hashes, part paths and relationships.
import { strFromU8, strToU8, zipSync, type Zippable } from 'fflate'
import { sha256Hex } from '@gladoffice/platform/sha256'
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import { DEFAULT_ZIP_LIMITS } from '@gladoffice/zip-gate'
import { GladdocError, type GladdocErrorCode } from './errors'
import { XML_DECL, attr, el, kidsEl, parseXml, serializeXml } from './xml'

export type Entries = Map<string, Uint8Array>

export const enc = (s: string): Uint8Array => strToU8(s)
export const dec = (b: Uint8Array): string => strFromU8(b)

export const sha256 = (data: Uint8Array | string): string =>
  sha256Hex(typeof data === 'string' ? strToU8(data) : data)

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
export function readZip(bytes: Uint8Array, code: GladdocErrorCode): Entries {
  let raw: Record<string, Uint8Array>
  try {
    raw = unzipCapped(bytes, {
      entry: DEFAULT_ZIP_LIMITS.maxPartBytes,
      total: DEFAULT_ZIP_LIMITS.maxTotalBytes,
      count: DEFAULT_ZIP_LIMITS.maxParts,
    })
  } catch (error) {
    throw new GladdocError(code, `not a readable ZIP (${(error as Error).message})`)
  }
  const out: Entries = new Map()
  for (const [name, data] of Object.entries(raw)) if (!name.endsWith('/')) out.set(name, data)
  return out
}

/** every entry's date: fixed, so the same content gives the same bytes */
const MTIME = new Date(1980, 0, 1)

/** A ZIP of `entries` in the given order; `stored` names are not compressed. */
export function writeZip(
  entries: [string, Uint8Array][],
  stored: (name: string) => boolean,
): Uint8Array {
  const files: Zippable = {}
  for (const [name, data] of entries) files[name] = [data, { level: stored(name) ? 0 : 6 }]
  return zipSync(files, { mtime: MTIME })
}

// ---- part paths ----
export const dirOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
export const baseOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1)
export const relsPathOf = (part: string): string =>
  (dirOf(part) ? dirOf(part) + '/' : '') + '_rels/' + baseOf(part) + '.rels'
/** `word/_rels/document.xml.rels` -> `word/document.xml`; `_rels/.rels` -> `` */
export function ownerOfRels(relsPath: string): string {
  const d = dirOf(dirOf(relsPath))
  const b = baseOf(relsPath).replace(/\.rels$/, '')
  return b === '' ? '' : (d ? d + '/' : '') + b
}
export function resolveTarget(owner: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const out: string[] = []
  for (const p of (dirOf(owner) ? dirOf(owner).split('/') : []).concat(target.split('/'))) {
    if (p === '..') out.pop()
    else if (p !== '.' && p !== '') out.push(p)
  }
  return out.join('/')
}
export function relativeTarget(owner: string, abs: string): string {
  const from = dirOf(owner) ? dirOf(owner).split('/') : []
  const to = abs.split('/')
  let i = 0
  while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++
  return [...from.slice(i).map(() => '..'), ...to.slice(i)].join('/')
}

// ---- relationships ----
export interface Rel {
  id: string
  type: string
  target: string
  external: boolean
}
export const RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'
export function parseRels(xml: string, where: string): Rel[] {
  return kidsEl(parseXml(xml, where))
    .filter((e) => e.name === 'Relationship')
    .map((e) => ({
      id: attr(e, 'Id') ?? '',
      type: attr(e, 'Type') ?? '',
      target: attr(e, 'Target') ?? '',
      external: attr(e, 'TargetMode') === 'External',
    }))
}
export function buildRels(rels: Rel[]): string {
  const root = el(
    'Relationships',
    [['xmlns', RELS_NS]],
    rels.map((r) =>
      el('Relationship', [
        ['Id', r.id],
        ['Type', r.type],
        ['Target', r.target],
        ...(r.external ? [['TargetMode', 'External'] as [string, string]] : []),
      ]),
    ),
  )
  return XML_DECL + serializeXml(root)
}

/** The last segment of a relationship type URI: its short name in a .gladdoc. */
export const shortOf = (type: string): string => type.slice(type.lastIndexOf('/') + 1)
