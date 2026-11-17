// SPDX-License-Identifier: Apache-2.0
/**
 * The samples contract (docs/spec/svg-editor.md, Samples, (a)–(e)): what is wrong with the
 * manifest, a sample file, a thumbnail or the translations. Read by `samples.test.ts`, which
 * the samples line runs before every commit; never part of the editor.
 */
import { createHash } from 'node:crypto'
import { artworkProject } from './artwork'
import { artworkToDotLottie } from './dotlottie'
import { exportLottie } from './io/lottie-export'
import { SVG_ASSET_CATEGORIES, type SampleTranslations, type SvgSample } from './samples'

export const LIMITS = {
  nameLength: 40,
  tags: [3, 8],
  tagLength: 24,
  side: [64, 2048],
  aspect: 3,
  fps: [24, 30, 60],
  duration: [500, 30_000],
  uses: 3,
  styles: 2,
  fileBytes: 307_200,
  totalBytes: 6 * 1024 * 1024,
  thumbSide: 480,
  thumbBytes: 32_768,
} as const

/** The 19 translated interface languages; zh-TW is generated from zh */
export const SAMPLE_LANGS = [
  'ar',
  'cs',
  'de',
  'es',
  'fr',
  'he',
  'hi',
  'id',
  'it',
  'ja',
  'ko',
  'ms',
  'nl',
  'pl',
  'pt',
  'ru',
  'th',
  'vi',
  'zh',
] as const

const FIELDS = new Set([
  'id',
  'name',
  'tags',
  'category',
  'width',
  'height',
  'thumbTime',
  'animated',
  'author',
  'uses',
  'styles',
])
/** the one Lottie warning a still may carry: a gradient drawn in its first stop */
const STILL_WARNING = 'io.lottie.gradientApproximation'
/** markup no sample has, whatever the Lottie export says */
const FORBIDDEN: [RegExp, string][] = [
  [/<script\b/i, 'a script'],
  [/\son[a-z]+\s*=/i, 'an event attribute'],
  [/<foreignObject\b/i, 'a foreignObject'],
  [/<clipPath\b|clip-path\s*[:=]/i, 'a clip'],
  [/<mask\b|\smask\s*=|[;{"\s]mask\s*:/i, 'a mask'],
  [/<filter\b|\sfilter\s*=|[;{"\s]filter\s*:/i, 'a filter'],
  [/<pattern\b/i, 'a pattern'],
  [/<use\b/i, 'a <use>'],
  [/@import\b/i, 'an @import'],
  [/@font-face\b/i, 'an embedded font'],
]
const ID = /^svg-[a-z0-9]+(?:-[a-z0-9]+)*$/

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n)

/** The first 12 hex digits of the SHA-256 of an English name: a translation's `source`. */
export const sourceHash = (text: string) =>
  createHash('sha256').update(text).digest('hex').slice(0, 12)

/** What is wrong with the manifest itself (fields, limits, vocabularies) */
export function manifestProblems(
  manifest: unknown,
  vocab: { uses: ReadonlySet<string>; styles: ReadonlySet<string> },
): string[] {
  const problems: string[] = []
  const m = manifest as { version?: unknown; samples?: unknown }
  if (!m || m.version !== 1) problems.push('samples.json: version must be 1')
  if (!Array.isArray(m?.samples)) return [...problems, 'samples.json: samples must be a list']
  const seen = new Set<string>()
  for (const [i, raw] of (m.samples as Record<string, unknown>[]).entries()) {
    const s = raw as Partial<SvgSample> & Record<string, unknown>
    const at = `samples[${i}]${typeof s?.id === 'string' ? ` ${s.id}` : ''}`
    if (!s || typeof s !== 'object') {
      problems.push(`${at}: not an object`)
      continue
    }
    for (const key of Object.keys(s))
      if (!FIELDS.has(key)) problems.push(`${at}: unknown field ${key}`)
    if (typeof s.id !== 'string' || !ID.test(s.id))
      problems.push(`${at}: id must be svg- then lower-case words joined by single -`)
    else if (seen.has(s.id)) problems.push(`${at}: id used twice`)
    else seen.add(s.id)
    if (
      typeof s.name !== 'string' ||
      !s.name.trim() ||
      s.name !== s.name.trim() ||
      [...s.name].length > LIMITS.nameLength
    )
      problems.push(`${at}: name must be 1–${LIMITS.nameLength} characters, no outer spaces`)
    const tags = s.tags
    if (!Array.isArray(tags) || tags.length < LIMITS.tags[0] || tags.length > LIMITS.tags[1])
      problems.push(`${at}: ${LIMITS.tags[0]}–${LIMITS.tags[1]} tags`)
    else {
      if (new Set(tags).size !== tags.length) problems.push(`${at}: a tag repeats`)
      for (const tag of tags)
        if (
          typeof tag !== 'string' ||
          !tag.trim() ||
          tag !== tag.trim() ||
          tag !== tag.toLowerCase() ||
          [...tag].length > LIMITS.tagLength
        )
          problems.push(
            `${at}: tag "${String(tag)}" must be lower case, 1–${LIMITS.tagLength} characters`,
          )
    }
    if (!(SVG_ASSET_CATEGORIES as readonly unknown[]).includes(s.category))
      problems.push(`${at}: category must be one of ${SVG_ASSET_CATEGORIES.join(', ')}`)
    const { width, height } = s
    if (
      !isInt(width) ||
      !isInt(height) ||
      Math.min(width, height) < LIMITS.side[0] ||
      Math.max(width, height) > LIMITS.side[1] ||
      Math.max(width, height) > LIMITS.aspect * Math.min(width, height)
    )
      problems.push(
        `${at}: width and height must be whole px, ${LIMITS.side[0]}–${LIMITS.side[1]}, the longer at most ${LIMITS.aspect} times the shorter`,
      )
    if (typeof s.thumbTime !== 'number' || !(s.thumbTime >= 0))
      problems.push(`${at}: thumbTime must be 0 or more ms`)
    if (typeof s.animated !== 'boolean') problems.push(`${at}: animated must be true or false`)
    if (typeof s.author !== 'string' || !s.author.trim()) problems.push(`${at}: author is missing`)
    if (s.uses !== undefined) {
      if (!Array.isArray(s.uses) || s.uses.length > LIMITS.uses)
        problems.push(`${at}: at most ${LIMITS.uses} uses`)
      else
        for (const use of s.uses)
          if (!vocab.uses.has(use)) problems.push(`${at}: unknown use ${String(use)}`)
    }
    if (s.styles !== undefined) {
      if (!Array.isArray(s.styles) || s.styles.length > LIMITS.styles)
        problems.push(`${at}: at most ${LIMITS.styles} styles`)
      else
        for (const style of s.styles)
          if (!vocab.styles.has(style)) problems.push(`${at}: unknown style ${String(style)}`)
    }
  }
  return problems
}

/**
 * What is wrong with one sample file; and whether it is animated. Text and pictures are
 * refused through the Lottie export, which skips them with a warning; an animation exports
 * with no warning, a still with none but the gradient approximation.
 */
export function fileProblems(
  sample: Pick<SvgSample, 'id' | 'width' | 'height' | 'thumbTime'> & { animated?: boolean },
  text: string,
  bytes: number,
): { problems: string[]; animated: boolean } {
  const at = `${sample.id}.svg`
  const problems: string[] = []
  if (bytes > LIMITS.fileBytes)
    problems.push(`${at}: ${bytes} bytes, more than ${LIMITS.fileBytes}`)
  const project = artworkProject(text)
  if (!project)
    return {
      problems: [
        ...problems,
        `${at}: not an SVG editor file (no metadata, or edited outside the editor)`,
      ],
      animated: false,
    }
  if (project.width !== sample.width || project.height !== sample.height)
    problems.push(
      `${at}: the artboard is ${project.width}×${project.height}, the manifest says ${sample.width}×${sample.height}`,
    )
  if (!(LIMITS.fps as readonly number[]).includes(project.fps))
    problems.push(`${at}: ${project.fps} fps; use 24, 30 or 60`)
  const animated = project.tracks.some((track) => track.keyframes.length > 0)
  if (animated && (project.duration < LIMITS.duration[0] || project.duration > LIMITS.duration[1]))
    problems.push(
      `${at}: lasts ${project.duration} ms; an animation lasts ${LIMITS.duration[0]}–${LIMITS.duration[1]} ms`,
    )
  if (sample.animated !== undefined && sample.animated !== animated)
    problems.push(`${at}: the manifest says animated ${sample.animated}, the file is ${animated}`)
  if (sample.thumbTime > (animated ? project.duration : 0))
    problems.push(`${at}: thumbTime ${sample.thumbTime} is after the end`)
  const { warnings, warningMessages } = exportLottie(project)
  warnings.forEach((warning, i) => {
    if (animated || warningMessages[i]?.key !== STILL_WARNING)
      problems.push(`${at}: Lottie export: ${warning}`)
  })
  if (!artworkToDotLottie(text)) problems.push(`${at}: no dotLottie export`)
  if (Object.values(project.nodes).some((node) => node.type === 'foreign'))
    problems.push(`${at}: has markup the editor does not draw itself`)
  // the markup the browser draws: the metadata is the editor's JSON
  const markup = text.replace(/<metadata[\s\S]*?<\/metadata>/g, '')
  for (const [pattern, what] of FORBIDDEN)
    if (pattern.test(markup)) problems.push(`${at}: has ${what}`)
  for (const [, , href] of markup.matchAll(/\s(?:xlink:)?href\s*=\s*(["'])([\s\S]*?)\1/g))
    if (!href!.startsWith('#'))
      problems.push(`${at}: links outside the drawing (${href!.slice(0, 40)})`)
  for (const [, , url] of markup.matchAll(/url\(\s*(['"]?)([^'")]*)\1\s*\)/g))
    if (!url!.startsWith('#'))
      problems.push(`${at}: url() outside the drawing (${url!.slice(0, 40)})`)
  return { problems, animated }
}

/** A WebP's size in px, or null for bytes that are not one */
export function webpSize(bytes: Uint8Array): { width: number; height: number } | null {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (bytes.length < 30 || text(0, 4) !== 'RIFF' || text(8, 12) !== 'WEBP') return null
  const chunk = text(12, 16)
  const u24 = (at: number) => bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16)
  if (chunk === 'VP8X') return { width: u24(24) + 1, height: u24(27) + 1 }
  if (chunk === 'VP8 ')
    return {
      width: (bytes[26]! | (bytes[27]! << 8)) & 0x3fff,
      height: (bytes[28]! | (bytes[29]! << 8)) & 0x3fff,
    }
  if (chunk === 'VP8L' && bytes[20] === 0x2f) {
    const bits = bytes[21]! | (bytes[22]! << 8) | (bytes[23]! << 16) | (bytes[24]! << 24)
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
  }
  return null
}

/** What is wrong with a sample's thumbnail */
export function thumbProblems(
  sample: Pick<SvgSample, 'id' | 'width' | 'height'>,
  bytes: Uint8Array,
): string[] {
  const at = `thumbs/${sample.id}.webp`
  const problems: string[] = []
  if (bytes.length > LIMITS.thumbBytes)
    problems.push(`${at}: ${bytes.length} bytes, more than ${LIMITS.thumbBytes}`)
  const size = webpSize(bytes)
  if (!size) return [...problems, `${at}: not a WebP file`]
  const long = Math.max(sample.width, sample.height)
  const want = {
    width: Math.round((LIMITS.thumbSide * sample.width) / long),
    height: Math.round((LIMITS.thumbSide * sample.height) / long),
  }
  if (Math.abs(size.width - want.width) > 1 || Math.abs(size.height - want.height) > 1)
    problems.push(`${at}: ${size.width}×${size.height} px, should be ${want.width}×${want.height}`)
  return problems
}

/**
 * What is wrong with the translations: an unknown id or tag in any language, and a missing
 * or stale name or tag outside `pending`; a complete pending language must leave the list.
 */
export function translationProblems(
  samples: readonly Pick<SvgSample, 'id' | 'name' | 'tags'>[],
  translations: Partial<Record<string, SampleTranslations>>,
  pending: readonly string[],
): string[] {
  const problems: string[] = []
  if (pending.join() !== [...new Set(pending)].sort().join())
    problems.push('pending.json: the list must be sorted, each language once')
  for (const lang of pending)
    if (!(SAMPLE_LANGS as readonly string[]).includes(lang))
      problems.push(`pending.json: ${lang} is not a translated language`)
  const ids = new Set(samples.map((sample) => sample.id))
  const tags = new Set(samples.flatMap((sample) => sample.tags))
  for (const lang of SAMPLE_LANGS) {
    const t = translations[lang] ?? { names: {}, tags: {} }
    for (const id of Object.keys(t.names ?? {}))
      if (!ids.has(id)) problems.push(`${lang}: name of ${id}, which is not a sample`)
    for (const tag of Object.keys(t.tags ?? {}))
      if (!tags.has(tag)) problems.push(`${lang}: tag "${tag}", which no sample has`)
    const left = [
      ...samples
        .filter(
          (sample) => !t.names?.[sample.id] || t.source?.[sample.id] !== sourceHash(sample.name),
        )
        .map((sample) => `name ${sample.id}: ${t.names?.[sample.id] ? 'stale' : 'missing'}`),
      ...[...tags].filter((tag) => !t.tags?.[tag]).map((tag) => `tag ${tag}: missing`),
    ]
    if (pending.includes(lang)) {
      if (!left.length && samples.length)
        problems.push(`${lang}: complete, take it off pending.json`)
      continue
    }
    for (const entry of left) problems.push(`${lang} ${entry}`)
  }
  return problems
}
