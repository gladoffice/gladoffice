// SPDX-License-Identifier: Apache-2.0
// What a Word round trip must keep, compared on the package parts: the body text (and
// deleted text) with one typed marker, the paragraph, table and drawing counts, the
// header, footer, note and comment text, well-formed changed parts and no dangling
// relationship. Shared by the corpus sweep (tests/corpus-roundtrip.test.ts) and the
// round-trip harness (tools/roundtrip).
import type { Node as PmNodeType } from '@tiptap/pm/model'
import { decodeEntities, decodeSymbolText, scanBody } from '@gladoffice/docx-engine'
import {
  malformedParts,
  packageProblems,
  referencedParts,
} from '../../../../tools/corpus/corpus.mjs'

const decoder = new TextDecoder()

type Entries = Record<string, Uint8Array>

/**
 * Text of every w:t, w:tab and break, in order; mc:Fallback duplicates are left out. Text
 * boxes are compared apart, as a sorted list: a regenerated paragraph may write its
 * floating drawings after its text.
 */
export function partText(xml: string, deleted = false): string {
  if (deleted && !xml.includes('<w:del')) return ''
  const body = xml.replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '')
  // xml:space="preserve" on the part's root covers every w:t without its own
  const preserve = /^(?:<\?[^>]*\?>\s*)?<[^>]*\bxml:space="preserve"/.test(body)
  const boxes: string[] = []
  const outside = body.replace(/<w:txbxContent\b[\s\S]*?<\/w:txbxContent>/g, (box) => {
    boxes.push(runText(box, preserve, deleted))
    return ''
  })
  return [runText(outside, preserve, deleted), ...boxes.sort()].join('\u0000')
}

/**
 * The text Word shows: a newline inside w:t is a space and, without xml:space="preserve"
 * in scope, the leading and trailing white space of a w:t is dropped and a tab is a space
 * (Word and LibreOffice; the parser's wtText does the same).
 */
function runText(xml: string, preserveAll: boolean, deleted: boolean): string {
  let out = ''
  let font = ''
  // inside a w:del, a tab or break is deleted text too (a save that drops the w:del makes it live)
  let inDel = 0
  for (const m of xml.matchAll(
    /<w:(t|delText)(\s[^>]*)?>([^<]*)<\/w:\1>|<w:tab\s*\/>|<w:(?:br|cr)\b[^>]*\/>|<w:r(?:\s[^>]*)?>|<w:rFonts\b[^>]*>|<w:del\b[^>]*>|<\/w:del>/g,
  )) {
    if (m[0].startsWith('<w:rFonts')) {
      font = /\bw:ascii="([^"]+)"/.exec(m[0])?.[1] ?? ''
      continue
    }
    if (/^<w:r[\s>]/.test(m[0])) {
      font = ''
      continue
    }
    if (m[0] === '</w:del>') {
      inDel = Math.max(0, inDel - 1)
      continue
    }
    if (m[0].startsWith('<w:del') && m[1] === undefined) {
      if (!m[0].endsWith('/>')) inDel += 1
      continue
    }
    if (m[3] === undefined) {
      if (deleted !== inDel > 0) continue
      out += m[0].startsWith('<w:tab') ? '\t' : '\n'
      continue
    }
    if ((m[1] === 'delText') !== deleted) continue
    const own = /\bxml:space="([^"]*)"/.exec(m[2] ?? '')?.[1]
    const raw = decodeEntities(m[3])
    const text = ((font && decodeSymbolText(font, raw, { textGlyphsOnly: true })) || raw).replace(
      /\r\n?|\n/g,
      ' ',
    )
    out +=
      (own ?? (preserveAll ? 'preserve' : '')) === 'preserve'
        ? text
        : text.replace(/^[ \t]+|[ \t]+$/g, '').replace(/\t/g, ' ')
  }
  return out
}

interface Shape {
  paragraphs: number
  tables: number
  drawings: number
}

export function shapeOf(xml: string): Shape {
  const body = xml.replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '')
  const count = (re: RegExp) => body.match(re)?.length ?? 0
  return {
    paragraphs: count(/<w:p[\s>/]/g),
    tables: count(/<w:tbl[\s>]/g),
    // A VML picture container with no children draws nothing.
    drawings:
      count(/<w:drawing[\s>]/g) +
      (body.replace(/<w:pict\b[^>]*\/>|<w:pict\b[^>]*>\s*<\/w:pict>/g, '').match(/<w:pict[\s>]/g)
        ?.length ?? 0) +
      count(/<w:object[\s>]/g),
  }
}

/** The main document part the package's root relationships name (Word allows any name). */
export function mainPart(entries: Entries): string {
  const rels = entries['_rels/.rels'] ? decoder.decode(entries['_rels/.rels']) : ''
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    if (!/Type="[^"]*\/officeDocument"/.test(m[0])) continue
    const target = /Target="([^"]+)"/.exec(m[0])?.[1]
    if (target) return target.replace(/^\//, '')
  }
  return 'word/document.xml'
}

const SIDE_PART = /^word\/(header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/

/** Problems of `saved` against `original`, where `marker` was typed once into the body. */
export function compare(
  original: Entries,
  saved: Entries,
  marker: string,
  inDeletion = false,
): string[] {
  const problems: string[] = []
  // an orphan part (nothing uses a relationship to it) may be cleaned up
  const missing = Object.keys(original).filter((name) => !name.endsWith('/') && !(name in saved))
  if (missing.length) {
    const used = referencedParts(original)
    for (const name of missing) if (used.has(name)) problems.push(`part lost: ${name}`)
  }
  const main = mainPart(original)
  const was = decoder.decode(original[main]!)
  const now = decoder.decode(saved[main] ?? new Uint8Array())
  const text = partText(now)
  const deleted = partText(now, true)
  const markers = marker ? (inDeletion ? deleted : text).split(marker).length - 1 : 0
  if (markers !== (marker ? 1 : 0)) problems.push(`marker found ${markers} times`)
  if ((inDeletion ? text : text.replace(marker, '')) !== partText(was))
    problems.push('body text changed')
  if ((inDeletion ? deleted.replace(marker, '') : deleted) !== partText(was, true))
    problems.push('deleted text changed')
  const a = shapeOf(was)
  const b = shapeOf(now)
  for (const key of ['paragraphs', 'tables', 'drawings'] as const)
    if (a[key] !== b[key]) {
      // The editor seeds an empty Word body with one paragraph so there is a place to type.
      if (key === 'paragraphs' && !marker && a.paragraphs === 0 && b.paragraphs === 1) {
        const before = scanBody(was).elements.filter((el) => el.name !== 'w:sectPr')
        const after = scanBody(now).elements.filter((el) => el.name !== 'w:sectPr')
        if (
          !before.length &&
          after.length === 1 &&
          /^<w:p(?:\s[^>]*)?(?:\/>|>\s*<\/w:p>)$/.test(now.slice(after[0].start, after[0].end))
        )
          continue
      }
      problems.push(`${key} ${a[key]} → ${b[key]}`)
    }
  for (const name of Object.keys(original)) {
    if (!SIDE_PART.test(name) || !saved[name]) continue
    if (partText(decoder.decode(original[name]!)) !== partText(decoder.decode(saved[name]!)))
      problems.push(`text changed: ${name.replace(/\d+/, 'N')}`)
  }
  const changed: Record<string, Uint8Array> = {}
  for (const [name, bytes] of Object.entries(saved)) {
    if (!/\.(xml|rels)$/i.test(name)) continue
    const before = original[name]
    if (before && before.length === bytes.length && before.every((v, i) => v === bytes[i])) continue
    changed[name] = bytes
  }
  // a part the original already had malformed is not the save's doing
  const bad = malformedParts(changed)
  const wasBad = new Set(
    malformedParts(
      Object.fromEntries(bad.filter((n) => original[n]).map((n) => [n, original[n]!])),
    ),
  )
  for (const name of bad) if (!wasBad.has(name)) problems.push(`malformed: ${name}`)
  const touched = new Set(Object.keys(changed))
  const old = new Set(packageProblems(original, touched))
  for (const p of packageProblems(saved, touched)) if (!old.has(p)) problems.push(p)
  return problems
}

/** The editor's text: every text block's text, a protected block's preview text. */
export function textOf(doc: PmNodeType): string {
  const paragraphs: string[] = []
  doc.descendants((node) => {
    if (node.isTextblock) paragraphs.push(node.textBetween(0, node.content.size, '', ''))
    else if (node.type.name === 'docProtected') paragraphs.push(node.attrs.previewText ?? '')
    else return true
    return false
  })
  return paragraphs.join('\n')
}
