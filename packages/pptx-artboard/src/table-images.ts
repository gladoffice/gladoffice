// SPDX-License-Identifier: Apache-2.0
// Preserve resources referenced by retained table XML without fetching external images.
import { XMLBuilder, XMLParser } from 'fast-xml-parser'
import type { PptxTableImageSource } from '@gladoffice/artboard/model'
import type { PackageArchive } from '@gladoffice/pptx-engine'

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' })
const builder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  suppressEmptyNode: true,
})
type Node = Record<string, unknown>
const node = (value: unknown): Node =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Node) : {}
const list = (value: unknown): Node[] =>
  (value === undefined ? [] : Array.isArray(value) ? value : [value]).map(node)
const parse = (value: string) => node(parser.parse(value))
const references = /\s+r:(embed|link)="([^"]+)"/g
const relationshipId = (value: string) => String(node(parse(`<n id="${value}"/>`).n)['@_id'] ?? '')
const R = 'http://schemas.openxmlformats.org/package/2006/relationships'
const targetPath = (owner: string, target: string) =>
  new URL(target, `https://package.invalid/${owner}`).pathname.slice(1)
const relsPath = (owner: string) => owner.replace(/([^/]+)$/, '_rels/$1.rels')
const put = (archive: PackageArchive, path: string, value: string) =>
  archive.entries.set(path, new TextEncoder().encode(value))
const escape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
function contentType(types: Node, path: string): unknown {
  const extension = path.split('.').at(-1)?.toLowerCase()
  return (list(types.Override).find((t) => t['@_PartName'] === '/' + path) ??
    list(types.Default).find((t) => String(t['@_Extension']).toLowerCase() === extension))?.[
    '@_ContentType'
  ]
}

function base64(bytes: Uint8Array): string {
  let raw = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(raw)
}

/** Snapshot only referenced images while their source parts still exist. */
export function readTableImages(
  archive: PackageArchive,
  owner: string,
  xml: string,
): Record<string, PptxTableImageSource> | undefined {
  const rels = archive.readRels(owner)
  const types = node(parse(archive.readText('[Content_Types].xml') ?? '').Types)
  const images = Object.create(null) as Record<string, PptxTableImageSource>
  for (const match of xml.matchAll(references)) {
    const id = relationshipId(match[2]!)
    const rel = rels.get(id)
    if (!rel || !rel.type.endsWith('/image')) continue
    if (rel.targetMode === 'External') {
      images[id] = { type: rel.type, external: true, target: rel.target }
      continue
    }
    const path = targetPath(owner, rel.target)
    const bytes = archive.readBytes(path)
    const extension = path.split('.').at(-1)?.toLowerCase() ?? 'bin'
    const mime = contentType(types, path)
    if (bytes && typeof mime === 'string')
      images[id] = { type: rel.type, data: base64(bytes), contentType: mime, extension }
  }
  return Object.keys(images).length ? images : undefined
}

function writeImage(archive: PackageArchive, owner: string, value: unknown): string | undefined {
  const source = node(value)
  if (typeof source.type !== 'string' || !/^https?:\/\/[^\s]+\/image$/.test(source.type))
    return undefined
  let target: string
  const external = source.external === true
  if (external) {
    if (typeof source.target !== 'string' || !source.target) return undefined
    target = source.target
  } else {
    if (
      typeof source.data !== 'string' ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(source.data) ||
      !source.data ||
      typeof source.extension !== 'string' ||
      !/^[a-z0-9]{1,16}$/.test(source.extension) ||
      typeof source.contentType !== 'string' ||
      !/^[\w.+-]+\/[\w.+-]+$/.test(source.contentType)
    )
      return undefined
    const bytes = Uint8Array.from(atob(source.data), (c) => c.charCodeAt(0))
    const types = node(parse(archive.readText('[Content_Types].xml') ?? '').Types)
    let path: string | undefined
    for (const [name, existing] of archive.entries)
      if (
        name.startsWith('ppt/media/') &&
        name.endsWith('.' + source.extension) &&
        contentType(types, name) === source.contentType &&
        existing.length === bytes.length &&
        existing.every((b, i) => b === bytes[i])
      ) {
        path = name
        break
      }
    if (!path) {
      let i = 1
      do {
        path = `ppt/media/tableImage${i++}.${source.extension}`
      } while (archive.has(path))
      archive.entries.set(path, bytes)
    }
    // A per-part override retains the exact source MIME even when an extension default differs.
    const overrides = list(types.Override)
    if (!overrides.some((t) => t['@_PartName'] === '/' + path)) {
      types.Override = [
        ...overrides,
        { '@_PartName': '/' + path, '@_ContentType': source.contentType },
      ]
      put(archive, '[Content_Types].xml', builder.build({ Types: types }) as string)
    }
    // OPC permits package-absolute relationship targets; this works for slides and style parts.
    target = '/' + path
  }
  const rels = archive.readRels(owner)
  for (const rel of rels.values())
    if (
      rel.type === source.type &&
      (rel.targetMode === 'External') === external &&
      (external ? rel.target === target : targetPath(owner, rel.target) === target.slice(1))
    )
      return rel.id
  let i = 1
  while (rels.has(`rId${i}`)) i++
  const id = `rId${i}`
  const path = relsPath(owner)
  const root = node(parse(archive.readText(path) ?? '').Relationships)
  root['@_xmlns'] ??= R
  root.Relationship = [
    ...list(root.Relationship),
    {
      '@_Id': id,
      '@_Type': source.type,
      '@_Target': target,
      ...(external ? { '@_TargetMode': 'External' } : {}),
    },
  ]
  put(archive, path, builder.build({ Relationships: root }) as string)
  return id
}

/** Rebind embedded/linked image references; hyperlinks use the separate paragraph writer. */
export function writeTableImages(
  xml: string,
  images: unknown,
  archive: PackageArchive,
  owner: string,
  missing: () => void,
): string {
  const mapped = new Map<string, string | undefined>()
  return xml.replace(references, (_match, attr: string, encoded: string) => {
    const id = relationshipId(encoded)
    if (!mapped.has(id)) {
      const value = Object.hasOwn(node(images), id) ? node(images)[id] : undefined
      const rid = writeImage(archive, owner, value)
      mapped.set(id, rid)
      if (!rid) missing()
    }
    const rid = mapped.get(id)
    return rid ? ` r:${attr}="${escape(rid)}"` : ''
  })
}
