// SPDX-License-Identifier: Apache-2.0
// Open Packaging Conventions: part paths and relationships, for Word and Excel packages alike.
import { XML_DECL, attr, el, kidsEl, parseXml, serializeXml, type XmlFail } from './xml'

const dirOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const baseOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1)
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

export interface Rel {
  id: string
  type: string
  target: string
  external: boolean
}
const RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'
export function parseRels(xml: string, where: string, onError?: XmlFail): Rel[] {
  return kidsEl(parseXml(xml, where, onError))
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

/** The last segment of a relationship type URI: its short name. */
export const shortOf = (type: string): string => type.slice(type.lastIndexOf('/') + 1)
