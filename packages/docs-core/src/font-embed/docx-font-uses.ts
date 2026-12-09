// SPDX-License-Identifier: Apache-2.0
/**
 * The fonts a Word package draws its text in, and the characters each draws per style
 * (docs/spec/font-embedding.md, sections 3 and 4): the input of the font list and of the
 * faces a save embeds. Read from the saved package itself, so Docs and the CLI agree: every
 * run of the body, headers, footers, notes and comments (text boxes included), its fonts
 * resolved through the document defaults, the paragraph and character style chains and the
 * theme, each character given to the slot Word draws it with (ASCII, high ANSI, East Asian
 * or complex script). The same walk gives the charset each family wants (section 5).
 */
import { decodeEntities } from '@gladoffice/docx-engine'
import { partPath } from '@gladoffice/platform/part-path'
import type { FaceStyle, FontUse } from '@gladoffice/platform/font-embed'
import { strFromU8 } from 'fflate'
import { charsetOfChar, charsetOfLang, type Charset } from './docx-charset'

export type DocxParts = Record<string, Uint8Array>

interface RunProps {
  ascii?: string
  hAnsi?: string
  eastAsia?: string
  /** w:eastAsiaTheme, resolved per run: a theme's script fonts depend on the language */
  eastAsiaTheme?: string
  cs?: string
  b?: boolean
  i?: boolean
  bCs?: boolean
  iCs?: boolean
  /** w:rtl or w:cs: the whole run is complex script */
  complex?: boolean
  /** w:lang w:eastAsia */
  eastAsiaLang?: string
}

interface Style {
  type: string
  basedOn?: string
  props: RunProps
}

interface ThemeGroup {
  latin?: string
  ea?: string
  cs?: string
  /** `a:font` by its script (Jpan, Hang, Hans, Hant, …) */
  scripts: Record<string, string>
}

interface ThemeFonts {
  major: ThemeGroup
  minor: ThemeGroup
}

const THEME_SCRIPT: Record<Charset, string | undefined> = {
  '00': undefined,
  '80': 'Jpan',
  '81': 'Hang',
  '86': 'Hans',
  '88': 'Hant',
}

// ---- a small XML tokenizer: tags and text, enough to walk WordprocessingML ----

const TOKEN =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!(?:[^>"']|"[^"]*"|'[^']*')*>|<(\/?)([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g
const ATTR = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

type Token =
  | { kind: 'open'; name: string; attrs: Record<string, string>; empty: boolean }
  | { kind: 'close'; name: string }
  | { kind: 'text'; text: string }

function* tokens(xml: string): Generator<Token> {
  TOKEN.lastIndex = 0
  for (let m = TOKEN.exec(xml); m; m = TOKEN.exec(xml)) {
    if (m[1] !== undefined) yield { kind: 'text', text: m[1] }
    else if (m[6] !== undefined) yield { kind: 'text', text: decodeEntities(m[6]) }
    else if (m[3] === undefined) continue
    else if (m[2]) yield { kind: 'close', name: m[3] }
    else {
      const attrs: Record<string, string> = {}
      ATTR.lastIndex = 0
      for (let a = ATTR.exec(m[4]); a; a = ATTR.exec(m[4]))
        attrs[a[1]] = decodeEntities(a[2] ?? a[3] ?? '')
      yield { kind: 'open', name: m[3], attrs, empty: m[5] === '/' }
    }
  }
}

const on = (attrs: Record<string, string>): boolean =>
  !/^(?:0|false|off)$/i.test(attrs['w:val'] ?? 'true')

/** A property element inside a w:rPr, applied to `props`. */
function applyProp(
  props: RunProps,
  name: string,
  attrs: Record<string, string>,
  theme: ThemeFonts,
): void {
  switch (name) {
    case 'w:rFonts': {
      const slot = (literal: string, themed: string) => {
        const ref = attrs[themed]
        if (ref) return themeFont(theme, ref)
        return attrs[literal] || undefined
      }
      const ascii = slot('w:ascii', 'w:asciiTheme')
      const hAnsi = slot('w:hAnsi', 'w:hAnsiTheme')
      const cs = slot('w:cs', 'w:cstheme')
      if (ascii) props.ascii = ascii
      if (hAnsi) props.hAnsi = hAnsi
      if (cs) props.cs = cs
      // set as a pair, so that a later layer's literal font hides an earlier theme font; the
      // literal beside a theme reference is what draws when the theme names no font
      if (attrs['w:eastAsiaTheme']) {
        props.eastAsiaTheme = attrs['w:eastAsiaTheme']
        props.eastAsia = attrs['w:eastAsia'] || undefined
      } else if (attrs['w:eastAsia']) {
        props.eastAsia = attrs['w:eastAsia']
        props.eastAsiaTheme = undefined
      }
      return
    }
    case 'w:b':
      props.b = on(attrs)
      return
    case 'w:i':
      props.i = on(attrs)
      return
    case 'w:bCs':
      props.bCs = on(attrs)
      return
    case 'w:iCs':
      props.iCs = on(attrs)
      return
    case 'w:rtl':
    case 'w:cs':
      props.complex = on(attrs)
      return
    case 'w:lang':
      if (attrs['w:eastAsia']) props.eastAsiaLang = attrs['w:eastAsia']
  }
}

/** a theme font; an empty East Asian one is the script font of `lang` */
function themeFont(theme: ThemeFonts, ref: string, lang?: string): string | undefined {
  const group = ref.startsWith('major') ? theme.major : theme.minor
  if (/EastAsia$/.test(ref)) {
    const script = THEME_SCRIPT[charsetOfLang(lang) ?? '00']
    return group.ea ?? (script ? group.scripts[script] : undefined)
  }
  if (/Bidi$/.test(ref)) return group.cs
  return group.latin
}

function readTheme(xml: string | undefined): ThemeFonts {
  const theme: ThemeFonts = { major: { scripts: {} }, minor: { scripts: {} } }
  if (!xml) return theme
  let group: ThemeGroup | null = null
  for (const t of tokens(xml)) {
    if (t.kind === 'open') {
      if (t.name === 'a:majorFont') group = theme.major
      else if (t.name === 'a:minorFont') group = theme.minor
      else if (group && (t.name === 'a:latin' || t.name === 'a:ea' || t.name === 'a:cs')) {
        const face = t.attrs.typeface
        if (face) group[t.name.slice(2) as 'latin' | 'ea' | 'cs'] = face
      } else if (group && t.name === 'a:font' && t.attrs.script && t.attrs.typeface) {
        group.scripts[t.attrs.script] = t.attrs.typeface
      }
    } else if (t.kind === 'close' && (t.name === 'a:majorFont' || t.name === 'a:minorFont'))
      group = null
  }
  return theme
}

/** styles.xml: the defaults' run properties, each style, and the default paragraph style. */
function readStyles(xml: string | undefined, theme: ThemeFonts) {
  const styles = new Map<string, Style>()
  const defaults: RunProps = {}
  let defaultParagraph: string | undefined
  if (!xml) return { styles, defaults, defaultParagraph }
  const stack: string[] = []
  let style: Style | null = null
  let target: RunProps | null = null
  let skip = 0
  for (const t of tokens(xml)) {
    if (t.kind === 'open') {
      const parent = stack[stack.length - 1]
      if (skip) {
        if (!t.empty) skip++
        continue
      }
      if (t.name === 'w:rPrChange') {
        if (!t.empty) skip = 1
        continue
      }
      if (t.name === 'w:style') {
        style = { type: t.attrs['w:type'] ?? 'paragraph', props: {} }
        const id = t.attrs['w:styleId']
        if (id) {
          styles.set(id, style)
          if (style.type === 'paragraph' && on({ 'w:val': t.attrs['w:default'] ?? '0' }))
            defaultParagraph = id
        }
      } else if (t.name === 'w:basedOn' && style && parent === 'w:style')
        style.basedOn = t.attrs['w:val']
      else if (t.name === 'w:rPr')
        target =
          parent === 'w:rPrDefault' ? defaults : parent === 'w:style' && style ? style.props : null
      else if (target && parent === 'w:rPr') applyProp(target, t.name, t.attrs, theme)
      if (!t.empty) stack.push(t.name)
    } else if (t.kind === 'close') {
      if (skip) {
        skip--
        continue
      }
      stack.pop()
      if (t.name === 'w:rPr') target = null
      else if (t.name === 'w:style') style = null
    }
  }
  return { styles, defaults, defaultParagraph }
}

/** a style's run properties with those of the styles it is based on beneath */
function chainProps(styles: Map<string, Style>, id: string | undefined): RunProps {
  const chain: RunProps[] = []
  const seen = new Set<string>()
  for (let at = id; at && !seen.has(at); at = styles.get(at)?.basedOn) {
    seen.add(at)
    const s = styles.get(at)
    if (s) chain.unshift(s.props)
  }
  return Object.assign({}, ...chain)
}

// ---- which slot draws a character ----

function inRanges(cp: number, ranges: readonly number[]): boolean {
  for (let i = 0; i < ranges.length; i += 2) if (cp >= ranges[i] && cp <= ranges[i + 1]) return true
  return false
}
// Hangul Jamo, CJK radicals to Bopomofo, Hangul, CJK ideographs, compatibility forms,
// fullwidth forms and the supplementary ideograph planes
const EAST_ASIAN = [
  0x1100, 0x11ff, 0x2e80, 0x31ff, 0x3200, 0x4dbf, 0x4e00, 0x9fff, 0xa960, 0xa97f, 0xac00, 0xd7ff,
  0xf900, 0xfaff, 0xfe30, 0xfe4f, 0xff00, 0xffef, 0x20000, 0x3ffff,
]
// Hebrew to Arabic Extended-A, the Indic scripts, Thai, Lao, Tibetan, Khmer, Arabic and
// Hebrew presentation forms
const COMPLEX = [
  0x0590, 0x08ff, 0x0900, 0x0dff, 0x0e00, 0x0fff, 0x1780, 0x17ff, 0xfb1d, 0xfdff, 0xfe70, 0xfeff,
]

type Slot = 'ascii' | 'hAnsi' | 'eastAsia' | 'cs'
function slotOf(cp: number, props: RunProps): Slot {
  if (props.complex || inRanges(cp, COMPLEX)) return 'cs'
  if (inRanges(cp, EAST_ASIAN)) return 'eastAsia'
  return cp < 0x80 ? 'ascii' : 'hAnsi'
}

const styleOf = (bold: boolean | undefined, italic: boolean | undefined): FaceStyle =>
  bold ? (italic ? 'boldItalic' : 'bold') : italic ? 'italic' : 'regular'

class Uses {
  private readonly byFamily = new Map<string, Map<FaceStyle, Set<string>>>()
  /** per family in lower case, its East Asian characters by charset ('' when none is known) */
  readonly eastAsian = new Map<string, Map<Charset | '', number>>()

  add(text: string, props: RunProps): void {
    for (const ch of text) {
      if (/\s/.test(ch)) continue
      const slot = slotOf(ch.codePointAt(0)!, props)
      const family =
        slot === 'ascii'
          ? (props.ascii ?? props.hAnsi)
          : slot === 'hAnsi'
            ? (props.hAnsi ?? props.ascii)
            : props[slot]
      if (!family) continue
      if (slot === 'eastAsia') {
        const charset = charsetOfLang(props.eastAsiaLang) ?? charsetOfChar(ch.codePointAt(0)!) ?? ''
        const key = family.toLowerCase()
        let counts = this.eastAsian.get(key)
        if (!counts) this.eastAsian.set(key, (counts = new Map()))
        counts.set(charset, (counts.get(charset) ?? 0) + 1)
      }
      const style = slot === 'cs' ? styleOf(props.bCs, props.iCs) : styleOf(props.b, props.i)
      let styles = this.byFamily.get(family)
      if (!styles) this.byFamily.set(family, (styles = new Map()))
      let chars = styles.get(style)
      if (!chars) styles.set(style, (chars = new Set()))
      chars.add(ch)
    }
  }

  /** a family the file names without drawing text in it (an embedded face kept) */
  name(family: string): void {
    if (!this.byFamily.has(family)) this.byFamily.set(family, new Map())
  }

  list(): FontUse[] {
    return [...this.byFamily].map(([family, styles]) => ({
      family,
      text: Object.fromEntries([...styles].map(([style, chars]) => [style, [...chars].join('')])),
    }))
  }

  /** the families drawing text, in lower case */
  drawn(): Set<string> {
    const out = new Set<string>()
    for (const [family, styles] of this.byFamily)
      if ([...styles.values()].some((chars) => chars.size)) out.add(family.toLowerCase())
    return out
  }
}

/** One content part's runs into `uses`. */
function scanPart(
  xml: string,
  uses: Uses,
  styles: ReturnType<typeof readStyles>,
  theme: ThemeFonts,
  themeLang: string | undefined,
): void {
  const stack: string[] = []
  const paragraphs: (string | undefined)[] = []
  const runs: { props: RunProps; style?: string; resolved?: RunProps }[] = []
  let skip = 0
  let inText = false
  for (const t of tokens(xml)) {
    if (t.kind === 'text') {
      const run = runs[runs.length - 1]
      if (!inText || !run) continue
      if (!run.resolved) {
        const resolved: RunProps = {
          ...styles.defaults,
          ...chainProps(
            styles.styles,
            paragraphs[paragraphs.length - 1] ?? styles.defaultParagraph,
          ),
          ...chainProps(styles.styles, run.style),
          ...run.props,
        }
        if (resolved.eastAsiaTheme)
          resolved.eastAsia =
            themeFont(theme, resolved.eastAsiaTheme, themeLang ?? resolved.eastAsiaLang) ??
            resolved.eastAsia
        run.resolved = resolved
      }
      uses.add(t.text, run.resolved)
      continue
    }
    if (t.kind === 'close') {
      if (skip) {
        skip--
        continue
      }
      stack.pop()
      if (t.name === 'w:p') paragraphs.pop()
      else if (t.name === 'w:r') runs.pop()
      else if (t.name === 'w:t') inText = false
      continue
    }
    if (skip) {
      if (!t.empty) skip++
      continue
    }
    // the properties before a tracked change, and deleted text, are not drawn
    if (t.name === 'w:rPrChange' || t.name === 'w:pPrChange' || t.name === 'w:del') {
      if (!t.empty) skip = 1
      continue
    }
    const parent = stack[stack.length - 1]
    if (t.name === 'w:p') paragraphs.push(undefined)
    else if (t.name === 'w:r') runs.push({ props: {} })
    else if (t.name === 'w:pStyle' && parent === 'w:pPr' && stack[stack.length - 2] === 'w:p')
      paragraphs[paragraphs.length - 1] = t.attrs['w:val']
    else if (parent === 'w:rPr' && stack[stack.length - 2] === 'w:r') {
      const run = runs[runs.length - 1]
      if (run) {
        if (t.name === 'w:rStyle') run.style = t.attrs['w:val']
        else applyProp(run.props, t.name, t.attrs, theme)
      }
    } else if (t.name === 'w:t') inText = !t.empty
    if (!t.empty) stack.push(t.name)
  }
}

const RELS_TYPE = /Type="[^"]*\/([A-Za-z]+)"/
const RELS_TARGET = /Target="([^"]*)"/
const RELS_MODE = /TargetMode="External"/
const RELATIONSHIP = /<Relationship\b[^>]*>/g

/** The internal relationships of `owner` as [short type, package path]. */
export function docxRelationships(parts: DocxParts, owner: string): [string, string][] {
  const slash = owner.lastIndexOf('/')
  const relsPath = `${owner.slice(0, slash + 1)}_rels/${owner.slice(slash + 1)}.rels`
  const xml = parts[relsPath] ? strFromU8(parts[relsPath]) : ''
  const out: [string, string][] = []
  for (const rel of xml.match(RELATIONSHIP) ?? []) {
    const type = RELS_TYPE.exec(rel)?.[1]
    const target = RELS_TARGET.exec(rel)?.[1]
    if (!type || !target || RELS_MODE.test(rel)) continue
    const path = partPath(owner, decodeEntities(target))
    if (path) out.push([type, path])
  }
  return out
}

/** the main document part (word/document.xml in every file Word writes) */
export function docxMainPart(parts: DocxParts): string {
  return (
    docxRelationships(parts, '').find(([type]) => type === 'officeDocument')?.[1] ??
    'word/document.xml'
  )
}

const CONTENT = new Set(['header', 'footer', 'footnotes', 'endnotes', 'comments'])

/**
 * Every family the package's text is drawn in, with its characters per style, and the
 * families named in `alsoName` (a stored face's family) even when no text uses them.
 */
export function docxFontUses(parts: DocxParts, alsoName: readonly string[] = []): FontUse[] {
  const uses = scanPackage(parts)
  for (const family of alsoName) uses.name(family)
  return uses.list()
}

/**
 * The charset each family the package draws text in wants, by its name in lower case
 * (font-embedding.md, section 5): for East Asian text the one under which most of its
 * East Asian characters are drawn, by their runs' East Asian language, else by kana or
 * Hangul, else 86; for Latin text only, 00.
 */
export function docxFamilyCharsets(parts: DocxParts): Map<string, Charset> {
  const uses = scanPackage(parts)
  const out = new Map<string, Charset>()
  for (const family of uses.drawn()) out.set(family, '00')
  for (const [family, counts] of uses.eastAsian) {
    const [top] = [...counts].filter(([charset]) => charset).sort((a, b) => b[1] - a[1])
    out.set(family, top ? (top[0] as Charset) : '86')
  }
  return out
}

function scanPackage(parts: DocxParts): Uses {
  const text = (path: string | undefined) =>
    path && parts[path] ? strFromU8(parts[path]) : undefined
  const main = docxMainPart(parts)
  const rels = docxRelationships(parts, main)
  const theme = readTheme(text(rels.find(([type]) => type === 'theme')?.[1]))
  const styles = readStyles(text(rels.find(([type]) => type === 'styles')?.[1]), theme)
  const settings = text(rels.find(([type]) => type === 'settings')?.[1]) ?? ''
  const themeLang = /<w:themeFontLang\b[^>]*\bw:eastAsia="([^"]+)"/.exec(settings)?.[1]
  const uses = new Uses()
  const content = [main, ...rels.filter(([type]) => CONTENT.has(type)).map(([, path]) => path)]
  for (const path of new Set(content)) {
    const xml = text(path)
    if (xml) scanPart(xml, uses, styles, theme, themeLang)
  }
  return uses
}
