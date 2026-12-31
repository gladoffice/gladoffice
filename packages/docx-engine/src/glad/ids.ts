// SPDX-License-Identifier: Apache-2.0
// Ids and names a save gives out: revisions, drawings, media (docs/spec/docs-source-roundtrip.md,
// Writer hygiene). Names taken from the content, not from a counter: two edits of one file that
// add different pictures then never take the same name.
import type JSZip from 'jszip'
import { loadSha256Hex } from './sha256-hex'

const REVISION =
  /<w:(?:ins|del|moveFrom|moveTo|(?:rPr|pPr|sectPr|tblPr|tblPrEx|trPr|tcPr|tblGrid)Change|cellIns|cellDel|cellMerge|numberingChange)\s[^>]*?\bw:id="([^"]+)"/g

/**
 * A function that gives a written block's revisions ids no other block of the save has: a
 * revision cut in two (a paragraph split inside it) keeps its id on the first part, and a cell
 * written before the save numbered its revisions from the same start as every other cell.
 */
export function revisionIdKeeper(
  documentXml: string,
  elements: readonly { start: number; end: number }[],
  finalBlocks: readonly { kind: string; docxIndex?: number }[],
  allocate: () => string,
): (xml: string) => string {
  const used = new Set<string>()
  for (const fb of finalBlocks) {
    const el = fb.kind === 'original' ? elements[fb.docxIndex!] : undefined
    if (el) for (const m of documentXml.slice(el.start, el.end).matchAll(REVISION)) used.add(m[1]!)
  }
  return (xml) =>
    xml.replace(REVISION, (tag, id: string) => {
      if (!used.has(id)) {
        used.add(id)
        return tag
      }
      const next = allocate()
      used.add(next)
      return `${tag.slice(0, -id.length - 1)}${next}"`
    })
}

/** wp:docPr/@id of a new picture or chart, in [DOCPR_ID_MIN, DOCPR_ID_MAX] */
const DOCPR_ID_MIN = 10000
/** a signed 32-bit int: LibreOffice and older Word read the id as one */
const DOCPR_ID_MAX = 0x7fffffff
/** the parts besides the body that hold drawings */
const STORY_PART = /^word\/(?:.*\/)?(?:(?:header|footer)\d*|footnotes|endnotes|comments)\.xml$/
const DRAWING = /<w:drawing[\s>][\s\S]*?<\/w:drawing>/g
const DOCPR_ID = /<wp:docPr\s[^>]*?\bid\s*=\s*(["'])(\d+)\1/

const docPrIds = (xml: string) =>
  [...xml.matchAll(new RegExp(DOCPR_ID, 'g'))].map((m) => Number(m[2]))

/**
 * The drawings this save added take ids from what they show, the next free one when that is
 * taken; every other drawing keeps its own. Returns the written body.
 */
export async function settleDrawingIds(save: {
  zip: JSZip
  documentXml: string
  newDocumentXml: string
  newRels: readonly { rId: string; target: string }[]
  /** new chart parts: a chart's id comes from its XML, a picture's from its media name */
  charts: readonly { path: string; xml: string }[]
  hfParts: { path: string; xml: string }[]
  hfRels: ReadonlyMap<string, string>
}): Promise<string> {
  const { zip, documentXml, newDocumentXml, newRels, charts, hfParts, hfRels } = save
  const used = new Set(docPrIds(documentXml))
  const before = new Map<string, Set<number>>()
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir || !STORY_PART.test(name)) continue
    const ids = docPrIds(await entry.async('string'))
    before.set(name, new Set(ids))
    for (const id of ids) used.add(id)
  }
  const sha256Hex = await loadSha256Hex()
  const span = DOCPR_ID_MAX - DOCPR_ID_MIN + 1
  const idFor = (shown: string) => {
    let id =
      DOCPR_ID_MIN + (parseInt(sha256Hex(new TextEncoder().encode(shown)).slice(0, 8), 16) % span)
    while (used.has(id)) id = id === DOCPR_ID_MAX ? DOCPR_ID_MIN : id + 1
    used.add(id)
    return id
  }
  const named = (xml: string, own: ReadonlySet<number>, targetOf: (rId: string) => string) =>
    xml.replace(DRAWING, (drawing) => {
      const old = DOCPR_ID.exec(drawing)?.[2]
      const rId = /\sr:(?:embed|id|link)="([^"]+)"/.exec(drawing)?.[1]
      const target = rId && targetOf(rId)
      if (!old || own.has(Number(old)) || !target) return drawing
      const chart = charts.find((c) => c.path.endsWith(`/${target}`))
      const id = idFor(chart?.xml ?? target)
      return drawing
        .replace(
          new RegExp(`(<(?:wp:docPr|pic:cNvPr)\\s[^>]*?\\bid=")${old}(")`, 'g'),
          (_, head: string, tail: string) => `${head}${id}${tail}`,
        )
        .replace(
          new RegExp(`\\bname="(Picture|Chart) ${old}"`, 'g'),
          (_, kind: string) => `name="${kind} ${id}"`,
        )
    })
  for (const part of hfParts) {
    const rels = hfRels.get(part.path.replace(/([^/]+)$/, '_rels/$1.rels')) ?? ''
    part.xml = named(part.xml, before.get(part.path) ?? new Set(), (rId) => {
      const tag = new RegExp(`<Relationship\\b[^>]*\\bId="${rId}"[^>]*>`).exec(rels)?.[0]
      return /\bTarget="([^"]*)"/.exec(tag ?? '')?.[1] ?? ''
    })
  }
  const body = named(
    newDocumentXml,
    new Set(docPrIds(documentXml)),
    (rId) => newRels.find((r) => r.rId === rId)?.target ?? '',
  )
  // a copied VML shape gets a number of its own; what the opened file has twice stays
  const SHAPE = /(<v:shape\b[^>]*?\sid=["']_x0000_s)(\d+)(?=["'])/g
  const left = new Map<string, number>()
  for (const [, , id] of documentXml.matchAll(SHAPE)) left.set(id!, (left.get(id!) ?? 0) + 1)
  let last = 0
  for (const m of body.matchAll(/\b(?:id|o:spid)=["']_x0000_s(\d+)/g))
    last = Math.max(last, Number(m[1]))
  return body.replace(SHAPE, (tag, head, id) => {
    const count = left.get(id) ?? 1
    left.set(id, count - 1)
    return count > 0 ? tag : head + ++last
  })
}

/** SHA-256 as hex, loaded by the first save that writes new parts (not at Docs' opening) */
let sha256Hex: ((bytes: Uint8Array) => string) | undefined

export async function loadHash(): Promise<void> {
  sha256Hex ??= await loadSha256Hex()
}

/** the path of a new media part, by its bytes (after loadHash) */
export function mediaPathFor(base64: string, ext: string): string {
  const bytes = Uint8Array.from(atob(base64.replace(/\s+/g, '')), (c) => c.charCodeAt(0))
  return `word/media/image-${sha256Hex!(bytes).slice(0, 12)}.${ext}`
}
