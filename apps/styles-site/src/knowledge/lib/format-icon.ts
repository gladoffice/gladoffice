// SPDX-License-Identifier: Apache-2.0
// GladOffice format icons (docs/spec/knowledge-site.md, Icons): one folded page per file format, in its category's colour, with a
// white Lucide glyph and the extension as its label. Pure functions that return SVG text:
// no DOM, no fonts (the label is drawn from outlines), no ids, so an icon can be inlined any
// number of times or saved as a file.
//
//   formatIcon({ ext: 'epub' })                      the detailed icon (48 px and up)
//   formatIcon({ ext: 'epub', size: 24 })            the small cut: no glyph, larger label
//   formatIcon({ ext: 'heic', category: 'picture' }) a category for an extension not listed
//   formatIcon({ ext: 'docx', label: false })        a blank page in the colour (chips)
//   kindTheme(colour)                                the accent shades a page needs
import { GLYPHS, LETTERS, LETTER_CAP } from './format-icon-data'

/** Category → base colour (the app's kind colour where there is one) and Lucide glyph. */
export const CATEGORIES: Record<string, { color: string; glyph: string }> = {
  document: { color: '#3276cd', glyph: 'text-align-start' }, // Document tile
  spreadsheet: { color: '#4fa16b', glyph: 'sheet' }, // Spreadsheet tile
  presentation: { color: '#d33922', glyph: 'presentation' }, // --kind-slides
  pdf: { color: '#ef4444', glyph: 'signature' }, // PDF tile
  picture: { color: '#8e24aa', glyph: 'image' }, // --kind-image
  vector: { color: '#f4b400', glyph: 'pen-tool' }, // --kind-design
  audio: { color: '#0097a7', glyph: 'audio-lines' }, // --kind-audio
  music: { color: '#c2185b', glyph: 'music' }, // --kind-music
  video: { color: '#5457d6', glyph: 'film' },
  ebook: { color: '#a8612c', glyph: 'book-open' },
  archive: { color: '#64748b', glyph: 'archive' },
  font: { color: '#1f5f8b', glyph: 'type' },
  code: { color: '#24292f', glyph: 'code-xml' }, // --kind-code
  text: { color: '#57606a', glyph: 'pilcrow' },
  data: { color: '#65af06', glyph: 'braces' }, // --kind-web
  model: { color: '#e8710a', glyph: 'box' },
  mail: { color: '#0e7fb8', glyph: 'mail' },
  calendar: { color: '#0e7fb8', glyph: 'calendar' },
  other: { color: '#6b7280', glyph: 'file' },
}

/** Each category's extensions. The order is the shade order (formatColor): the first keeps
 *  the category colour exactly, the next ones step away from it in turn. */
const EXTENSIONS: Record<string, string> = {
  document: 'docx odt rtf doc docm dotx pages wps',
  spreadsheet: 'xlsx csv ods xls xlsm tsv numbers xlsb xltx',
  presentation: 'pptx odp ppt pptm ppsx key potx',
  pdf: 'pdf xps djvu oxps djv',
  picture: 'jpg png heic webp gif avif tiff bmp psd ico raw',
  vector: 'svg glad ai eps dxf',
  audio: 'mp3 wav flac ogg opus m4a aac',
  music: 'gladmusic musicxml mid mxl abc',
  video: 'mp4 webm mov mkv avi m4v',
  ebook: 'epub azw3 mobi fb2 cbz cbr',
  archive: 'zip 7z tar rar gz bz2 xz',
  font: 'ttf woff2 otf woff',
  code: 'html js css ts py ipynb sql sh tex',
  text: 'txt md log srt vtt',
  data: 'json xml yaml toml sqlite ini',
  model: 'stl glb obj gltf 3mf',
  mail: 'eml msg mbox',
  calendar: 'ics vcf',
}
/** Other spellings of the same format: same icon colour, own label. */
export const ALIASES: Record<string, string> = { jpeg: 'jpg', tif: 'tiff', heif: 'heic', htm: 'html', markdown: 'md', midi: 'mid', yml: 'yaml', azw: 'azw3', tgz: 'gz' }
const clean = (ext: string) => String(ext).toLowerCase().replace(/^\./, '')
/** a format's id: the extension without the dot, other spellings mapped (`jpeg` is `jpg`) */
export const canonical = (ext: string) => ALIASES[clean(ext)] ?? clean(ext)
const BY_EXT: Record<string, string> = {}
const SHADE: Record<string, number> = {}
for (const [cat, list] of Object.entries(EXTENSIONS))
  list.split(' ').forEach((e, i) => {
    BY_EXT[e] = cat
    SHADE[e] = [0, 1, -1, 2, -2, 3, -3][i % 7]!
  })
/** Labels that differ from the upper-cased extension (too long for a page). */
const LABELS: Record<string, string> = { gladmusic: 'GLAD', musicxml: 'MXL', markdown: 'MD', sqlite: 'SQL' }

export const categoryOf = (ext: string): string => BY_EXT[canonical(ext)] ?? 'other'

// --- colour helpers -------------------------------------------------------------------
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const hex = (c: number[]) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
/** `amount` of `b` mixed into `a`. */
const mix = (a: string, b: string, amount: number) =>
  hex(rgb(a).map((v, i) => v + (rgb(b)[i]! - v) * amount))
const luminance = (h: string) => {
  const [r, g, b] = rgb(h).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}
const toHsl = (h: string): [number, number, number] => {
  const [r, g, b] = rgb(h).map((v) => v / 255) as [number, number, number]
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min
  if (!d) return [0, 0, l]
  const hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [hue * 60, d / (1 - Math.abs(2 * l - 1)), l]
}
const fromHsl = (h: number, s: number, l: number) => {
  const f = (k: number) => {
    const a = (k + h / 30) % 12
    return (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(a - 3, 9 - a, 1))) * 255
  }
  return hex([f(0), f(8), f(4)])
}
/** The colour made darker or lighter, hue and saturation kept, until it has `ratio` against `against`. */
const tone = (color: string, against: string, ratio: number, step = -0.01) => {
  const [h, sat, l] = toHsl(color)
  let c = color
  for (let v = l; v > 0.04 && v < 0.96 && contrast(c, against) < ratio; v += step) c = fromHsl(h, sat, v)
  return c
}
/** One shade step: 10 degrees of hue and 4 points of lightness. Greys step in lightness only. */
const SHADE_HUE = 10
const SHADE_LIGHT = 0.04
/**
 * A format's own colour: its category's colour, moved by the format's place in the category
 * (the first format keeps the category colour; the others step to either side of it), so two
 * formats of one category are told apart and still read as one family.
 */
export function formatColor(ext: string, category?: string): string {
  const key = canonical(ext)
  const base = (CATEGORIES[category ?? categoryOf(key)] ?? CATEGORIES.other!).color
  const step = SHADE[key] ?? 0
  if (!step) return base
  const [h, sat, l] = toHsl(base)
  return fromHsl((h + step * SHADE_HUE + 360) % 360, sat, Math.min(0.72, Math.max(0.16, l + step * SHADE_LIGHT)))
}

/** The colour moved towards `to` in small steps until it has `ratio` against `against`. */
const until = (color: string, to: string, against: string, ratio: number) => {
  let c = color
  for (let i = 1; i <= 50 && contrast(c, against) < ratio; i++) c = mix(color, to, i / 50)
  return c
}
/** The fill of a page or tile: the base colour, darkened only as far as white text needs (4.5:1). */
const fillOf = (color: string, ratio = 4.5) => until(color, '#000000', '#ffffff', ratio)
/** Pages and tiles: a bright colour (amber) keeps its hue and takes dark ink instead of white. */
const bright = (color: string) => contrast(color, '#ffffff') < 2.2
const pageColours = (color: string, base = color) =>
  bright(base) ? { fill: color, ink: mix(color, '#000000', 0.78) } : { fill: fillOf(color, 3.6), ink: '#ffffff' }
/** The fill of a format's page, as formatIcon draws it (for a page's own tints). */
export const formatFill = (ext: string, category?: string) =>
  pageColours(formatColor(ext, category), (CATEGORIES[category ?? categoryOf(ext)] ?? CATEGORIES.other!).color).fill

/**
 * The shades a web page takes from a kind or category colour.
 * `fill`/`onFill`: colour blocks and buttons; `ink`: text and thin marks on the page ground.
 */
export function kindTheme(color: string, { light = '#f6f5f1', dark = '#141518' } = {}) {
  // a pale colour (a viewer's tile) is darkened in its own hue; a kind colour towards black
  const fill = bright(color) && toHsl(color)[2] > 0.6 ? tone(color, '#ffffff', 5.5) : fillOf(color)
  const inkDark = until(color, '#ffffff', dark, 7)
  return {
    base: color,
    light: { fill, onFill: '#ffffff', ink: until(fill, '#000000', light, 5.2) },
    dark: { fill: inkDark, onFill: '#141518', ink: inkDark },
  }
}

// --- drawing ----------------------------------------------------------------------------
const n = (v: number) => +v.toFixed(2)

/** The label as one path, cap height `cap`, at most `maxWidth` wide, centred on (cx, baseline). */
function labelPath(text: string, cx: number, baseline: number, cap: number, maxWidth: number, refs?: { fill: string }) {
  const chars = [...text].filter((ch) => LETTERS[ch])
  const track = 28 // font units between letters
  const width = chars.reduce((w, ch) => w + LETTERS[ch]![0], 0) + track * (chars.length - 1)
  const s = Math.min(cap / LETTER_CAP, maxWidth / width)
  let x = cx - (width * s) / 2
  if (refs) {
    // in a symbol: one scaled group, each letter a reference to its one outline (iconSheet)
    let at = 0
    let uses = ''
    for (const ch of chars) {
      uses += `<use href="#ki-l-${ch}"${at ? ` x="${at}"` : ''}/>`
      at += LETTERS[ch]![0] + track
    }
    const k = +(n(s * 1000) / 1000).toFixed(5)
    return `<g fill="${refs.fill}" transform="translate(${n(x)} ${n(baseline)}) scale(${k} ${-k})">${uses}</g>`
  }
  let out = ''
  for (const ch of chars) {
    const [advance, d] = LETTERS[ch]!
    out += `<path transform="translate(${n(x)} ${n(baseline)}) scale(${n(s * 1000) / 1000} ${-n(s * 1000) / 1000})" d="${d}"/>`
    x += (advance + track) * s
  }
  return out
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ESC[c]!)

/**
 * @param {object} o
 * @param {string} o.ext        extension, with or without the dot
 * @param {string} [o.category] a key of CATEGORIES; looked up from the extension by default
 * @param {number} [o.size=64]  rendered size in px; under 48 the small cut is drawn
 * @param {string|false} [o.label] text on the page (default: the extension); false for a blank page
 * @param {string} [o.title]    accessible name; without it the icon is decorative
 * @param {string} [o.className]
 */
interface FormatIconOptions {
  ext?: string
  category?: string
  size?: number
  label?: string | false
  title?: string
  className?: string
}
/** the shapes of a cut, the same for every format: its page, label band, flap and the flap's shade */
function cutShapes(small: boolean) {
  // 64-unit grid. The small cut is a wider page with a deeper fold-free label area.
  const { x0, x1, y0, y1, r, f } = small
    ? { x0: 6, x1: 58, y0: 3, y1: 61, r: 7, f: 17 }
    : { x0: 10, x1: 54, y0: 3, y1: 61, r: 6, f: 15 }
  const page = `M${x0 + r} ${y0}H${x1 - f}L${x1} ${y0 + f}V${y1 - r}a${r} ${r} 0 0 1-${r} ${r}H${x0 + r}a${r} ${r} 0 0 1-${r}-${r}V${y0 + r}a${r} ${r} 0 0 1 ${r}-${r}Z`
  const fr = small ? 4 : 3.5 // the flap's rounded inner corner
  const flap = `M${x1 - f} ${y0}V${y0 + f - fr}a${fr} ${fr} 0 0 0 ${fr} ${fr}H${x1}Z`
  const shade = `M${x1 - f} ${y0 + f}H${x1}V${y0 + f + (small ? 7 : 6)}Z` // the flap's shadow on the page
  const bandTop = small ? 30 : 41
  const band = `M${x0} ${bandTop}H${x1}V${y1 - r}a${r} ${r} 0 0 1-${r} ${r}H${x0 + r}a${r} ${r} 0 0 1-${r}-${r}Z`
  return { x0, x1, y1, bandTop, page, flap, shade, band }
}

/** a format icon's drawing on its 64-unit grid, without the outer `<svg>` */
function formatIconBody({ ext = '', category, size = 64, label }: FormatIconOptions, refs = false): string {
  const key = clean(ext)
  const cat = CATEGORIES[category ?? categoryOf(key)] ?? CATEGORIES.other!
  const { fill, ink } = pageColours(formatColor(key, category), cat.color)
  const text = label === false ? '' : String(label ?? LABELS[key] ?? key).toUpperCase()
  const small = size < 48
  const { x0, x1, y1, bandTop, page, flap, shade, band } = cutShapes(small)
  const mid = (x0 + x1) / 2
  const bandOpacity = ink === '#ffffff' ? 0.2 : 0.12
  const flapFill = mix(fill, '#ffffff', 0.64)
  // in a symbol what depends only on the cut is drawn once in the sheet (cutDefs); the
  // symbol holds the format's colours
  const cut = small ? 's' : 'l'
  const parts = refs
    ? [
        `<use href="#ki-s-page-${cut}" fill="${fill}"/>`,
        text ? `<use href="#ki-s-band-${cut}" fill-opacity="${bandOpacity}"/>` : '',
        `<use href="#ki-s-top-${cut}" fill="${flapFill}"/>`,
      ]
    : [
        `<path d="${page}" fill="${fill}" style="${EDGE}"/>`,
        text ? `<path d="${band}" fill="#000" fill-opacity="${bandOpacity}"/>` : '',
        `<path d="${shade}" ${SHADE_PAINT}/>`,
        `<path d="${flap}" fill="${flapFill}"/>`,
        `<path d="${page}" ${rimPaint(small)}/>`,
      ]
  if (!small && text) {
    const s = 0.83 // the glyph: 20 units, left of the fold
    parts.push(
      `<g transform="translate(${n(mid - 12 * s - 3)} ${n(11.5)}) scale(${s})" fill="none" stroke="${ink}" stroke-width="${n(1.75 / s)}" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[cat.glyph]}</g>`,
    )
  }
  if (text) {
    const cap = small ? 16 : 9.5
    const baseline = (bandTop + y1) / 2 + cap / 2 + (small ? 0 : -0.3)
    const width = x1 - x0 - (small ? 8 : 10)
    parts.push(
      refs
        ? labelPath(text, mid, baseline, cap, width, { fill: ink })
        : `<g fill="${ink}">${labelPath(text, mid, baseline, cap, width)}</g>`,
    )
  }
  return parts.join('')
}
/** a page or tile's edge, off unless the page sets `--ki-edge` (the end call: knowledge.css) */
const EDGE = 'stroke:var(--ki-edge,none);stroke-width:var(--ki-edge-w,0)'
const SHADE_PAINT = 'fill="#000" fill-opacity=".22"'
// a hairline of light inside the edge keeps dark pages readable on dark grounds
const rimPaint = (small: boolean) =>
  `fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="${small ? 2 : 1}"`
/**
 * The shapes a cut's symbols share, each drawn once in the sheet: the page with its edge, the
 * label band, and the flap's shadow, the flap (its colour from the reference) and the
 * hairline, in the inline icon's order.
 */
function cutDefs(cut: 's' | 'l', used: string): string[] {
  const small = cut === 's'
  const { page, band, shade, flap } = cutShapes(small)
  const defs: string[] = []
  if (used.includes(`#ki-s-page-${cut}"`)) defs.push(`<path id="ki-s-page-${cut}" d="${page}" style="${EDGE}"/>`)
  if (used.includes(`#ki-s-band-${cut}"`)) defs.push(`<path id="ki-s-band-${cut}" d="${band}" fill="#000"/>`)
  if (used.includes(`#ki-s-top-${cut}"`))
    defs.push(
      `<g id="ki-s-top-${cut}"><path d="${shade}" ${SHADE_PAINT}/><path d="${flap}"/><path d="${page}" ${rimPaint(small)}/></g>`,
    )
  return defs
}
const a11yOf = (title?: string) => (title ? `role="img" aria-label="${esc(title)}"` : 'aria-hidden="true"')
export function formatIcon(o: FormatIconOptions = {}): string {
  const { size = 64, title, className = '' } = o
  return `<svg xmlns="http://www.w3.org/2000/svg" class="${esc(`ficon ${className}`.trim())}" width="${size}" height="${size}" viewBox="0 0 64 64" ${a11yOf(title)}>${formatIconBody(o)}</svg>`
}

// --- app tiles: the app's own kind tiles (apps/web/src/icons.ts, fileTile) -----------------
const PDF_LETTERS =
  '<path transform="translate(3.5 8.67) scale(0.0095)" fill="#fff" d="M277 450H171V702H0V0H277Q361 0 419 29Q477 58 506 109Q535 160 535 226Q535 287 507 337.5Q479 388 421 419Q363 450 277 450ZM361 226Q361 184 337 161Q313 138 264 138H171V314H264Q313 314 337 291Q361 268 361 226ZM1245 351Q1245 454 1199.5 534Q1154 614 1070.5 658Q987 702 877 702H614V0H877Q988 0 1071 44Q1154 88 1199.5 167.5Q1245 247 1245 351ZM1071 351Q1071 254 1017 200Q963 146 866 146H785V554H866Q963 554 1017 501Q1071 448 1071 351ZM1788 0V137H1502V285H1716V418H1502V702H1331V0Z"/>'
/**
 * App slug (the app's new-link slug) → its name, tile colour and glyph. Editors have the app's
 * saturated kind colours and a white glyph. Viewers (owner, 2026-11-12) each have a softer,
 * lighter tile in the hue of their format category, with the glyph in a dark shade of that hue.
 */
export const APPS: Record<string, { name: string; color: string; glyph: string | null; viewer?: boolean }> = {
  doc: { name: 'Document', color: '#3276cd', glyph: 'file-text' },
  sheet: { name: 'Spreadsheet', color: '#4fa16b', glyph: 'sheet' },
  slides: { name: 'Presentation', color: '#d33922', glyph: 'presentation' },
  pdf: { name: 'PDF', color: '#ef4444', glyph: null },
  design: { name: 'Design', color: '#f4b400', glyph: 'palette' },
  site: { name: 'Website & App', color: '#65af06', glyph: 'app-window' },
  movie: { name: 'Video', color: '#4f52e5', glyph: 'clapperboard' },
  text: { name: 'Code & Text', color: '#24292f', glyph: 'code-xml' },
  music: { name: 'Music & Scores', color: '#c2185b', glyph: 'music' },
  image: { name: 'Image', color: '#8e24aa', glyph: 'image' },
  svg: { name: 'SVG', color: '#795548', glyph: 'pen-tool' },
  audio: { name: 'Audio', color: '#0097a7', glyph: 'audio-lines' },
  ebook: { name: 'E-book', color: '#dbb48f', glyph: 'book-open', viewer: true },
  archive: { name: 'Archive', color: '#c2cad6', glyph: 'file-archive', viewer: true },
  font: { name: 'Font', color: '#9dbfe0', glyph: 'type', viewer: true },
  email: { name: 'Email', color: '#a3deea', glyph: 'mail', viewer: true },
  calendar: { name: 'Calendar & contacts', color: '#efdc8c', glyph: 'calendar', viewer: true },
  notebook: { name: 'Notebook', color: '#a8dcbf', glyph: 'notebook-text', viewer: true },
  video: { name: 'Video', color: '#bcbdf3', glyph: 'film', viewer: true },
  model: { name: '3D model', color: '#f6bf8c', glyph: 'box', viewer: true },
  paged: { name: 'DjVu & XPS', color: '#e0ace3', glyph: 'book-copy', viewer: true },
  cad: { name: 'CAD drawing', color: '#feaca1', glyph: 'drafting-compass', viewer: true },
}

/** The app's kind tile: a rounded square in the kind colour with its white glyph. */
function appTileBody(kind: string): string {
  const app = APPS[kind] ?? { name: '', color: '#c2cad6', glyph: 'file', viewer: true }
  const stroke = app.viewer ? tone(app.color, app.color, 7) : '#fff'
  const glyph = app.glyph
    ? `<g transform="translate(3.6 3.6) scale(0.7)" fill="none" stroke="${stroke}" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[app.glyph]}</g>`
    : PDF_LETTERS
  return `<rect width="24" height="24" rx="4.8" fill="${app.color}" style="${EDGE}"/>${glyph}`
}
interface TileOptions {
  kind: string
  size?: number
  title?: string
  className?: string
}

/** A Lucide glyph as a stroked 24-unit SVG in the current colour. */
const GLYPH_PAINT =
  'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"'

// --- the icon sheet (docs/spec/knowledge-site.md, Icons) -----------------------------------
// A page refers to each icon with `<use href="#ki-…">`; the id encodes the icon's inputs, so
// the build can draw every referred icon once as a `<symbol>` in the site's one icon file
// (iconSheet, scripts/knowledge-icons.ts) and point the references at it (pointIcons). `ki-f<l|s>[b]-<ext>`: a format icon, large or small cut, `b`
// blank (no label); `ki-t-<kind>` an app tile; `ki-g-<name>` a glyph.

/** a format icon's symbol id, or undefined when its inputs do not fit one (a custom label or category) */
function formatSymbolId({ ext = '', size = 64, label, category }: FormatIconOptions): string | undefined {
  if (category !== undefined || (label !== undefined && label !== false)) return undefined
  // the spelling, not the format id: `jpeg` keeps its own label
  return `ki-f${size < 48 ? 's' : 'l'}${label === false ? 'b' : ''}-${clean(ext)}`
}
// no viewBox: the symbol's own viewBox scales it to the whole svg
const use = (cls: string, size: number, title: string | undefined, id: string, paint = '') =>
  `<svg class="${esc(cls)}" width="${size}" height="${size}"${paint ? ` ${paint}` : ''} ${a11yOf(title)}><use href="#${id}"/></svg>`

/** a format icon as a reference to its symbol (the inline icon when no symbol fits) */
export function formatIconUse(o: FormatIconOptions = {}): string {
  const id = formatSymbolId(o)
  if (!id) return formatIcon(o)
  return use(`ficon ${o.className ?? ''}`.trim(), o.size ?? 64, o.title, id)
}
export const appTileUse = ({ kind, size = 64, title, className = '' }: TileOptions) =>
  use(`tile ${className}`.trim(), size, title, `ki-t-${kind}`)
// the glyph's paint is on its symbol
export const glyphUse = (name: string, size = 24) => use('gl', size, undefined, `ki-g-${name}`)

/** the symbol an id names, or undefined for an id no icon has */
function symbolOf(id: string): string | undefined {
  const f = /^ki-f([ls])(b?)-([a-z0-9]+)$/.exec(id)
  if (f) {
    const body = formatIconBody({ ext: f[3], size: f[1] === 's' ? 24 : 64, ...(f[2] ? { label: false } : {}) }, true)
    return `<symbol id="${id}" viewBox="0 0 64 64">${body}</symbol>`
  }
  const t = /^ki-t-([a-z0-9]+)$/.exec(id)
  if (t) return `<symbol id="${id}" viewBox="0 0 24 24">${appTileBody(t[1]!)}</symbol>`
  const g = /^ki-g-([a-z0-9-]+)$/.exec(id)
  if (g && GLYPHS[g[1]!]) return `<symbol id="${id}" viewBox="0 0 24 24" ${GLYPH_PAINT}>${GLYPHS[g[1]!]}</symbol>`
  return undefined
}

/** the ids an HTML text refers to with `<use href="#ki-…">`, in first-use order */
export const iconRefs = (html: string) => [...new Set([...html.matchAll(/<use href="#(ki-[a-z0-9-]+)"/g)].map((m) => m[1]!))]

/**
 * The icon file's text: every icon an HTML text refers to as a `<symbol>`, each drawn once. An
 * id no icon has throws, so a broken reference fails the build.
 */
export function iconSheet(html: string): string {
  const symbols = iconRefs(html).map((id) => {
    const symbol = symbolOf(id)
    if (!symbol) throw new Error(`no icon has the id "${id}"`)
    return symbol
  })
  // the shapes and label letters the symbols use, each drawn once
  const used = symbols.join('')
  const letters = [
    ...cutDefs('l', used),
    ...cutDefs('s', used),
    ...[...new Set(used.match(/#ki-l-[A-Z0-9]/g) ?? [])]
      .sort()
      // the outline without the space before a minus sign, which path data does not need
      .map((ref) => `<path id="${ref.slice(1)}" d="${LETTERS[ref.slice(-1)]![1].replaceAll(' -', '-')}"/>`),
  ]
  return symbols.length
    ? `<svg xmlns="http://www.w3.org/2000/svg">${letters.length ? `<defs>${letters.join('')}</defs>` : ''}${symbols.join('')}</svg>`
    : ''
}

/** a page's icon references pointed at the icon file at `file` (an absolute path) */
export const pointIcons = (html: string, file: string) => html.replaceAll('<use href="#ki-', `<use href="${file}#ki-`)
