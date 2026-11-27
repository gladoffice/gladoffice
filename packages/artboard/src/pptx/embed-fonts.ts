// SPDX-License-Identifier: Apache-2.0
/**
 * Fonts embedded in a PowerPoint file (docs/spec/font-embedding.md, 5): `p:embeddedFontLst`
 * in `ppt/presentation.xml` after `p:notesSz` (and `p:smartTags`), as pml.xsd orders it, one
 * `p:embeddedFont` per family, each face an EOT `ppt/fonts/font<N>.fntdata` part with a font
 * relationship from the presentation, and `embedTrueTypeFonts` and `saveSubsetFonts` on
 * `p:presentation`. Loaded with a PowerPoint save that embeds or had embedded fonts.
 */
import { unzipSync, zipSync, type Zippable } from 'fflate'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { partPath } from '@gladoffice/platform/part-path'
import {
  FACE_STYLES,
  type EmbedFace,
  type FaceStyle,
  type FontEmbedSetting,
} from '@gladoffice/platform/font-embed'
import { eotOf } from './eot'

const PRESENTATION = 'ppt/presentation.xml'
const RELS = 'ppt/_rels/presentation.xml.rels'
const TYPES = '[Content_Types].xml'
const FONT_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/font'
const FONT_RELS = new Set([
  FONT_REL,
  'http://purl.oclc.org/ooxml/officeDocument/relationships/font',
])
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const FONT_DEFAULT = '<Default Extension="fntdata" ContentType="application/x-fontdata"/>'
/** every entry's date in a rewritten package, so the same content gives the same bytes */
const MTIME = new Date(1980, 0, 1)

/** What a PowerPoint file says about its fonts. */
interface PptxFonts {
  embed: boolean
  scope: 'font' | 'glyphs'
  /** the faces of `p:embeddedFontLst` whose relationship names a part of the package */
  faces: { family: string; style: FaceStyle; part: string }[]
}

const truthy = (value: string | undefined) => value === '1' || value === 'true'
const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]
const decode = (text: string) =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

/** the presentation's start tag and its namespace prefix (`p:` as PowerPoint writes it) */
function root(xml: string): { tag: string; at: number; p: string } | null {
  const m = /<(?:([A-Za-z_][\w.-]*):)?presentation\b[^>]*>/.exec(xml)
  return m ? { tag: m[0], at: m.index, p: m[1] ? `${m[1]}:` : '' } : null
}

/** the presentation's relationships: id → type and target */
function relationships(rels: string): Map<string, { type: string; target: string; tag: string }> {
  const out = new Map<string, { type: string; target: string; tag: string }>()
  for (const [tag] of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attribute(tag, 'Id')
    const type = attribute(tag, 'Type')
    const target = attribute(tag, 'Target')
    const mode = attribute(tag, 'TargetMode')
    if (id && type && target && (!mode || mode.toLowerCase() === 'internal'))
      out.set(id, { type, target: decode(target), tag })
  }
  return out
}

function listOf(xml: string, p: string): RegExpExecArray | null {
  return new RegExp(`<${p}embeddedFontLst\\b(?:[^>]*/>|[\\s\\S]*?</${p}embeddedFontLst>)`).exec(xml)
}

/** The setting and the embedded faces of a PowerPoint file's parts. */
function fontsOf(files: Record<string, Uint8Array>): PptxFonts | null {
  const text = (path: string) => (files[path] ? new TextDecoder().decode(files[path]) : '')
  const xml = text(PRESENTATION)
  const top = root(xml)
  if (!top) return null
  const rels = relationships(text(RELS))
  const faces: PptxFonts['faces'] = []
  const list = listOf(xml, top.p)?.[0] ?? ''
  for (const [entry] of list.matchAll(
    new RegExp(`<${top.p}embeddedFont\\b[\\s\\S]*?</${top.p}embeddedFont>`, 'g'),
  )) {
    const font = new RegExp(`<${top.p}font\\b[^>]*>`).exec(entry)?.[0]
    const family = font && attribute(font, 'typeface')
    if (!family) continue
    for (const style of FACE_STYLES) {
      const slot = new RegExp(`<${top.p}${style}\\b[^>]*>`).exec(entry)?.[0]
      const id = slot && /\s[\w.-]+:id="([^"]*)"/.exec(slot)?.[1]
      const rel = id ? rels.get(id) : undefined
      const part = rel && FONT_RELS.has(rel.type) ? partPath(PRESENTATION, rel.target) : null
      if (part && files[part]) faces.push({ family: decode(family), style, part })
    }
  }
  return {
    embed: truthy(attribute(top.tag, 'embedTrueTypeFonts')),
    scope: truthy(attribute(top.tag, 'saveSubsetFonts')) ? 'glyphs' : 'font',
    faces,
  }
}

const key = (face: { family: string; style: FaceStyle }) => `${face.style}\u0000${face.family}`

/**
 * The PowerPoint file with `faces` embedded as `setting` says, every face it embedded before
 * removed; with embedding off, none. A setting and faces equal to what the file holds (its
 * own faces, unchanged) give back the same bytes.
 */
export async function embedPptxFonts(
  pptx: Uint8Array,
  faces: readonly EmbedFace[],
  setting: FontEmbedSetting,
): Promise<Uint8Array> {
  const files = unzipSync(pptx)
  const before = fontsOf(files)
  if (!before) return pptx
  const written = setting.embed ? faces : []
  const scope = setting.scope === 'glyphs' ? 'glyphs' : 'font'
  const same =
    before.embed === setting.embed &&
    (!setting.embed || before.scope === scope) &&
    written.every((face) => face.stored) &&
    new Set(written.map(key)).size === written.length &&
    written.length === before.faces.length &&
    before.faces.every((face) => written.some((w) => key(w) === key(face)))
  if (same) return pptx

  const decoder = new TextDecoder()
  let xml = decoder.decode(files[PRESENTATION])
  let rels = files[RELS] ? decoder.decode(files[RELS]) : ''
  let types = decoder.decode(files[TYPES])
  const top = root(xml)!
  const p = top.p

  // the faces it held go: their parts, relationships and content type overrides
  const fontRels = [...relationships(rels)].filter(([, rel]) => FONT_RELS.has(rel.type))
  for (const [, rel] of fontRels) {
    const part = partPath(PRESENTATION, rel.target)
    rels = rels.replace(rel.tag, '')
    if (!part) continue
    delete files[part]
    types = types.replace(new RegExp(`<Override\\b[^>]*PartName="/${escapeRe(part)}"[^>]*/>`), '')
  }
  const list = listOf(xml, p)
  if (list) xml = xml.slice(0, list.index) + xml.slice(list.index + list[0].length)

  // the start tag's attributes
  let tag = top.tag.replace(/\s(embedTrueTypeFonts|saveSubsetFonts)="[^"]*"/g, '')
  const end = tag.endsWith('/>') ? -2 : -1
  const extra =
    (setting.embed ? ' embedTrueTypeFonts="1"' : '') +
    (setting.embed && scope === 'glyphs' ? ' saveSubsetFonts="1"' : '') +
    (written.length && !/\sxmlns:r="/.test(tag) ? ` xmlns:r="${R_NS}"` : '')
  tag = tag.slice(0, end) + extra + tag.slice(end)
  xml = xml.slice(0, top.at) + tag + xml.slice(top.at + top.tag.length)

  if (written.length) {
    // every id the relationships use, external ones too
    const ids = new Set(Array.from(rels.matchAll(/\sId="([^"]*)"/g), (m) => m[1]!))
    const relId = () => {
      let n = ids.size + 1
      while (ids.has(`rId${n}`)) n++
      ids.add(`rId${n}`)
      return `rId${n}`
    }
    let n = 0
    const partName = () => {
      do n++
      while (files[`ppt/fonts/font${n}.fntdata`])
      return `ppt/fonts/font${n}.fntdata`
    }
    const families = [...new Set(written.map((face) => face.family))]
    const added: string[] = []
    const entries = families.map((family) => {
      const slots = FACE_STYLES.flatMap((style) => {
        const face = written.find((f) => f.family === family && f.style === style)
        if (!face) return []
        const part = partName()
        const id = relId()
        files[part] = eotOf(face.bytes)
        added.push(
          `<Relationship Id="${id}" Type="${FONT_REL}" Target="${part.slice('ppt/'.length)}"/>`,
        )
        return [`<${p}${style} r:id="${id}"/>`]
      })
      return `<${p}embeddedFont><${p}font typeface="${escapeMarkup(family)}"/>${slots.join('')}</${p}embeddedFont>`
    })
    const fontList = `<${p}embeddedFontLst>${entries.join('')}</${p}embeddedFontLst>`
    xml = insertAfterNotesSize(xml, p, fontList)
    rels = rels
      ? rels.replace(/<\/Relationships>\s*$/, `${added.join('')}</Relationships>`)
      : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${added.join('')}</Relationships>`
    if (!/<Default\b[^>]*Extension="fntdata"/i.test(types))
      types = types.replace(/(<Types\b[^>]*>)/, `$1${FONT_DEFAULT}`)
  }

  const encoder = new TextEncoder()
  files[PRESENTATION] = encoder.encode(xml)
  if (rels) files[RELS] = encoder.encode(rels)
  files[TYPES] = encoder.encode(types)
  // [Content_Types].xml first, then the parts in their order
  const out: Zippable = { [TYPES]: [files[TYPES]!, { level: 6 }] }
  for (const [name, bytes] of Object.entries(files)) {
    if (name === TYPES || name.endsWith('/')) continue
    out[name] = [bytes, { level: /\.(png|jpe?g|gif|webp|mp4|m4a|mp3|wdp)$/i.test(name) ? 0 : 6 }]
  }
  return zipSync(out, { mtime: MTIME })
}

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** `list` after `p:notesSz`, and after `p:smartTags` when it follows (pml.xsd's order) */
function insertAfterNotesSize(xml: string, p: string, list: string): string {
  const notes = new RegExp(`<${p}notesSz\\b[^>]*?(?:/>|>[\\s\\S]*?</${p}notesSz>)`).exec(xml)
  if (!notes) throw new Error('ppt/presentation.xml has no notesSz')
  let at = notes.index + notes[0].length
  const smart = new RegExp(`^\\s*<${p}smartTags\\b[^>]*?(?:/>|>[\\s\\S]*?</${p}smartTags>)`).exec(
    xml.slice(at),
  )
  if (smart) at += smart[0].length
  return xml.slice(0, at) + list + xml.slice(at)
}
