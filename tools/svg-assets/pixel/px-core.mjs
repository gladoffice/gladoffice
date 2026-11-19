// SPDX-License-Identifier: Apache-2.0
// The `.px` text-grid format of the pixel asset family (README.md in this folder): parse a
// `.px` file, check it, build its SVG (integer rectangles merged per colour, frames as
// swappable groups), read a `.pxmap`. Pure functions with no imports, so the editor page
// can inline this file; the Node side (palette files, folders) is px.mjs.

const NAMESPACE = 'https://gladoffice.com/ns/svg-asset/1'
const CATEGORIES = [
  'people',
  'animals',
  'objects',
  'vehicles',
  'buildings',
  'nature',
  'symbols',
  'tiles',
]
const VIEWS = ['side', 'top-down', 'icon']
const TILE_KINDS = ['fill', 'wrap-x', 'slice9', 'slice3', 'edge13', 'strip-y']
const HEADER_KEYS = [
  'id',
  'name',
  'tags',
  'category',
  'view',
  'grid',
  'palette',
  'tile',
  'fps',
  'clip',
  'author',
]
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const LETTER = /^[A-Za-z0-9]$/
/** Size limits of an asset's SVG in bytes: warn above the first, fail above the second. */
const SIZE_WARN = 24 * 1024
const SIZE_MAX = 40 * 1024

/** A palette's colours by reference: `grass` (the base) and `grass.light` (a tone). */
export function paletteColours(palette) {
  const map = new Map()
  for (const s of palette.swatches) {
    map.set(s.id, s.color.toUpperCase())
    for (const [tone, color] of Object.entries(s.tones ?? {}))
      map.set(`${s.id}.${tone}`, color.toUpperCase())
  }
  return map
}

/**
 * Parses a `.px` text. Returns `{ header, clips, legend, frames, problems }`; `frames` is
 * `[{ name, rows: [string], line }]`, `legend` a Map from letter to reference (`null` for
 * transparent). Problems are `{ rule, message, line }`; parsing never throws.
 */
export function parsePx(text) {
  const header = {}
  const clips = []
  const legend = new Map()
  const frames = []
  const problems = []
  const problem = (rule, message, line) => problems.push({ rule, message, line })
  let mode = 'header'
  let frame = null
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  lines.forEach((raw, i) => {
    const line = i + 1
    const text = raw.replace(/\s+$/, '')
    if (!text.trim() || text.trimStart().startsWith('#')) return
    const frameMatch = /^frame\s+(\S+)\s*$/.exec(text)
    if (frameMatch || text === 'pixels') {
      frame = { name: frameMatch ? frameMatch[1] : null, rows: [], line }
      frames.push(frame)
      mode = 'rows'
      return
    }
    if (mode === 'rows') {
      frame.rows.push({ text: text.trim(), line })
      return
    }
    if (text === 'legend:') {
      mode = 'legend'
      return
    }
    if (mode === 'legend') {
      const m = /^\s+(\S)\s*=\s*(\S+)\s*$/.exec(raw)
      if (!m) {
        problem('legend', `a legend line is "  <letter> = <swatch>[.<tone>]", not "${text}"`, line)
        return
      }
      const [, letter, ref] = m
      if (legend.has(letter)) problem('legend', `the letter "${letter}" is defined twice`, line)
      if (letter === '.') {
        if (ref !== 'none') problem('legend', '"." is reserved for transparent: ". = none"', line)
        legend.set('.', null)
      } else if (!LETTER.test(letter))
        problem('legend', `"${letter}" is not a letter or digit (A-Z, a-z, 0-9)`, line)
      else legend.set(letter, ref === 'none' ? null : ref)
      return
    }
    const m = /^([a-z]+):\s*(.*)$/.exec(text)
    if (!m) {
      problem('header', `expected "key: value", "legend:" or "frame <name>", not "${text}"`, line)
      return
    }
    const [, key, value] = m
    if (!HEADER_KEYS.includes(key)) problem('header', `unknown key "${key}"`, line)
    else if (key === 'clip') {
      const c = /^([a-z0-9-]+)\s*=\s*(.+)$/.exec(value)
      if (!c) problem('clip', `a clip is "clip: <name> = <frame> <frame> …", not "${value}"`, line)
      else clips.push({ name: c[1], frames: c[2].trim().split(/\s+/), line })
    } else if (key in header) problem('header', `"${key}" is given twice`, line)
    else header[key] = { value: value.trim(), line }
  })
  if (!legend.has('.')) legend.set('.', null)
  return { header, clips, legend, frames, problems }
}

/** `16x24` → `[16, 24]`, or null. */
export function parseGrid(value) {
  const m = /^(\d+)x(\d+)$/.exec(value ?? '')
  if (!m) return null
  const g = [Number(m[1]), Number(m[2])]
  return g.every((n) => n >= 1 && n <= 256) ? g : null
}

/** `slice9 set pf-grass piece top-left` → `{ kind, set, piece }`, or null. */
function parseTile(value) {
  const words = value.split(/\s+/)
  const kind = words.shift()
  if (!TILE_KINDS.includes(kind)) return null
  const tile = { kind }
  while (words.length) {
    const key = words.shift()
    const v = words.shift()
    if (!['set', 'piece'].includes(key) || !v || !KEBAB.test(v)) return null
    tile[key] = v
  }
  return tile
}

/**
 * Checks a parsed `.px` against the format (README.md) and its palette. Returns
 * `{ errors, warnings, asset }`; `asset` (when there are no errors) is the normalised
 * asset `buildSvg` takes. `expectId`: the id the file name gives.
 */
export function checkPx(parsed, palettes, { expectId } = {}) {
  const errors = parsed.problems.map((p) => ({ ...p }))
  const warnings = []
  const error = (rule, message, line) => errors.push({ rule, message, line })
  const warn = (rule, message, line) => warnings.push({ rule, message, line })
  const h = parsed.header
  const get = (key) => h[key]?.value
  for (const key of ['id', 'name', 'tags', 'category', 'view', 'grid', 'palette', 'author'])
    if (!get(key)) error('header', `"${key}:" is missing`)
  const id = get('id')
  if (id && (!KEBAB.test(id) || !id.endsWith('-pixel') || id.length > 64))
    error('header', `id "${id}" must be kebab-case, at most 64 characters, ending in -pixel`)
  if (id && expectId && id !== expectId)
    error('header', `id "${id}" does not match the file name (${expectId}.px)`)
  if (get('name') && get('name').length > 40) error('header', 'name is longer than 40 characters')
  const tags = (get('tags') ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
  if (get('tags') && (tags.length < 3 || tags.length > 8))
    error('header', `tags: 3 to 8 comma-separated words, not ${tags.length}`)
  if (get('category') && !CATEGORIES.includes(get('category')))
    error('header', `category "${get('category')}" is not one of ${CATEGORIES.join(', ')}`)
  if (get('view') && !VIEWS.includes(get('view')))
    error('header', `view "${get('view')}" is not one of ${VIEWS.join(', ')}`)
  const grid = get('grid') ? parseGrid(get('grid')) : null
  if (get('grid') && !grid) error('header', `grid "${get('grid')}" must be WxH, 1 to 256 each`)
  const palette = get('palette') ? palettes[get('palette')] : null
  if (get('palette') && !palette)
    error('palette', `unknown palette "${get('palette')}" (${Object.keys(palettes).join(', ')})`)
  const tile = get('tile') ? parseTile(get('tile')) : null
  if (get('tile') && !tile)
    error(
      'header',
      `tile "${get('tile')}" must be "<${TILE_KINDS.join('|')}> [set <id>] [piece <id>]"`,
    )

  // Legend: every reference is a colour of the palette.
  const colours = palette ? paletteColours(palette) : new Map()
  if (palette)
    for (const [letter, ref] of parsed.legend)
      if (ref !== null && !colours.has(ref))
        error('palette', `legend "${letter} = ${ref}": ${ref} is not a colour of ${palette.id}`)

  // Frames: rectangular, the grid's size, letters from the legend.
  const frames = parsed.frames
  if (!frames.length) error('frames', 'no pixels: add "frame <name>" (or "pixels") and the rows')
  const names = new Set()
  for (const f of frames) {
    if (f.name === null && frames.length > 1)
      error('frames', '"pixels" is for a still; animated assets name every frame', f.line)
    if (f.name !== null) {
      if (!KEBAB.test(f.name)) error('frames', `frame name "${f.name}" must be kebab-case`, f.line)
      if (names.has(f.name)) error('frames', `frame "${f.name}" is given twice`, f.line)
      names.add(f.name)
    }
    const label = f.name ?? 'pixels'
    if (grid && f.rows.length !== grid[1])
      error('rows', `${label}: ${f.rows.length} rows, the grid is ${grid[1]} high`, f.line)
    for (const row of f.rows) {
      if (grid && row.text.length !== grid[0])
        error(
          'rows',
          `${label}: a row of ${row.text.length} letters, the grid is ${grid[0]} wide`,
          row.line,
        )
      const unknown = [...new Set([...row.text].filter((c) => !parsed.legend.has(c)))]
      if (unknown.length)
        error('rows', `${label}: letters not in the legend: ${unknown.join(' ')}`, row.line)
    }
    if (f.rows.every((r) => [...r.text].every((c) => parsed.legend.get(c) === null)))
      error('frames', `${label}: the frame is empty`, f.line)
  }
  const used = new Set(frames.flatMap((f) => f.rows.flatMap((r) => [...r.text])))
  for (const [letter] of parsed.legend)
    if (letter !== '.' && !used.has(letter)) warn('legend', `the letter "${letter}" is never used`)

  // Clips and fps: an animated asset names its clips; a still has none.
  if (frames.length > 1) {
    if (!parsed.clips.length) error('clip', 'an animated asset lists its clips ("clip: walk = …")')
    const fps = Number(get('fps'))
    if (!Number.isInteger(fps) || fps < 1 || fps > 30) error('fps', '"fps:" must be 1 to 30')
    const inClip = new Set()
    const clipNames = new Set()
    for (const c of parsed.clips) {
      if (clipNames.has(c.name)) error('clip', `clip "${c.name}" is given twice`, c.line)
      clipNames.add(c.name)
      for (const name of c.frames) {
        if (!names.has(name))
          error('clip', `clip "${c.name}" names an unknown frame "${name}"`, c.line)
        inClip.add(name)
      }
    }
    for (const name of names) if (!inClip.has(name)) warn('clip', `frame "${name}" is in no clip`)
  } else if (parsed.clips.length || get('fps')) error('clip', 'a still has no clips and no fps')

  if (errors.length) return { errors, warnings, asset: null }

  const pixelFrames = frames.map((f) => ({
    name: f.name,
    pixels: f.rows.map((r) => [...r.text].map((c) => parsed.legend.get(c))),
  }))
  const asset = {
    id,
    name: get('name'),
    tags,
    category: get('category'),
    view: get('view'),
    grid,
    palette: palette.id,
    tile,
    fps: frames.length > 1 ? Number(get('fps')) : null,
    clips: Object.fromEntries(parsed.clips.map((c) => [c.name, c.frames])),
    author: get('author'),
    frames: pixelFrames,
  }

  // Ground line: a side-view subject that stands keeps its lowest row in every frame,
  // except frames named for leaving the ground.
  if (asset.view === 'side' && ['people', 'animals', 'vehicles'].includes(asset.category)) {
    const airborne = /^(jump|fall|hurt|climb|fly|flap|hop)/
    const bottoms = pixelFrames
      .filter((f) => f.name === null || !airborne.test(f.name))
      .map((f) => ({ name: f.name, bottom: lowestRow(f.pixels) }))
    const ground = bottoms[0]?.bottom
    for (const b of bottoms)
      if (b.bottom !== ground)
        warn(
          'ground',
          `frame "${b.name}": lowest painted row ${b.bottom + 1}, frame 1 has ${ground + 1} (feet off the ground line?)`,
        )
  }
  return { errors, warnings, asset }
}

/** The lowest row with a painted pixel (-1 for an empty frame). */
export function lowestRow(pixels) {
  for (let y = pixels.length - 1; y >= 0; y--) if (pixels[y].some((c) => c !== null)) return y
  return -1
}

/** The largest whole zoom whose longer side stays at most 1000. */
export function zoomFor([w, h]) {
  return Math.max(1, Math.floor(1000 / Math.max(w, h)))
}

/**
 * Rectangles covering one frame, per colour reference, merged: horizontal runs first,
 * then a run extends down while the next row repeats it. Returns Map(ref → [[x, y, w, h]]).
 */
export function mergeRects(pixels) {
  const H = pixels.length
  const W = pixels[0]?.length ?? 0
  const done = pixels.map((row) => row.map(() => false))
  const out = new Map()
  for (let y = 0; y < H; y++) {
    let x = 0
    while (x < W) {
      const ref = pixels[y][x]
      if (ref === null || done[y][x]) {
        x++
        continue
      }
      let x1 = x
      while (x1 < W && pixels[y][x1] === ref && !done[y][x1]) x1++
      let y1 = y + 1
      const sameRun = (yy) => {
        for (let xx = x; xx < x1; xx++) if (pixels[yy][xx] !== ref || done[yy][xx]) return false
        return true
      }
      while (y1 < H && sameRun(y1)) y1++
      for (let yy = y; yy < y1; yy++) for (let xx = x; xx < x1; xx++) done[yy][xx] = true
      if (!out.has(ref)) out.set(ref, [])
      out.get(ref).push([x, y, x1 - x, y1 - y])
      x = x1
    }
  }
  return out
}

const escapeXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** One path per colour: `M x y h w v h h -w z` per rectangle. */
function framePaths(pixels, colours, order, indent) {
  const rects = mergeRects(pixels)
  const refs = [...rects.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b))
  return refs.map((ref) => {
    const d = rects
      .get(ref)
      .map(([x, y, w, h]) => `M${x} ${y}h${w}v${h}h${-w}z`)
      .join('')
    return `${indent}<path data-gladoffice-swatch="${ref}" fill="${colours.get(ref)}" d="${d}"/>`
  })
}

/** The metadata block of an asset (svg-asset-library.md section 2, plus `pixel`). */
function assetMetadata(asset, palette) {
  const colours = paletteColours(palette)
  const used = new Set(asset.frames.flatMap((f) => f.pixels.flat()).filter((r) => r !== null))
  const swatches = []
  for (const s of palette.swatches) {
    const tones = Object.entries(s.tones ?? {}).filter(([t]) => used.has(`${s.id}.${t}`))
    if (!used.has(s.id) && !tones.length) continue
    const sw = { id: s.id, color: colours.get(s.id) }
    if (tones.length) sw.tones = Object.fromEntries(tones.map(([t, c]) => [t, c.toUpperCase()]))
    swatches.push(sw)
  }
  const [W, H] = asset.grid
  const animated = asset.frames.length > 1
  const stands = asset.view === 'side' && ['people', 'animals', 'vehicles'].includes(asset.category)
  const ground = stands ? lowestRow(asset.frames[0].pixels) + 1 : null
  const pixel = { grid: [W, H], zoom: zoomFor(asset.grid), palette: palette.id }
  if (asset.tile) pixel.tile = asset.tile
  if (animated) pixel.frames = { fps: asset.fps, clips: asset.clips }
  return {
    format: 1,
    id: asset.id,
    name: asset.name,
    tags: asset.tags,
    category: asset.category,
    style: 'pixel',
    view: asset.view,
    rig: animated ? 'frames' : 'none',
    ground,
    size: null,
    swatches,
    bones: animated ? { sprite: { parent: null, pivot: [W / 2, ground ?? H] } } : {},
    poses: {},
    author: asset.author,
    pixel,
  }
}

/**
 * The asset's SVG: viewBox in art pixels, width and height the grid times the largest
 * whole zoom that keeps the longer side at most 1000, `shape-rendering="crispEdges"`,
 * one path per colour. An animated asset has one group per frame
 * (`data-gladoffice-slot="sprite"`, `data-gladoffice-skin="<frame>"`); only the first
 * shows, the others have `opacity="0"`.
 */
export function buildSvg(asset, palette) {
  const colours = paletteColours(palette)
  const order = [...colours.keys()]
  const [W, H] = asset.grid
  const k = zoomFor(asset.grid)
  const meta = assetMetadata(asset, palette)
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * k}" height="${H * k}" shape-rendering="crispEdges">`,
    `<metadata><gladoffice:asset xmlns:gladoffice="${NAMESPACE}">${escapeXml(JSON.stringify(meta))}</gladoffice:asset></metadata>`,
  ]
  if (asset.frames.length === 1) out.push(...framePaths(asset.frames[0].pixels, colours, order, ''))
  else
    asset.frames.forEach((f, i) => {
      out.push(
        `<g data-gladoffice-bone="sprite" data-gladoffice-slot="sprite" data-gladoffice-skin="${f.name}"${i ? ' opacity="0"' : ''}>`,
        ...framePaths(f.pixels, colours, order, '  '),
        '</g>',
      )
    })
  out.push('</svg>', '')
  return out.join('\n')
}

/** Parses, checks and builds in one step. Returns `{ errors, warnings, asset, svg }`. */
export function compilePx(text, palettes, options) {
  const result = checkPx(parsePx(text), palettes, options)
  if (!result.asset) return { ...result, svg: null }
  const svg = buildSvg(result.asset, palettes[result.asset.palette])
  const bytes = new TextEncoder().encode(svg).length
  if (bytes > SIZE_MAX)
    result.errors.push({ rule: 'size', message: `the SVG is ${bytes} bytes, over ${SIZE_MAX}` })
  else if (bytes > SIZE_WARN)
    result.warnings.push({ rule: 'size', message: `the SVG is ${bytes} bytes, over ${SIZE_WARN}` })
  return { ...result, svg: result.errors.length ? null : svg }
}

/** CIE L* (0–100) of a `#rrggbb` colour. */
export function lightness(hex) {
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255))
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y
}

/** Moss-4 level (0 darkest … 3 lightest) of a colour, by L*. */
export function mossLevel(hex) {
  const l = lightness(hex)
  return l < 32 ? 0 : l < 55 ? 1 : l < 76 ? 2 : 3
}

/**
 * The colour of a four-shade palette (moss-4 and the like: one swatch, base and three
 * tones) that stands for `hex`: its moss level picks the shade, darkest to lightest.
 */
export function shadeOf(hex, palette) {
  const shades = [...paletteColours(palette).values()].sort((a, b) => lightness(a) - lightness(b))
  return shades[mossLevel(hex)] ?? hex
}

/** Parses a `.pxmap`: `cell: WxH`, `zoom: n`, `legend:` (`  a = <asset id>`), `rows:` and the rows. */
export function parsePxmap(text, name = 'map') {
  const map = { name, cell: [16, 16], zoom: 3, legend: {}, rows: [] }
  let mode = 'header'
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\s+$/, '')
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    if (line === 'legend:' || line === 'rows:') {
      mode = line.slice(0, -1)
      continue
    }
    if (mode === 'rows') map.rows.push(line.trim())
    else if (mode === 'legend') {
      const m = /^\s+(\S)\s*=\s*(\S+)$/.exec(raw)
      if (!m) throw new Error(`${name}: bad legend line "${line}"`)
      map.legend[m[1]] = m[2] === 'none' ? null : m[2]
    } else {
      const m = /^(cell|zoom):\s*(\S+)$/.exec(line)
      if (!m) throw new Error(`${name}: expected cell:, zoom:, legend: or rows:, not "${line}"`)
      if (m[1] === 'cell') map.cell = parseGrid(m[2]) ?? map.cell
      else map.zoom = Math.max(1, Number(m[2]) || 3)
    }
  }
  return map
}
