// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
/**
 * Template image assets: files in assets/img, provenance in assets/manifest.json.
 * Shared by validate-core.mjs (CLI + tests) and the image tools. Pure checks,
 * no network.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
export const ASSETS_ROOT = join(here, '..', 'assets')

export const ASSET_NAME_RE = /^[a-z0-9][a-z0-9-]*\.(webp|svg|png|jpg)$/
export const ASSET_LIMITS = {
  rasterBytes: 400_000,
  svgBytes: 200_000,
  maxSide: 2400,
  templateBytes: 1_500_000,
  /** a data URL in a picture source this long or longer must be a shipped picture */
  embeddedChars: 8192,
  /** a template's sound file (template-semantics.md, Sound file): about 60 s of LAME V2 */
  soundBytes: 1_500_000,
}
/** a template's sound file, beside the pictures in assets/img (template-semantics.md, Sound file) */
export const SOUND_NAME_RE = /^[a-z0-9][a-z0-9-]*\.mp3$/
const KINDS = new Set(['photo', 'illustration', 'texture', 'pattern', 'graphic'])
const METHODS = new Set(['native', 'api', 'code', 'cutout', 'extracted'])

export function loadAssets(root = ASSETS_ROOT) {
  const manifestPath = join(root, 'manifest.json')
  const manifest = existsSync(manifestPath)
    ? (JSON.parse(readFileSync(manifestPath, 'utf8')).assets ?? {})
    : {}
  const files = new Map()
  const imgDir = join(root, 'img')
  if (existsSync(imgDir)) {
    // pictures only: not the thumbnails' folder (IMAGES.md, Style pictures)
    for (const entry of readdirSync(imgDir, { withFileTypes: true })) {
      const name = entry.name
      if (name.startsWith('.') || !entry.isFile()) continue
      const path = join(imgDir, name)
      files.set(name, { bytes: statSync(path).size, path })
    }
  }
  return { root, manifest, files }
}

/** Width/height from the file header (png, jpg, webp, svg); null when unknown */
export function imageSize(buf, name) {
  const ext = name.split('.').pop()
  if (ext === 'png' && buf.length >= 24)
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
  if (ext === 'webp' && buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF') {
    const chunk = buf.toString('ascii', 12, 16)
    if (chunk === 'VP8 ')
      return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff }
    if (chunk === 'VP8L') {
      const b = buf.readUInt32LE(21)
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }
    }
    if (chunk === 'VP8X')
      return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 }
    return null
  }
  if (ext === 'jpg') {
    let i = 2
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null
      const marker = buf[i + 1]
      const len = buf.readUInt16BE(i + 2)
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) }
      i += 2 + len
    }
    return null
  }
  if (ext === 'svg') {
    const text = buf.toString('utf8', 0, Math.min(buf.length, 4096))
    const vb = text.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/)
    if (vb) return { width: Math.round(+vb[1]), height: Math.round(+vb[2]) }
    const w = text.match(/\bwidth\s*=\s*["']([\d.]+)/)
    const h = text.match(/\bheight\s*=\s*["']([\d.]+)/)
    if (w && h) return { width: Math.round(+w[1]), height: Math.round(+h[1]) }
  }
  return null
}

/** Reasons an SVG is unsafe or non-portable inside <img> / exports */
export function svgProblems(text) {
  const out = []
  const local = (v) => v.startsWith('#') || v.startsWith('data:')
  if (/<script\b/i.test(text)) out.push('svg contains <script>')
  // handlers may follow whitespace, a quote or a slash: <svg/onload=…>
  if (/(?:^|[\s/"'])on[a-z]+\s*=/i.test(text)) out.push('svg contains an on* event handler')
  if (/<foreignObject\b/i.test(text)) out.push('svg contains <foreignObject>')
  // quoted or unquoted href / xlink:href
  for (const m of text.matchAll(/(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const v = (m[1] ?? m[2] ?? m[3]).trim()
    if (!local(v)) out.push(`svg references external "${v}"`)
  }
  // <set>/<animate> can rewrite an href at runtime
  if (/<(?:set|animate)\b[^>]*attributeName\s*=\s*["']?(?:xlink:)?href/i.test(text))
    out.push('svg animates an href')
  // CSS: url(…) to anything but a fragment or data URL, and @import
  for (const m of text.matchAll(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi)) {
    if (!local(m[2].trim())) out.push(`svg css references external "${m[2].trim()}"`)
  }
  if (/@import\b/i.test(text)) out.push('svg css uses @import')
  return out
}

export function checkAsset(name, assets) {
  const errors = []
  if (!ASSET_NAME_RE.test(name))
    return [`asset "${name}": bad name (lowercase slug + .webp/.svg/.png/.jpg)`]
  const file = assets.files.get(name)
  const meta = assets.manifest[name]
  if (!file) errors.push(`asset "${name}": missing file in assets/img`)
  if (!meta) errors.push(`asset "${name}": not registered in assets/manifest.json`)
  if (!file || !meta) return errors
  const isSvg = name.endsWith('.svg')
  const limit = isSvg ? ASSET_LIMITS.svgBytes : ASSET_LIMITS.rasterBytes
  if (file.bytes > limit) errors.push(`asset "${name}": too large (${file.bytes} > ${limit} bytes)`)
  const buf = readFileSync(file.path)
  const size = imageSize(buf, name)
  if (!size) errors.push(`asset "${name}": cannot read image size`)
  else {
    if (!isSvg && Math.max(size.width, size.height) > ASSET_LIMITS.maxSide)
      errors.push(
        `asset "${name}": longest side ${Math.max(size.width, size.height)} > ${ASSET_LIMITS.maxSide}px`,
      )
    if (meta.width !== size.width)
      errors.push(`asset "${name}": manifest width ${meta.width} ≠ ${size.width}`)
    if (meta.height !== size.height)
      errors.push(`asset "${name}": manifest height ${meta.height} ≠ ${size.height}`)
  }
  if (meta.bytes !== file.bytes)
    errors.push(`asset "${name}": manifest bytes ${meta.bytes} ≠ ${file.bytes}`)
  if (isSvg) for (const p of svgProblems(buf.toString('utf8'))) errors.push(`asset "${name}": ${p}`)
  if (!KINDS.has(meta.kind))
    errors.push(`asset "${name}": kind must be one of ${[...KINDS].join('|')}`)
  if (!METHODS.has(meta.method))
    errors.push(`asset "${name}": method must be native|api|code|cutout|extracted`)
  for (const k of ['generator', 'author', 'license']) {
    if (typeof meta[k] !== 'string' || !meta[k].trim())
      errors.push(`asset "${name}": ${k} required`)
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.createdAt ?? ''))
    errors.push(`asset "${name}": createdAt YYYY-MM-DD required`)
  if ((meta.method === 'api' || meta.method === 'native') && !meta.prompt?.trim())
    errors.push(`asset "${name}": prompt required for ${meta.method} images`)
  if (meta.method === 'cutout') errors.push(...cutoutProblems(name, meta, assets.manifest))
  // a picture a template held as a data URL names that template (IMAGES.md, Embedded pictures)
  if (
    meta.method === 'extracted' &&
    !(typeof meta.extractedFrom === 'string' && meta.extractedFrom)
  )
    errors.push(`asset "${name}": extractedFrom (the template's id) required for extracted images`)
  // the sources are not published (IMAGES.md, Pictures outside git): a checkout without
  // assets/src/ checks only that one is named
  const sources = existsSync(join(assets.root, 'src'))
  if (
    meta.method === 'code' &&
    (!meta.source || (sources && !existsSync(join(assets.root, meta.source))))
  )
    errors.push(
      `asset "${name}": source file required for code images (got "${meta.source ?? ''}")`,
    )
  return errors
}

/** a cut-out (IMAGES.md, Cut-outs) names its original, which is no cut-out, and the kept box */
function cutoutProblems(name, meta, manifest) {
  const from = meta.derivedFrom
  const original = typeof from === 'string' ? manifest[from] : undefined
  if (!original) return [`asset "${name}": derivedFrom must name a picture in the manifest`]
  const errors = []
  if (original.method === 'cutout')
    errors.push(`asset "${name}": derivedFrom "${from}" is itself a cut-out`)
  const box = meta.cutoutBox
  const whole = (v) => Number.isInteger(v) && v >= 0
  if (
    !box ||
    !['x', 'y', 'width', 'height'].every((k) => whole(box[k])) ||
    !box.width ||
    !box.height
  )
    errors.push(`asset "${name}": cutoutBox {x, y, width, height} required for a cut-out`)
  return errors
}

/**
 * Problems of the template sound file `name` (template-semantics.md, Sound file): a slug
 * ending .mp3 and, when `assets` holds the pictures folder, there, at most
 * `ASSET_LIMITS.soundBytes`, starting with an ID3 tag or an MPEG audio frame.
 */
export function soundFileProblems(name, assets) {
  if (!SOUND_NAME_RE.test(name)) return [`a sound file named as a slug ending .mp3 ("${name}")`]
  if (!assets?.files) return []
  const file = assets.files.get(name)
  if (!file) return [`its sound file in assets/img (missing ${name})`]
  if (file.bytes > ASSET_LIMITS.soundBytes)
    return [`a sound file of at most ${ASSET_LIMITS.soundBytes} bytes (${name}: ${file.bytes} bytes)`]
  const head = readFileSync(file.path).subarray(0, 3)
  const mp3 =
    head.toString('latin1') === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)
  return mp3 ? [] : [`an MP3 sound file (${name} is not one)`]
}
