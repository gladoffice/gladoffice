// SPDX-License-Identifier: Apache-2.0
/**
 * Fonts embedded in a Word package (docs/spec/font-embedding.md, section 5): the writer,
 * `embedDocxFonts`, and the reader of a file's stored setting and faces,
 * `readDocxFontEmbedding`. Each face is an obfuscated `word/fonts/font<N>.odttf`
 * (ECMA-376 Part 1, 17.8.1) named by a `w:embed*` slot of its `w:font` in the font table;
 * `w:embedTrueTypeFonts` and `w:saveSubsetFonts` in the settings hold the choice, and the
 * document variable `GladOfficeFontScope` keeps Used slices, which Office cannot say. The
 * upstream docx engine reads these parts already (`readEmbeddedFonts`) and stays unchanged.
 */
import { deobfuscateOdttf, isSfnt } from '@gladoffice/docx-engine'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { partPath } from '@gladoffice/platform/part-path'
import {
  DEFAULT_FONT_EMBED_SETTING,
  type EmbedFace,
  type FaceStyle,
  type FontEmbedScope,
  type FontEmbedSetting,
  type StoredFace,
} from '@gladoffice/platform/font-embed'
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { withCodePageBit } from '@gladoffice/fonts/sfnt'
import { chooseCharset, declaredCodePages, faceClass, type Charset } from './docx-charset'
import {
  docxFamilyCharsets,
  docxMainPart,
  docxRelationships,
  type DocxParts,
} from './docx-font-uses'

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const FONT_REL = `${R_NS}/font`
const ODTTF_TYPE = 'application/vnd.openxmlformats-officedocument.obfuscatedFont'
const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'

const SLOT_TAGS: Record<FaceStyle, string> = {
  regular: 'w:embedRegular',
  bold: 'w:embedBold',
  italic: 'w:embedItalic',
  boldItalic: 'w:embedBoldItalic',
}
const STYLES: FaceStyle[] = ['regular', 'bold', 'italic', 'boldItalic']

/**
 * The ECMA-376 17.8.1 obfuscation: the first 32 bytes XORed with the font key GUID's
 * 16 bytes in reverse order (its own inverse; `deobfuscateOdttf` reads it back).
 */
export function obfuscateOdttf(bytes: Uint8Array, fontKey: string): Uint8Array {
  const hex = fontKey.replace(/[^0-9a-f]/gi, '')
  if (hex.length !== 32) throw new Error(`obfuscateOdttf: ${fontKey} is not a GUID`)
  const out = bytes.slice()
  for (let i = 0; i < Math.min(32, out.length); i++)
    out[i] ^= parseInt(hex.slice((15 - (i % 16)) * 2, (15 - (i % 16)) * 2 + 2), 16)
  return out
}

/** A fresh font key, written as Word writes it: `{XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX}`. */
export const newFontKey = (): string => `{${crypto.randomUUID().toUpperCase()}}`

const flagOn = (xml: string, tag: string): boolean => {
  const m = new RegExp(`<${tag}\\b([^>]*?)/?>`).exec(xml)
  return !!m && !/w:val="(?:0|false|off)"/.test(m[1])
}

/** a package path's rels part: word/fontTable.xml → word/_rels/fontTable.xml.rels */
const relsPathOf = (part: string): string => {
  const slash = part.lastIndexOf('/')
  return `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`
}
/** a target relative to `from`'s folder */
const relativeTarget = (from: string, to: string): string => {
  const dir = from.slice(0, from.lastIndexOf('/') + 1)
  return to.startsWith(dir) ? to.slice(dir.length) : `/${to}`
}

interface Slot {
  family: string
  style: FaceStyle
  rId: string
  fontKey?: string
  /** the part's package path, when the relationship resolves */
  path?: string
  /** the whole slot element as the file has it */
  xml: string
}

interface Package {
  parts: DocxParts
  main: string
  fontTable?: string
  settings?: string
}

function openPackage(docx: Uint8Array): Package {
  const parts = unzipSync(docx)
  const main = docxMainPart(parts)
  const rels = docxRelationships(parts, main)
  return {
    parts,
    main,
    fontTable: rels.find(([type]) => type === 'fontTable')?.[1],
    settings: rels.find(([type]) => type === 'settings')?.[1],
  }
}

const FONT_ELEMENT = /<w:font\b(?:[^>"']|"[^"]*"|'[^']*')*?(?:\/>|>[\s\S]*?<\/w:font>)/g
const NAME_ATTR = /\bw:name="([^"]*)"/
const unescapeAttr = (value: string) =>
  value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

function relationshipsXml(xml: string | undefined): Map<string, { target: string; xml: string }> {
  const out = new Map<string, { target: string; xml: string }>()
  for (const rel of xml?.match(/<Relationship\b[^>]*>/g) ?? []) {
    const id = /\bId="([^"]*)"/.exec(rel)?.[1]
    const target = /\bTarget="([^"]*)"/.exec(rel)?.[1]
    if (id && target !== undefined && !/TargetMode="External"/.test(rel))
      out.set(id, { target: unescapeAttr(target), xml: rel })
  }
  return out
}

function readSlots(pkg: Package): Slot[] {
  const path = pkg.fontTable
  const xml = path && pkg.parts[path] ? strFromU8(pkg.parts[path]) : ''
  if (!path || !xml) return []
  const rels = relationshipsXml(
    pkg.parts[relsPathOf(path)] ? strFromU8(pkg.parts[relsPathOf(path)]) : undefined,
  )
  const slots: Slot[] = []
  for (const font of xml.match(FONT_ELEMENT) ?? []) {
    const name = NAME_ATTR.exec(font)?.[1]
    if (name === undefined) continue
    for (const style of STYLES) {
      const el = new RegExp(`<${SLOT_TAGS[style]}\\b[^>]*?/?>(?:</${SLOT_TAGS[style]}>)?`).exec(
        font,
      )
      const rId = el && /\br:id="([^"]*)"/.exec(el[0])?.[1]
      if (!el || !rId) continue
      const fontKey = /\bw:fontKey="([^"]*)"/.exec(el[0])?.[1]
      const rel = rels.get(rId)
      const target = rel ? partPath(path, rel.target) : null
      slots.push({
        family: unescapeAttr(name),
        style,
        rId,
        ...(fontKey ? { fontKey } : {}),
        ...(target ? { path: target } : {}),
        xml: el[0],
      })
    }
  }
  return slots
}

/** a slot's face as a plain sfnt, or null when its part is missing or not a font */
function slotFace(pkg: Package, slot: Slot): Uint8Array | null {
  const data = slot.path ? pkg.parts[slot.path] : undefined
  if (!data) return null
  const face = deobfuscateOdttf(data, slot.fontKey)
  return isSfnt(face) ? face : null
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((value, i) => value === b[i])

/**
 * The setting a Word package stores and the faces it embeds (section 1): `embed` is
 * `w:embedTrueTypeFonts` (or a file that embeds faces without it), `scope` is Used slices
 * by GladOffice's document variable, else Used characters when `w:saveSubsetFonts` is on
 * and Whole font when it is off; the families are those the font table embeds faces for.
 */
export function readDocxFontEmbedding(docx: Uint8Array): {
  setting: FontEmbedSetting
  stored: StoredFace[]
} {
  let pkg: Package
  try {
    pkg = openPackage(docx)
  } catch {
    return { setting: { ...DEFAULT_FONT_EMBED_SETTING }, stored: [] }
  }
  const stored: StoredFace[] = []
  for (const slot of readSlots(pkg)) {
    const bytes = slotFace(pkg, slot)
    if (bytes) stored.push({ family: slot.family, style: slot.style, bytes })
  }
  const settings = pkg.settings && pkg.parts[pkg.settings] ? strFromU8(pkg.parts[pkg.settings]) : ''
  const flagged = flagOn(settings, 'w:embedTrueTypeFonts')
  if (!flagged && stored.length === 0) return { setting: { ...DEFAULT_FONT_EMBED_SETTING }, stored }
  return {
    setting: {
      embed: true,
      scope: SCOPE_VAR_SLICES.test(settings)
        ? 'slices'
        : flagOn(settings, 'w:saveSubsetFonts')
          ? 'characters'
          : 'font',
      families: [...new Set(stored.map((face) => face.family))],
    },
    stored,
  }
}

// ---- the writer ----

/** CT_Settings children before w:embedTrueTypeFonts, and before w:saveSubsetFonts */
const BEFORE_EMBED = [
  'w:writeProtection',
  'w:view',
  'w:zoom',
  'w:removePersonalInformation',
  'w:removeDateAndTime',
  'w:doNotDisplayPageBoundaries',
  'w:displayBackgroundShape',
  'w:printPostScriptOverText',
  'w:printFractionalCharacterWidth',
  'w:printFormsData',
]
const BEFORE_SUBSET = [...BEFORE_EMBED, 'w:embedTrueTypeFonts', 'w:embedSystemFonts']

const elementPattern = (tag: string) =>
  new RegExp(`<${tag}\\b(?:[^>"']|"[^"]*"|'[^']*')*?(?:/>|>[\\s\\S]*?</${tag}>)`)

/** `xml` with `tag` set to `<tag/>` (on) or removed (off), in CT_Settings order. */
function setSettingsFlag(xml: string, tag: string, on: boolean, before: string[]): string {
  const existing = elementPattern(tag).exec(xml)
  if (existing) {
    if (on && /^<[^>]*\/>$/.test(existing[0]) && !/w:val=/.test(existing[0])) return xml
    return xml.replace(existing[0], on ? `<${tag}/>` : '')
  }
  if (!on) return xml
  let at = -1
  for (const prior of before) {
    const m = elementPattern(prior).exec(xml)
    if (m) at = Math.max(at, m.index + m[0].length)
  }
  if (at < 0) {
    const root = /<w:settings\b[^>]*>/.exec(xml)
    if (!root) return xml
    at = root.index + root[0].length
  }
  return xml.slice(0, at) + `<${tag}/>` + xml.slice(at)
}

/** GladOffice's own field for Used slices (section 1): a document variable Word keeps. */
const SCOPE_VAR = 'GladOfficeFontScope'
const SCOPE_VAR_TAG = new RegExp(`<w:docVar\\b[^>]*w:name="${SCOPE_VAR}"[^>]*/>`)
const SCOPE_VAR_SLICES = new RegExp(`<w:docVar\\b(?=[^>]*w:name="${SCOPE_VAR}")[^>]*w:val="slices"`)
/** CT_Settings children after w:docVars (and the w14…w16 extensions, which come last) */
const AFTER_DOC_VARS = [
  'w:rsids',
  'm:mathPr',
  'w:attachedSchema',
  'w:themeFontLang',
  'w:clrSchemeMapping',
  'w:doNotIncludeSubdocsInStats',
  'w:doNotAutoCompressPictures',
  'w:forceUpgrade',
  'w:captions',
  'w:readModeInkLockDown',
  'w:smartTagType',
  'sl:schemaLibrary',
  'w:shapeDefaults',
  'w:doNotEmbedSmartTags',
  'w:decimalSymbol',
  'w:listSeparator',
  'w1[4-9]:[A-Za-z]+',
  'mc:AlternateContent',
]

/** `xml` with the scope variable set to Used slices (`on`) or removed, in CT_Settings order. */
function setScopeVar(xml: string, on: boolean): string {
  const tag = `<w:docVar w:name="${SCOPE_VAR}" w:val="slices"/>`
  const existing = SCOPE_VAR_TAG.exec(xml)
  if (existing) {
    if (on) return existing[0] === tag ? xml : xml.replace(existing[0], tag)
    // the variable gone; a w:docVars left empty goes too
    return xml.replace(existing[0], '').replace(/<w:docVars>\s*<\/w:docVars>/, '')
  }
  if (!on) return xml
  if (/<w:docVars\s*\/>/.test(xml))
    return xml.replace(/<w:docVars\s*\/>/, `<w:docVars>${tag}</w:docVars>`)
  if (xml.includes('</w:docVars>')) return xml.replace('</w:docVars>', `${tag}</w:docVars>`)
  let at = xml.lastIndexOf('</w:settings>')
  for (const next of AFTER_DOC_VARS) {
    const m = new RegExp(`<${next}\\b`).exec(xml)
    if (m && m.index < at) at = m.index
  }
  if (at < 0) return xml
  return `${xml.slice(0, at)}<w:docVars>${tag}</w:docVars>${xml.slice(at)}`
}

function settingsXml(xml: string | undefined, scope: FontEmbedScope, embedding: boolean) {
  let out = xml ?? `${XML_DECL}<w:settings xmlns:w="${W_NS}"></w:settings>`
  out = setSettingsFlag(out, 'w:embedTrueTypeFonts', embedding, BEFORE_EMBED)
  out = setSettingsFlag(
    out,
    'w:saveSubsetFonts',
    embedding && scope === 'characters',
    BEFORE_SUBSET,
  )
  return setScopeVar(out, embedding && scope === 'slices')
}

/** `[Content_Types].xml` with an Override added or dropped, and the odttf Default as needed. */
function contentTypesXml(
  xml: string,
  change: { add?: [part: string, type: string][]; drop?: string[]; odttf: boolean },
): string {
  let out = xml
  for (const part of change.drop ?? [])
    out = out.replace(new RegExp(`<Override\\b[^>]*PartName="/${escapeRegExp(part)}"[^>]*/>`), '')
  const insert = (fragment: string) => out.replace(/<\/Types>\s*$/, `${fragment}</Types>`)
  for (const [part, type] of change.add ?? [])
    if (!out.includes(`PartName="/${part}"`))
      out = insert(`<Override PartName="/${part}" ContentType="${type}"/>`)
  const odttf = /<Default\b[^>]*Extension="odttf"[^>]*\/>/i.exec(out)
  if (change.odttf && !odttf) {
    // Defaults come before Overrides
    const firstOverride = out.indexOf('<Override')
    const fragment = `<Default Extension="odttf" ContentType="${ODTTF_TYPE}"/>`
    out =
      firstOverride >= 0
        ? out.slice(0, firstOverride) + fragment + out.slice(firstOverride)
        : insert(fragment)
  } else if (!change.odttf && odttf) out = out.replace(odttf[0], '')
  return out
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function addRelationship(xml: string | undefined, rel: string): string {
  const base = xml ?? `${XML_DECL}<Relationships xmlns="${RELS_NS}"></Relationships>`
  return base.replace(/<\/Relationships>\s*$/, `${rel}</Relationships>`)
}

function freshId(used: Set<string>): string {
  let n = used.size + 1
  while (used.has(`rId${n}`)) n++
  used.add(`rId${n}`)
  return `rId${n}`
}

/**
 * The package with `faces` embedded as `setting` asks (all of them when `setting.embed`,
 * none otherwise). Slots of faces no longer written lose their relationships and parts;
 * a face marked `stored` keeps its part and key when the file has it under its family and
 * style. A package that already holds exactly this is returned as it was, byte for byte.
 * `charsets` is `docxFontScan`'s, when the caller has walked the runs already.
 */
export async function embedDocxFonts(
  docx: Uint8Array,
  faces: readonly EmbedFace[],
  setting: FontEmbedSetting,
  charsets?: Map<string, Charset | 'other'>,
): Promise<Uint8Array> {
  const pkg = openPackage(docx)
  const { parts } = pkg
  // one face a slot: a later face of the same family and style replaces an earlier one
  const wanted = new Map<string, EmbedFace>()
  if (setting.embed) for (const face of faces) wanted.set(`${face.style}\u0000${face.family}`, face)
  const oldTable = pkg.fontTable && parts[pkg.fontTable] ? strFromU8(parts[pkg.fontTable]) : ''
  const classes = fontClasses(parts, wanted, oldTable, charsets)
  const slots = readSlots(pkg)
  const keep = new Set<Slot>()
  const add: EmbedFace[] = []
  for (const face of wanted.values()) {
    const slot = slots.find((s) => s.family === face.family && s.style === face.style)
    const own = slot && slotFace(pkg, slot)
    if (slot && own && (face.stored || sameBytes(own, face.bytes))) keep.add(slot)
    else add.push(face)
  }
  const drop = slots.filter((slot) => !keep.has(slot))
  const embedding = wanted.size > 0
  const oldSettings =
    pkg.settings && parts[pkg.settings] ? strFromU8(parts[pkg.settings]) : undefined
  const newSettings = settingsXml(oldSettings, setting.scope, embedding)
  const settingsChanged = oldSettings === undefined ? embedding : newSettings !== oldSettings
  const charsetStale = [...classes].some(
    ([family, { charset }]) => ownCharset(oldTable, family) !== charset,
  )
  if (add.length === 0 && drop.length === 0 && !settingsChanged && !charsetStale) return docx

  const ctAdd: [string, string][] = []
  const ctDrop: string[] = []
  const mainRelsPath = relsPathOf(pkg.main)
  let mainRels = parts[mainRelsPath] ? strFromU8(parts[mainRelsPath]) : undefined
  const mainIds = new Set(relationshipsXml(mainRels).keys())
  const dir = pkg.main.slice(0, pkg.main.lastIndexOf('/') + 1)
  /** a part the main document did not have: its relationship and content type */
  const link = (path: string, type: string, contentType: string) => {
    mainRels = addRelationship(
      mainRels,
      `<Relationship Id="${freshId(mainIds)}" Type="${R_NS}/${type}" Target="${relativeTarget(pkg.main, path)}"/>`,
    )
    ctAdd.push([
      path,
      `application/vnd.openxmlformats-officedocument.wordprocessingml.${contentType}`,
    ])
  }

  if (settingsChanged) {
    const path = pkg.settings ?? `${dir}settings.xml`
    parts[path] = strToU8(newSettings)
    if (!pkg.settings) link(path, 'settings', 'settings+xml')
  }

  const tablePath = pkg.fontTable ?? `${dir}fontTable.xml`
  const tableRelsPath = relsPathOf(tablePath)
  if (pkg.fontTable || add.length > 0) {
    if (!pkg.fontTable) link(tablePath, 'fontTable', 'fontTable+xml')
    let tableRels = parts[tableRelsPath] ? strFromU8(parts[tableRelsPath]) : undefined
    const rels = relationshipsXml(tableRels)
    const usedIds = new Set(rels.keys())
    const keptIds = new Set([...keep].map((slot) => slot.rId))
    for (const slot of drop) {
      const rel = rels.get(slot.rId)
      if (!rel || keptIds.has(slot.rId)) continue
      tableRels = tableRels!.replace(rel.xml, '')
      rels.delete(slot.rId)
    }
    // a dropped part goes when no remaining relationship of the font table names it
    const named = new Set([...rels.values()].map((rel) => partPath(tablePath, rel.target)))
    for (const slot of drop)
      if (slot.path && !named.has(slot.path) && parts[slot.path]) {
        delete parts[slot.path]
        ctDrop.push(slot.path)
      }

    const fontDir = `${dir}fonts/`
    let next = 1
    for (const name of Object.keys(parts)) {
      const m = name.startsWith(fontDir)
        ? /^font(\d+)\.odttf$/i.exec(name.slice(fontDir.length))
        : null
      if (m) next = Math.max(next, Number(m[1]) + 1)
    }
    const fresh = new Map<string, Map<FaceStyle, string>>()
    for (const face of add) {
      const fontKey = newFontKey()
      const path = `${fontDir}font${next++}.odttf`
      const rId = freshId(usedIds)
      parts[path] = obfuscateOdttf(face.bytes, fontKey)
      tableRels = addRelationship(
        tableRels,
        `<Relationship Id="${rId}" Type="${FONT_REL}" Target="${relativeTarget(tablePath, path)}"/>`,
      )
      const family = fresh.get(face.family) ?? new Map<FaceStyle, string>()
      family.set(face.style, `<${SLOT_TAGS[face.style]} r:id="${rId}" w:fontKey="${fontKey}"/>`)
      fresh.set(face.family, family)
    }

    const table = parts[tablePath]
      ? strFromU8(parts[tablePath])
      : `${XML_DECL}<w:fonts xmlns:w="${W_NS}" xmlns:r="${R_NS}"></w:fonts>`
    parts[tablePath] = strToU8(rewriteFontTable(withRNamespace(table), slots, keep, fresh, classes))
    if (tableRels && /<Relationship\b/.test(tableRels)) parts[tableRelsPath] = strToU8(tableRels)
    else delete parts[tableRelsPath]
  }
  if (mainRels !== undefined) parts[mainRelsPath] = strToU8(mainRels)
  const contentTypes = parts['[Content_Types].xml']
    ? strFromU8(parts['[Content_Types].xml'])
    : `${XML_DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>`
  const odttf = Object.keys(parts).some((name) => /\.odttf$/i.test(name))
  parts['[Content_Types].xml'] = strToU8(
    contentTypesXml(contentTypes, { add: ctAdd, drop: ctDrop, odttf }),
  )
  return zipParts(parts)
}

/** the font table root declares the relationships namespace its slots use */
const withRNamespace = (table: string): string =>
  /<w:fonts\b[^>]*\bxmlns:r=/.test(table)
    ? table
    : table.replace(/<w:fonts\b/, `<w:fonts xmlns:r="${R_NS}"`)

interface FontClass {
  charset: string
  panose?: string
  family?: string
  pitch?: string
}

/**
 * Each embedded family's charset and PANOSE class (section 5). A face that lacks the
 * charset's code page bit is replaced in `wanted` by a copy with the bit set, no longer
 * `stored`, so that it is written anew.
 */
function fontClasses(
  parts: DocxParts,
  wanted: Map<string, EmbedFace>,
  oldTable: string,
  charsets?: Map<string, Charset | 'other'>,
): Map<string, FontClass> {
  const out = new Map<string, FontClass>()
  if (!wanted.size) return out
  const wants = charsets ?? docxFamilyCharsets(parts)
  const faces = [...wanted.values()]
  for (const family of new Set(faces.map((face) => face.family))) {
    const own = faces.filter((face) => face.family === family)
    const { charset, bit } = chooseCharset(
      wants.get(family.toLowerCase()),
      declaredCodePages(own.map((face) => face.bytes)),
      ownCharset(oldTable, family),
    )
    if (bit !== undefined)
      for (const face of own) {
        const bytes = withCodePageBit(face.bytes, bit)
        if (bytes !== face.bytes)
          wanted.set(`${face.style}\u0000${face.family}`, { ...face, bytes, stored: false })
      }
    const first = own.find((face) => face.style === 'regular') ?? own[0]
    out.set(family, { charset, ...faceClass(first.bytes) })
  }
  return out
}

/** the `w:charset` of `family`'s entry in a font table */
function ownCharset(table: string, family: string): string | undefined {
  return /<w:charset\b[^>]*?\sw:val="([^"]*)"/.exec(fontEntry(table, family) ?? '')?.[1]
}

/** the first `w:font` of `family` in a font table */
function fontEntry(table: string, family: string): string | undefined {
  for (const font of table.match(FONT_ELEMENT) ?? []) {
    const raw = NAME_ATTR.exec(font)?.[1]
    if (raw !== undefined && unescapeAttr(raw) === family) return font
  }
  return undefined
}

/** CT_Font's children before its w:embed* slots, in schema order */
const CT_FONT = [
  'w:altName',
  'w:panose1',
  'w:charset',
  'w:family',
  'w:notTrueType',
  'w:pitch',
  'w:sig',
]

/** A `w:font` body (slots removed) with the charset set and the class added where missing. */
function withClass(body: string, cls: FontClass): string {
  const found = new Map<string, string>()
  const rest = body.replace(
    /<(w:\w+)\b(?:[^>"']|"[^"]*"|'[^']*')*?(?:\/>|>[\s\S]*?<\/\1>)/g,
    (el, name: string) => {
      if (!CT_FONT.includes(name) || found.has(name)) return el
      found.set(name, el)
      return ''
    },
  )
  found.set('w:charset', `<w:charset w:val="${cls.charset}"/>`)
  if (cls.panose && !found.has('w:panose1'))
    found.set('w:panose1', `<w:panose1 w:val="${cls.panose}"/>`)
  if (cls.family && !found.has('w:family'))
    found.set('w:family', `<w:family w:val="${cls.family}"/>`)
  if (cls.pitch && !found.has('w:pitch')) found.set('w:pitch', `<w:pitch w:val="${cls.pitch}"/>`)
  return CT_FONT.map((name) => found.get(name) ?? '').join('') + rest
}

/**
 * Each `w:font`'s slots: the kept ones as the file has them and the new ones, in CT_Font
 * order, and an embedded family's charset and class.
 */
function rewriteFontTable(
  xml: string,
  slots: readonly Slot[],
  keep: ReadonlySet<Slot>,
  fresh: ReadonlyMap<string, ReadonlyMap<FaceStyle, string>>,
  classes: ReadonlyMap<string, FontClass>,
): string {
  const touched = new Set([...slots.map((s) => s.family), ...fresh.keys()])
  const seen = new Set<string>()
  let out = xml.replace(FONT_ELEMENT, (font) => {
    const raw = NAME_ATTR.exec(font)?.[1]
    const family = raw === undefined ? undefined : unescapeAttr(raw)
    if (family === undefined || !touched.has(family) || seen.has(family)) return font
    seen.add(family)
    const elements = STYLES.map(
      (style) =>
        fresh.get(family)?.get(style) ??
        slots.find((s) => s.family === family && s.style === style && keep.has(s))?.xml,
    ).filter((el): el is string => !!el)
    const open = /^<w:font\b(?:[^>"']|"[^"]*"|'[^']*')*?(\/?)>/.exec(font)!
    const body = open[1]
      ? ''
      : font
          .slice(open[0].length, -'</w:font>'.length)
          .replace(
            /<w:embed(?:Regular|Bold|Italic|BoldItalic)\b[^>]*?(?:\/>|>[\s\S]*?<\/w:embed\w+>)/g,
            '',
          )
    const start = open[1] ? open[0].replace(/\s*\/>$/, '>') : open[0]
    const cls = elements.length ? classes.get(family) : undefined
    return `${start}${cls ? withClass(body, cls) : body}${elements.join('')}</w:font>`
  })
  const missing = [...fresh.keys()].filter((family) => !seen.has(family))
  if (missing.length) {
    const added = missing
      .map((family) => {
        const cls = classes.get(family)
        return `<w:font w:name="${escapeMarkup(family)}">${cls ? withClass('', cls) : ''}${STYLES.map((style) => fresh.get(family)!.get(style) ?? '').join('')}</w:font>`
      })
      .join('')
    out = /<\/w:fonts>\s*$/.test(out)
      ? out.replace(/<\/w:fonts>\s*$/, () => `${added}</w:fonts>`)
      : out.replace(
          /<w:fonts\b([^>]*?)\/>/,
          (_m, attrs: string) => `<w:fonts${attrs}>${added}</w:fonts>`,
        )
  }
  return out
}

/** The parts as a zip, `[Content_Types].xml` first, the obfuscated fonts stored. */
function zipParts(parts: DocxParts): Uint8Array {
  const names = Object.keys(parts).filter((name) => !name.endsWith('/'))
  const ordered = ['[Content_Types].xml', ...names.filter((name) => name !== '[Content_Types].xml')]
  const zippable: Zippable = {}
  for (const name of ordered)
    if (parts[name]) zippable[name] = [parts[name], { level: /\.odttf$/i.test(name) ? 0 : 6 }]
  return zipSync(zippable)
}
