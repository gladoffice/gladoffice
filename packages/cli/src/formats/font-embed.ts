// SPDX-License-Identifier: Apache-2.0
/**
 * Font embedding from the command line (docs/spec/font-embedding.md, 6): `--embed-fonts`
 * on the commands that write docx, pptx, .gladdoc or .glad, and the `fonts` field of
 * `docs read`, `slides read` and `design read`. The readers here are small XML walks over the
 * saved file (a `.glad` is read by the editor's own reader, then walked): the families it
 * names with the characters each style draws,
 * the faces it already embeds and its stored setting. The status logic and the faces come
 * from `@gladoffice/fonts/embed`; the writers are the formats' own (WRITERS below).
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { parseFontTable, readEmbeddedFonts } from '@gladoffice/docx-engine'
import { fromBase64 } from '@gladoffice/platform/base64'
import {
  DEFAULT_FONT_EMBED_SETTING,
  type EmbedFace,
  type EmbedStatus,
  type FaceStyle,
  type FontEmbedSetting,
  type FontUse,
  type KeptFamily,
  type StoredFace,
} from '@gladoffice/platform/font-embed'
import type { CommandContext } from '../registry'
import { hostedFontsDir, pdfFallbackFontsDir, subsetWasmPath } from '../resources'
import { CliError, EXIT } from '../result'

let localFiles = false
/**
 * The font core, reading the GladOffice fonts and the subsetter from disk: it fetches
 * `hosted/<slug>/<file>` and `harfbuzz-subset.wasm` by URL, and Node's fetch has no
 * `file:` URLs (in a bundle those URLs do not even point at the files). Other URLs go to
 * Node's own fetch.
 */
export function configureLocalFontFiles(): void {
  if (!localFiles) {
    localFiles = true
    const fetchUrl = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (!url.startsWith('file:')) return fetchUrl(input, init)
      const path = fileURLToPath(url)
      const hosted = /[/\\]hosted[/\\]([^/\\]+)[/\\]([^/\\]+)$/.exec(path)
      const dir = hostedFontsDir()
      const local = path.endsWith('harfbuzz-subset.wasm')
        ? subsetWasmPath()
        : hosted && dir
          ? join(dir, hosted[1]!, hosted[2]!)
          : path
      try {
        return new Response(await readFile(local ?? path))
      } catch {
        if (hosted?.[1] === 'notosanssc') {
          const bytes = await readFile(join(pdfFallbackFontsDir(), 'notosanssc', hosted[2]!)).catch(
            () => null,
          )
          if (bytes) return new Response(bytes)
        }
        return new Response(null, { status: 404 })
      }
    }
  }
}

async function fontCore() {
  configureLocalFontFiles()
  return import('@gladoffice/fonts/embed')
}
/** the formats that carry embedded fonts; a .gladdoc is embedded through its docx */
type FontTarget = 'docx' | 'pptx' | 'glad'

const TARGETS: Record<string, FontTarget> = {
  docx: 'docx',
  docm: 'docx',
  dotx: 'docx',
  dotm: 'docx',
  pptx: 'pptx',
  glad: 'glad',
}

/** the target of a file extension, or undefined when the format embeds no fonts */
export function fontTarget(extension: string): FontTarget | undefined {
  return TARGETS[extension.toLowerCase()]
}

/** What a saved file says about its fonts. */
interface FileFonts {
  uses: FontUse[]
  stored: StoredFace[]
  setting: FontEmbedSetting
  /** the families the file embeds faces for now */
  embedded: string[]
}

/** The `fonts` field of a read: each family's status, whether it is embedded now, the setting. */
interface FontsField {
  setting: FontEmbedSetting
  families: { family: string; status: EmbedStatus | 'unknown'; embedded: boolean }[]
  /** why the statuses could not be worked out (the families are still listed) */
  note?: string
}

/** the font section of a read; never throws, so a read never fails over its fonts */
export async function fontsField(bytes: Uint8Array, target: FontTarget): Promise<FontsField> {
  let file: FileFonts
  try {
    file = await readFileFonts(bytes, target)
  } catch (error) {
    return {
      setting: { ...DEFAULT_FONT_EMBED_SETTING },
      families: [],
      note: `fonts not read: ${message(error)}`,
    }
  }
  const embedded = new Set(file.embedded.map((family) => family.toLowerCase()))
  const isEmbedded = (family: string) => embedded.has(family.toLowerCase())
  try {
    const { fontEmbedRows } = await fontCore()
    const rows = await fontEmbedRows(file.uses, file.stored)
    return {
      setting: file.setting,
      families: rows.map((row) => ({
        family: row.family,
        status: row.status,
        embedded: isEmbedded(row.family),
      })),
    }
  } catch (error) {
    return {
      setting: file.setting,
      families: file.uses.map((use) => ({
        family: use.family,
        status: 'unknown',
        embedded: isEmbedded(use.family),
      })),
      note: `font status unavailable: ${message(error)}`,
    }
  }
}

/** The families a save embedded, and those that stay names. */
interface EmbedOutcome {
  bytes: Uint8Array
  embedded: string[]
  kept: KeptFamily[]
}

/**
 * The file with `setting` stored and the chosen faces embedded (font-embedding.md, 4-5).
 * A chosen family that cannot be embedded stays a name: a `fonts_kept` warning names it.
 */
export async function embedFontsInto(
  bytes: Uint8Array,
  target: FontTarget,
  setting: FontEmbedSetting,
  ctx: Pick<CommandContext, 'warn'>,
): Promise<EmbedOutcome> {
  const file = await readFileFonts(bytes, target)
  const { embedFaces } = await fontCore()
  const { faces, kept } = await embedFaces(file.uses, file.stored, setting)
  const write = await writer(target)
  const out = await write(bytes, faces, setting)
  if (kept.length)
    ctx.warn({
      code: 'fonts_kept',
      message: `kept as font names, not embedded: ${kept.map((k) => `${k.family} (${k.reason})`).join(', ')}`,
    })
  return { bytes: out, embedded: [...new Set(faces.map((face) => face.family))], kept }
}

type FontWriter = (
  file: Uint8Array,
  faces: EmbedFace[],
  setting: FontEmbedSetting,
) => Uint8Array | Promise<Uint8Array>

/**
 * The formats' writers (font-embedding.md, 5), each a literal dynamic import (the CLI's
 * bundler needs a literal path); `name` is the function the module exports.
 */
const WRITERS: Record<FontTarget, { name: string; load?: () => Promise<Record<string, unknown>> }> =
  {
    docx: { name: 'embedDocxFonts', load: () => import('@gladoffice/docs-core/font-embed/docx') },
    pptx: { name: 'embedPptxFonts', load: () => import('@gladoffice/artboard/pptx/embed-fonts') },
    glad: {
      name: 'embedGladFonts',
      load: () => import('@gladoffice/artboard/export/glad-package'),
    },
  }

async function writer(target: FontTarget): Promise<FontWriter> {
  const entry = WRITERS[target]
  const write = entry.load ? (await entry.load())[entry.name] : undefined
  if (typeof write !== 'function')
    throw new CliError(
      EXIT.conversion,
      `embedding fonts in a .${target} is not available in this build`,
      undefined,
      { reason: 'unsupported' },
    )
  return write as FontWriter
}

/** the uses, stored faces, setting and embedded families of a saved file */
export async function readFileFonts(bytes: Uint8Array, target: FontTarget): Promise<FileFonts> {
  if (target === 'glad') return readGlad(bytes)
  const zip = await JSZip.loadAsync(bytes)
  return target === 'docx' ? readDocx(zip) : readPptx(zip)
}

/** one family's characters per style, collected while walking a file */
class Uses {
  private readonly map = new Map<string, { family: string; text: Map<FaceStyle, Set<string>> }>()

  add(family: string | undefined, style: FaceStyle, text = ''): void {
    const name = family?.trim()
    if (!name) return
    const key = name.toLowerCase()
    let use = this.map.get(key)
    if (!use) this.map.set(key, (use = { family: name, text: new Map() }))
    let chars = use.text.get(style)
    if (!chars) use.text.set(style, (chars = new Set()))
    for (const char of text) chars.add(char)
  }

  list(): FontUse[] {
    return [...this.map.values()].map(({ family, text }) => ({
      family,
      text: Object.fromEntries([...text].map(([style, chars]) => [style, [...chars].join('')])),
    }))
  }
}

function faceStyle(bold: boolean, italic: boolean): FaceStyle {
  return bold ? (italic ? 'boldItalic' : 'bold') : italic ? 'italic' : 'regular'
}

const attr = (xml: string, name: string): string | undefined =>
  new RegExp(`\\b${name}="([^"]*)"`).exec(xml)?.[1]

/** an OOXML on/off element or attribute value: absent is off, a bare element is on */
const onOff = (value: string | undefined): boolean =>
  value !== undefined && !/^(0|false|off)$/i.test(value)

const decode = (text: string): string =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex: string, n: string) =>
      String.fromCodePoint(parseInt(n, hex ? 16 : 10)),
    )
    .replace(/&amp;/g, '&')

async function text(zip: JSZip, path: string): Promise<string> {
  return (await zip.file(path)?.async('string')) ?? ''
}

// ---- docx -------------------------------------------------------------------------------

/** a docx element's toggle (`<w:b/>`, `<w:b w:val="0"/>`) */
function wToggle(rPr: string, name: string): boolean | undefined {
  const m = new RegExp(`<w:${name}(?:\\s[^>]*)?/?>`).exec(rPr)
  return m ? onOff(attr(m[0], 'w:val') ?? '1') : undefined
}

/** the family an `w:rFonts` names: its own name, or the theme's major or minor font */
function rFontsFamily(rPr: string, theme: { major?: string; minor?: string }): string | undefined {
  const fonts = /<w:rFonts\b[^>]*>/.exec(rPr)?.[0]
  if (!fonts) return undefined
  const named = attr(fonts, 'w:ascii') ?? attr(fonts, 'w:hAnsi') ?? attr(fonts, 'w:eastAsia')
  if (named) return named
  const themed = attr(fonts, 'w:asciiTheme') ?? attr(fonts, 'w:hAnsiTheme')
  return themed ? (themed.startsWith('major') ? theme.major : theme.minor) : undefined
}

async function readDocx(zip: JSZip): Promise<FileFonts> {
  const settings = await text(zip, 'word/settings.xml')
  const table = parseFontTable(await text(zip, 'word/fontTable.xml'))
  const stored: StoredFace[] = (await readEmbeddedFonts(zip, table)).map((face) => ({
    family: face.family,
    style: faceStyle(face.bold, face.italic),
    bytes: face.data,
  }))
  const embed = wToggle(settings, 'embedTrueTypeFonts') || stored.length > 0
  const usedSlices = /<w:docVar\b(?=[^>]*\bw:name="GladOfficeFontScope")[^>]*\bw:val="slices"/.test(
    settings,
  )
  const embedded = [...new Set(stored.map((face) => face.family))]
  const themeXml = await text(zip, 'word/theme/theme1.xml')
  const theme = {
    major: /<a:majorFont>[\s\S]*?<a:latin\b[^>]*typeface="([^"]*)"/.exec(themeXml)?.[1],
    minor: /<a:minorFont>[\s\S]*?<a:latin\b[^>]*typeface="([^"]*)"/.exec(themeXml)?.[1],
  }
  // the styles' fonts and toggles, with their basedOn chains
  const stylesXml = await text(zip, 'word/styles.xml')
  const defaults = /<w:rPrDefault>[\s\S]*?<\/w:rPrDefault>/.exec(stylesXml)?.[0] ?? ''
  const styles = new Map<string, { basedOn?: string; rPr: string }>()
  for (const m of stylesXml.matchAll(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/g)) {
    const id = attr(m[0], 'w:styleId')
    if (!id) continue
    const basedOn = /<w:basedOn\b[^>]*w:val="([^"]*)"/.exec(m[0])?.[1]
    styles.set(id, {
      ...(basedOn ? { basedOn } : {}),
      rPr: /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(m[0])?.[0] ?? '',
    })
  }
  const chain = (id: string | undefined): string[] => {
    const out: string[] = []
    for (let at = id; at && out.length < 16; at = styles.get(at)?.basedOn) {
      const style = styles.get(at)
      if (!style) break
      out.push(style.rPr)
    }
    return out
  }
  const uses = new Uses()
  const parts = Object.keys(zip.files).filter((path) =>
    /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(path),
  )
  for (const path of parts) {
    const xml = await text(zip, path)
    for (const p of xml.matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g)) {
      const pStyle = /<w:pStyle\b[^>]*w:val="([^"]*)"/.exec(p[0])?.[1]
      for (const r of p[0].matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)) {
        const rPr = /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(r[1]!)?.[0] ?? ''
        const rStyle = /<w:rStyle\b[^>]*w:val="([^"]*)"/.exec(rPr)?.[1]
        // the run's own formatting, then its character style, its paragraph style, the defaults
        const layers = [rPr, ...chain(rStyle), ...chain(pStyle ?? 'Normal'), defaults]
        const pick = <T>(read: (layer: string) => T | undefined) => {
          for (const layer of layers) {
            const value = read(layer)
            if (value !== undefined) return value
          }
          return undefined
        }
        const runText = [...r[1]!.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)]
          .map((t) => decode(t[1]!))
          .join('')
        if (!runText) continue
        const style = faceStyle(!!pick((l) => wToggle(l, 'b')), !!pick((l) => wToggle(l, 'i')))
        uses.add(
          pick((l) => rFontsFamily(l, theme)),
          style,
          runText,
        )
      }
    }
  }
  return {
    uses: uses.list(),
    stored,
    setting: embed
      ? {
          embed,
          scope: usedSlices
            ? 'slices'
            : wToggle(settings, 'saveSubsetFonts')
              ? 'characters'
              : 'font',
          families: embedded,
        }
      : { ...DEFAULT_FONT_EMBED_SETTING },
    embedded,
  }
}

// ---- pptx -------------------------------------------------------------------------------

/** an EOT container's sfnt payload (uncompressed; XOR undone), or null */
function eotPayload(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 16) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const size = view.getUint32(4, true)
  const flags = view.getUint32(12, true)
  if (flags & 0x4 || size === 0 || size > bytes.length) return null
  const data = bytes.slice(bytes.length - size)
  if (flags & 0x10000000) for (let i = 0; i < data.length; i++) data[i]! ^= 0x50
  return data
}

function relsMap(xml: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id')
    const target = attr(m[0], 'Target')
    if (id && target) out.set(id, target)
  }
  return out
}

/** a relationship target from `ppt/presentation.xml`, as a package path */
function pptTarget(target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = ['ppt']
  for (const part of target.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

const PPTX_STYLES: readonly FaceStyle[] = ['regular', 'bold', 'italic', 'boldItalic']

async function readPptx(zip: JSZip): Promise<FileFonts> {
  const presentation = await text(zip, 'ppt/presentation.xml')
  const root = /<p:presentation\b[^>]*>/.exec(presentation)?.[0] ?? ''
  const rels = relsMap(await text(zip, 'ppt/_rels/presentation.xml.rels'))
  const embedded: string[] = []
  const stored: StoredFace[] = []
  for (const m of presentation.matchAll(/<p:embeddedFont>([\s\S]*?)<\/p:embeddedFont>/g)) {
    const family = attr(/<p:font\b[^>]*>/.exec(m[1]!)?.[0] ?? '', 'typeface')
    if (!family) continue
    embedded.push(family)
    for (const style of PPTX_STYLES) {
      const id = attr(new RegExp(`<p:${style}\\b[^>]*>`).exec(m[1]!)?.[0] ?? '', 'r:id')
      const target = id && rels.get(id)
      const file = target ? zip.file(pptTarget(target)) : null
      const sfnt = file && eotPayload(await file.async('uint8array'))
      if (sfnt) stored.push({ family, style, bytes: sfnt })
    }
  }
  const embed = onOff(attr(root, 'embedTrueTypeFonts')) || stored.length > 0
  const custom = embed ? await text(zip, 'docProps/custom.xml') : ''
  const slices =
    custom && (await import('@gladoffice/pptx-artboard/embedded-fonts')).hasPptxFontSlices(custom)
  const themeXml = await text(zip, 'ppt/theme/theme1.xml')
  const major = /<a:majorFont>[\s\S]*?<a:latin\b[^>]*typeface="([^"]*)"/.exec(themeXml)?.[1]
  const minor = /<a:minorFont>[\s\S]*?<a:latin\b[^>]*typeface="([^"]*)"/.exec(themeXml)?.[1]
  const uses = new Uses()
  const slides = Object.keys(zip.files).filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path))
  for (const path of slides) {
    const xml = await text(zip, path)
    for (const sp of xml.matchAll(/<p:sp\b[^>]*>[\s\S]*?<\/p:sp>|<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g)) {
      const title = /<p:ph\b[^>]*type="(?:title|ctrTitle)"/.test(sp[0])
      for (const r of sp[0].matchAll(/<a:r>([\s\S]*?)<\/a:r>/g)) {
        const rPr = /<a:rPr\b[^>]*(?:\/>|>[\s\S]*?<\/a:rPr>)/.exec(r[1]!)?.[0] ?? ''
        const runText = decode(/<a:t>([^<]*)<\/a:t>/.exec(r[1]!)?.[1] ?? '')
        if (!runText) continue
        const head = /<a:rPr\b[^>]*>/.exec(rPr)?.[0] ?? ''
        const typeface = attr(/<a:latin\b[^>]*>/.exec(rPr)?.[0] ?? '', 'typeface')
        const family =
          typeface === '+mj-lt'
            ? major
            : typeface === '+mn-lt' || !typeface
              ? title
                ? major
                : minor
              : typeface
        uses.add(family, faceStyle(onOff(attr(head, 'b')), onOff(attr(head, 'i'))), runText)
      }
    }
  }
  return {
    uses: uses.list(),
    stored,
    setting: embed
      ? {
          embed,
          scope: slices ? 'slices' : onOff(attr(root, 'saveSubsetFonts')) ? 'characters' : 'font',
          families: embedded,
        }
      : { ...DEFAULT_FONT_EMBED_SETTING },
    embedded,
  }
}

// ---- .glad ------------------------------------------------------------------------------

type Json = Record<string, unknown>

/** every text in a design with the family, weight and slant it inherits */
function walkGlad(value: unknown, uses: Uses, family: string, bold: boolean, italic: boolean) {
  if (Array.isArray(value)) {
    for (const item of value) walkGlad(item, uses, family, bold, italic)
    return
  }
  if (!value || typeof value !== 'object') return
  const node = value as Json
  const own = typeof node.fontFamily === 'string' ? node.fontFamily : family
  const weight = typeof node.fontWeight === 'number' ? node.fontWeight >= 600 : bold
  const heavy = typeof node.bold === 'boolean' ? node.bold : weight
  const slant = typeof node.italic === 'boolean' ? node.italic : italic
  if (typeof node.text === 'string') uses.add(own, faceStyle(heavy, slant), node.text)
  for (const [key, child] of Object.entries(node))
    if (key !== 'text' && child && typeof child === 'object')
      walkGlad(child, uses, own, heavy, slant)
}

/** a design through the editor's reader (every page file, the faces as `data:` URLs) */
async function readGlad(bytes: Uint8Array): Promise<FileFonts> {
  const [{ readGlad: readDesign }, { gladFontSetting }] = await Promise.all([
    import('@gladoffice/artboard/export/glad-package'),
    import('@gladoffice/artboard/export/glad-fonts'),
  ])
  const doc = await readDesign(bytes)
  const stored: StoredFace[] = (doc.fonts?.files ?? []).map((face) => ({
    family: face.family,
    style: face.style,
    bytes: fromBase64(face.src.slice(face.src.indexOf(',') + 1)),
  }))
  const uses = new Uses()
  // a text without fontFamily is drawn in Inter (docs/format/glad.md, defaults)
  walkGlad(doc.pages, uses, 'Inter', false, false)
  return {
    uses: uses.list(),
    stored,
    setting: gladFontSetting(doc.fonts),
    embedded: [...new Set(stored.map((face) => face.family))],
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The warning codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const FONT_EMBED_WARNING_CODES = ['fonts_kept'] as const
