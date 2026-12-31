// SPDX-License-Identifier: Apache-2.0
/**
 * A `.gladaudio`'s `project.json` (docs/format/gladaudio.md, project.json): the strict reader,
 * which names the place of every fault, and the writer's layout (Layout), which gives the same
 * bytes for the same project and keeps an edit to a few lines. DOM-free.
 */
import { PAN_CURVE, VOLUME_CURVE, type CurvePoint } from '@gladoffice/gladformat/curve'
import { NewerFormatError } from '@gladoffice/platform/newer-format'
import { readMetadata } from '@gladoffice/gladformat/metadata'
import { cleanProjectMeta, type ProjectMeta } from './project-meta'
import {
  CLIP_FIELDS,
  CURVE_FIELDS,
  DUCKING_FIELDS,
  FADE_FIELDS,
  GLADAUDIO_MINOR,
  GLADAUDIO_SCHEMA,
  GROWING_NAME,
  LABEL_FIELDS,
  LIMITS,
  MEDIA_FILE,
  META_FIELDS,
  NEWER_MEDIA_FILE,
  OWN_TAG,
  PROJECT_FIELDS,
  SOURCE_FIELDS,
  TAG_NAME,
  TRACK_FIELDS,
} from './project-fields'
import type { CurveName, TrackCurves } from './track-curves'

export interface ProjectFade {
  length: number
  curve?: string
}
export interface ProjectDucking {
  amount: number
  attack: number
  release: number
}
export type { ProjectMeta }
export type ProjectExtensions = Record<string, unknown>

export interface ProjectSource {
  file: string
  rate: number
  channels: number
  frames: number
  name?: string
  origin?: string
  extensions?: ProjectExtensions
}
export interface ProjectClip {
  id: string
  at: number
  length: number
  src?: string
  in?: number
  volume?: number
  fadeIn?: ProjectFade
  fadeOut?: ProjectFade
  extensions?: ProjectExtensions
}
export interface ProjectTrack {
  id: string
  name: string
  volume?: number
  pan?: number
  mute?: boolean
  solo?: boolean
  ducking?: ProjectDucking
  /** minor 2 */
  curves?: TrackCurves
  colour?: string
  clips: ProjectClip[]
  extensions?: ProjectExtensions
}
export interface ProjectLabel {
  id: string
  at: number
  end?: number
  text: string
  extensions?: ProjectExtensions
}
/** `project.json` as data */
export interface ProjectJson {
  format: 'gladaudio'
  schema: number
  minor?: number
  sampleRate: number
  channels: number
  bits?: 16 | 24
  name?: string
  meta?: ProjectMeta
  /** the text tags `meta` has no field for, by name (minor 1) */
  tags?: Record<string, string>
  sources: ProjectSource[]
  tracks: ProjectTrack[]
  labels?: ProjectLabel[]
  extensions?: ProjectExtensions
}

/** A project GladOffice refuses, with the place of the fault (Validation). */
export class ProjectError extends Error {
  readonly code = 'invalid_project'
  readonly detail: string
  constructor(detail: string) {
    super(`Not a valid .gladaudio project: ${detail}`)
    this.name = 'ProjectError'
    this.detail = detail
  }
}

const fail = (detail: string): never => {
  throw new ProjectError(detail)
}

/**
 * Duplicate keys and nesting deeper than `LIMITS.depth`, which `JSON.parse` lets pass: one
 * scan of the text, strings skipped (their escapes included).
 */
function scanJson(text: string): void {
  const stack: { keys?: Set<string>; expectKey: boolean }[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      const top = stack[stack.length - 1]
      if (top?.keys && top.expectKey) {
        const key = JSON.parse(text.slice(i, j + 1)) as string
        if (top.keys.has(key)) fail(`${key}: the key is given twice`)
        top.keys.add(key)
        top.expectKey = false
      }
      i = j
    } else if (ch === '{' || ch === '[') {
      stack.push(ch === '{' ? { keys: new Set(), expectKey: true } : { expectKey: false })
      if (stack.length > LIMITS.depth) fail(`nested deeper than ${LIMITS.depth}`)
    } else if (ch === '}' || ch === ']') stack.pop()
    else if (ch === ',') {
      const top = stack[stack.length - 1]
      if (top?.keys) top.expectKey = true
    }
  }
}

/** the code points of `text` (a surrogate pair is one) */
function codePoints(text: string): number {
  let n = text.length
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = text.charCodeAt(i + 1)
      if (d >= 0xdc00 && d <= 0xdfff) {
        n--
        i++
      }
    }
  }
  return n
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** reads one strict level: its object, unknown fields refused at this minor or ignored at a newer */
class Reader {
  constructor(readonly newer: boolean) {}

  object(v: unknown, at: string, fields: readonly string[]): Obj {
    if (!isObj(v)) fail(`${at}: not an object`)
    const o = v as Obj
    for (const key of Object.keys(o))
      if (!fields.includes(key)) {
        if (!this.newer) fail(`${at ? `${at}.` : ''}${key}: unknown field`)
        delete o[key]
      }
    return o
  }

  number(o: Obj, key: string, at: string, min: number, max: number, whole = false): number {
    const v = o[key]
    if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${at}.${key}: not a number`)
    const n = v as number
    if (whole && !Number.isSafeInteger(n)) fail(`${at}.${key}: not a whole number of frames`)
    if (n < min || n > max) fail(`${at}.${key}: ${n} is outside ${min} to ${max}`)
    return n
  }

  optNumber(o: Obj, key: string, at: string, min: number, max: number, whole = false) {
    return o[key] === undefined ? undefined : this.number(o, key, at, min, max, whole)
  }

  /** a string of at most `max` characters, counted as code points like JSON Schema's maxLength */
  string(o: Obj, key: string, at: string, max: number): string {
    const v = o[key]
    if (typeof v !== 'string') fail(`${at}.${key}: not a string`)
    if (codePoints(v as string) > max) fail(`${at}.${key}: longer than ${max} characters`)
    return v as string
  }

  optString(o: Obj, key: string, at: string, max: number) {
    return o[key] === undefined ? undefined : this.string(o, key, at, max)
  }

  bool(o: Obj, key: string, at: string): boolean | undefined {
    const v = o[key]
    if (v === undefined) return undefined
    if (typeof v !== 'boolean') fail(`${at}.${key}: not true or false`)
    return v as boolean
  }

  /** a name of a growing list: kept when it is a name, else dropped as malformed */
  growing(o: Obj, key: string): string | undefined {
    const v = o[key]
    return typeof v === 'string' && GROWING_NAME.test(v) ? v : undefined
  }

  list(o: Obj, key: string, at: string, max: number, required = true): unknown[] {
    const v = o[key]
    if (v === undefined && !required) return []
    if (!Array.isArray(v)) fail(`${at ? `${at}.` : ''}${key}: not a list`)
    if ((v as unknown[]).length > max) fail(`${at ? `${at}.` : ''}${key}: more than ${max}`)
    return v as unknown[]
  }

  extensions(o: Obj, at: string): ProjectExtensions | undefined {
    const v = o.extensions
    if (v === undefined) return undefined
    if (!isObj(v)) fail(`${at ? `${at}.` : ''}extensions: not an object`)
    return v as ProjectExtensions
  }
}

const CURVE_RANGES = { volume: VOLUME_CURVE, pan: PAN_CURVE }

/** a curve's points, `[[at, value], …]` in time order (Curves) */
function readCurve(
  r: Reader,
  curves: Obj,
  name: CurveName,
  at: string,
  timeline: number,
): CurvePoint[] {
  const { min, max } = CURVE_RANGES[name]
  const points = r.list(curves, name, at, LIMITS.curvePoints).map((v, i): CurvePoint => {
    const where = `${at}.${name}[${i}]`
    if (!Array.isArray(v) || v.length !== 2) fail(`${where}: not [at, value]`)
    const point = { at: (v as unknown[])[0], value: (v as unknown[])[1] }
    return {
      at: r.number(point, 'at', where, 0, timeline, true),
      value: r.number(point, 'value', where, min, max),
    }
  })
  if (!points.length) fail(`${at}.${name}: no points`)
  points.forEach((p, i) => {
    if (i && p.at <= points[i - 1]!.at)
      fail(`${at}.${name}[${i}]: the points must be in time order`)
  })
  return points
}

const curvesJson = (curves: TrackCurves) =>
  Object.fromEntries(
    CURVE_FIELDS.flatMap((name) => {
      const points = curves[name]
      return points?.length ? [[name, points.map((p) => [p.at, p.value])]] : []
    }),
  )

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

/**
 * `meta` (The project's tags): the common metadata by the shared reader, strict at this minor
 * (a newer one's malformed values are left out), then `album` and `date`.
 */
function readMeta(r: Reader, v: unknown): ProjectMeta {
  const m = r.object(v, 'meta', META_FIELDS)
  const meta: ProjectMeta = readMetadata(m, (path) => {
    if (!r.newer) fail(`meta.${path}: not valid`)
  })
  for (const key of ['album', 'date'] as const) {
    const text = r.optString(m, key, 'meta', LIMITS.text)
    // counted in UTF-16 units, as the op and a sound file's tags count them (review r6)
    if (text && text.length > LIMITS.text)
      fail(`meta.${key}: longer than ${LIMITS.text} UTF-16 units`)
    if (text) meta[key] = text
  }
  return cleanProjectMeta(meta)
}

/** `tags` (The project's other tags): texts by name; a newer minor's malformed ones are left out */
function readTags(r: Reader, v: unknown): Record<string, string> {
  if (!isObj(v)) fail('tags: not an object')
  const entries = Object.entries(v as Obj)
  if (entries.length > LIMITS.tags) fail(`tags: more than ${LIMITS.tags}`)
  const tags = entries.filter(([name, text]) => {
    const own = OWN_TAG.test(name)
    if (!own && TAG_NAME.test(name) && typeof text === 'string' && text.length <= LIMITS.tagText)
      return true
    return r.newer
      ? false
      : fail(
          `tags.${name}: ${own ? 'said by meta, the labels or the sound' : "not a tag's name and text"}`,
        )
  })
  return Object.fromEntries(tags) as Record<string, string>
}

/** a parsed `project.json` */
interface ParsedProject {
  project: ProjectJson
  /** a newer minor: read-only (Versions and extensions) */
  newer: boolean
  /**
   * a newer minor's sources this version cannot play (a shape or an extension it does not
   * know): their clips are silent placeholders (Versions and extensions)
   */
  unplayable: string[]
}

/**
 * The parsed project: its version read first, then every field validated at this minor, or
 * with a newer minor's unknown fields, bits and source shapes tolerated.
 */
export function parseProjectJson(text: string): ParsedProject {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    fail(`project.json is not JSON (${(error as Error).message})`)
  }
  scanJson(text)
  if (!isObj(raw)) fail('project.json: not an object')
  const top = raw as Obj
  if (top.format !== 'gladaudio') fail('format: not "gladaudio"')
  if (typeof top.schema !== 'number' || !Number.isInteger(top.schema)) fail('schema: not a number')
  if ((top.schema as number) > GLADAUDIO_SCHEMA)
    throw new NewerFormatError({
      format: 'gladaudio',
      fileSchema: top.schema as number,
      appSchema: GLADAUDIO_SCHEMA,
    })
  if (top.schema !== GLADAUDIO_SCHEMA) fail(`schema: not ${GLADAUDIO_SCHEMA}`)
  if (top.minor !== undefined && (!Number.isInteger(top.minor) || (top.minor as number) < 0))
    fail('minor: not a whole number of 0 or more')
  const minor = (top.minor as number | undefined) ?? 0
  const r = new Reader(minor > GLADAUDIO_MINOR)
  // the version first: a newer minor tolerates what this version does not know
  const p = r.object(top, '', PROJECT_FIELDS)
  const sampleRate = r.number(p, 'sampleRate', 'project', LIMITS.rate[0], LIMITS.rate[1], true)
  const channels = r.number(p, 'channels', 'project', 1, LIMITS.channels, true)
  const newer = minor > GLADAUDIO_MINOR
  const bits =
    p.bits === undefined || p.bits === 16 || p.bits === 24
      ? p.bits
      : newer
        ? undefined
        : fail('bits: not 16 or 24')
  /** the timeline's end: a clip or label ends within it (Limits) */
  const timeline = LIMITS.timelineSeconds * sampleRate
  const unplayable = new Set<string>()
  const name = r.optString(p, 'name', 'project', LIMITS.text)
  const meta = p.meta === undefined ? undefined : readMeta(r, p.meta)
  const tags = p.tags === undefined ? {} : readTags(r, p.tags)

  const sources: ProjectSource[] = []
  const files = new Map<string, ProjectSource>()
  r.list(p, 'sources', '', LIMITS.sources).forEach((v, i) => {
    const at = `sources[${i}]`
    const s = r.object(v, at, SOURCE_FIELDS)
    // a newer minor's source without a file of this version's shape plays as silence
    if (newer && !(typeof s.file === 'string' && MEDIA_FILE.test(s.file))) {
      if (typeof s.file === 'string' && NEWER_MEDIA_FILE.test(s.file)) unplayable.add(s.file)
      return
    }
    const file = r.string(s, 'file', at, 64)
    if (!MEDIA_FILE.test(file)) fail(`${at}.file: not media/<16 hex digits>.<a sound extension>`)
    if (files.has(file)) fail(`${at}.file: ${file} is listed twice`)
    const source: ProjectSource = {
      file,
      rate: r.number(s, 'rate', at, LIMITS.rate[0], LIMITS.rate[1], true),
      channels: r.number(s, 'channels', at, 1, LIMITS.channels, true),
      frames: r.number(s, 'frames', at, 0, LIMITS.frames, true),
    }
    const label = r.optString(s, 'name', at, LIMITS.text)
    if (label !== undefined) source.name = label
    const origin = r.growing(s, 'origin')
    if (origin !== undefined && origin !== 'import') source.origin = origin
    const ext = r.extensions(s, at)
    if (ext) source.extensions = ext
    files.set(file, source)
    sources.push(source)
  })
  /** a source's length in the project: round(frames × sampleRate / rate) */
  const lengthOf = (s: ProjectSource) => Math.round((s.frames * sampleRate) / s.rate)

  const trackIds = new Set<string>()
  const clipIds = new Map<string, string>()
  let clipCount = 0
  const tracks: ProjectTrack[] = r.list(p, 'tracks', '', LIMITS.tracks).map((v, ti) => {
    const at = `tracks[${ti}]`
    const t = r.object(v, at, TRACK_FIELDS)
    const id = r.string(t, 'id', at, 64)
    if (!ID.test(id)) fail(`${at}.id: not an id`)
    if (trackIds.has(id)) fail(`tracks ${id}: the id is used twice`)
    trackIds.add(id)
    const track: ProjectTrack = { id, name: r.string(t, 'name', at, LIMITS.trackName), clips: [] }
    const volume = r.optNumber(t, 'volume', at, 0, LIMITS.trackVolume)
    if (volume !== undefined && volume !== 1) track.volume = volume
    const pan = r.optNumber(t, 'pan', at, -1, 1)
    if (pan) track.pan = pan
    if (r.bool(t, 'mute', at)) track.mute = true
    if (r.bool(t, 'solo', at)) track.solo = true
    if (t.ducking !== undefined) {
      const d = r.object(t.ducking, `${at}.ducking`, DUCKING_FIELDS)
      const where = `${at}.ducking`
      track.ducking = {
        amount: r.number(d, 'amount', where, 0, LIMITS.duckingDb),
        attack: r.number(d, 'attack', where, 0, LIMITS.duckingSeconds),
        release: r.number(d, 'release', where, 0, LIMITS.duckingSeconds),
      }
    }
    if (t.curves !== undefined) {
      const where = `${at}.curves`
      const c = r.object(t.curves, where, CURVE_FIELDS)
      const curves = {
        ...(c.volume === undefined ? {} : { volume: readCurve(r, c, 'volume', where, timeline) }),
        ...(c.pan === undefined ? {} : { pan: readCurve(r, c, 'pan', where, timeline) }),
      }
      if (Object.keys(curves).length) track.curves = curves
    }
    const colour = r.growing(t, 'colour')
    if (colour !== undefined) track.colour = colour
    const clips = r.list(t, 'clips', at, LIMITS.clips)
    clipCount += clips.length
    if (clipCount > LIMITS.clips) fail(`more than ${LIMITS.clips} clips`)
    track.clips = clips.map((cv, ci) => {
      const where = `${at}.clips[${ci}]`
      const c = r.object(cv, where, CLIP_FIELDS)
      const cid = r.string(c, 'id', where, 64)
      if (!ID.test(cid)) fail(`${where}.id: not an id`)
      const first = clipIds.get(cid)
      if (first) fail(`clips ${cid}: the id is used twice (${first} and ${where})`)
      clipIds.set(cid, where)
      const clip: ProjectClip = {
        id: cid,
        at: r.number(c, 'at', where, 0, timeline - 1, true),
        length: r.number(c, 'length', where, 1, timeline, true),
      }
      if (clip.at + clip.length > timeline)
        fail(`${where}: ends past ${LIMITS.timelineSeconds / 3600} hours`)
      // a newer minor's clip whose source this version cannot play: a silent placeholder
      if (newer && c.src !== undefined && !files.has(c.src as string)) {
        unplayable.add(String(c.src))
        delete c.src
        delete c.in
      }
      if (c.src !== undefined) {
        const src = r.string(c, 'src', where, 64)
        const source = files.get(src)
        if (!source) fail(`${where}.src: ${src} is not in sources`)
        const start = r.number(c, 'in', where, 0, Number.MAX_SAFE_INTEGER, true)
        const room = lengthOf(source!)
        if (start + clip.length > room)
          fail(`${where}.in: past the end of its source (${room} frames)`)
        clip.src = src
        clip.in = start
      } else if (c.in !== undefined) fail(`${where}.in: a silent clip has no in`)
      const gain = r.optNumber(c, 'volume', where, 0, LIMITS.clipVolume)
      if (gain !== undefined && gain !== 1) clip.volume = gain
      for (const key of ['fadeIn', 'fadeOut'] as const) {
        if (c[key] === undefined) continue
        const fw = `${where}.${key}`
        const f = r.object(c[key], fw, FADE_FIELDS)
        const fade: ProjectFade = { length: r.number(f, 'length', fw, 1, clip.length, true) }
        const curve = r.growing(f, 'curve')
        if (curve !== undefined && curve !== 'linear') fade.curve = curve
        clip[key] = fade
      }
      if ((clip.fadeIn?.length ?? 0) + (clip.fadeOut?.length ?? 0) > clip.length)
        fail(`${where}: its fades are longer than the clip`)
      const ext = r.extensions(c, where)
      if (ext) clip.extensions = ext
      return clip
    })
    const ext = r.extensions(t, at)
    if (ext) track.extensions = ext
    return track
  })

  const labelIds = new Set<string>()
  const labels: ProjectLabel[] = r.list(p, 'labels', '', LIMITS.labels, false).map((v, i) => {
    const at = `labels[${i}]`
    const l = r.object(v, at, LABEL_FIELDS)
    const id = r.string(l, 'id', at, 64)
    if (!ID.test(id)) fail(`${at}.id: not an id`)
    if (labelIds.has(id)) fail(`labels ${id}: the id is used twice`)
    labelIds.add(id)
    const label: ProjectLabel = {
      id,
      at: r.number(l, 'at', at, 0, timeline, true),
      text: r.string(l, 'text', at, LIMITS.text),
    }
    const end = r.optNumber(l, 'end', at, label.at, timeline, true)
    if (end !== undefined && end !== label.at) label.end = end
    const ext = r.extensions(l, at)
    if (ext) label.extensions = ext
    return label
  })

  const project: ProjectJson = {
    format: 'gladaudio',
    schema: GLADAUDIO_SCHEMA,
    sampleRate,
    channels,
    sources,
    tracks,
  }
  if (bits === 24) project.bits = 24
  if (name !== undefined) project.name = name
  if (meta && Object.keys(meta).length) project.meta = meta
  if (Object.keys(tags).length) project.tags = tags
  if (labels.length) project.labels = labels
  const ext = r.extensions(p, '')
  if (ext) project.extensions = ext
  if (newer) project.minor = minor
  return { project, newer, unplayable: [...unplayable] }
}

/** the widest line an object stays on (Layout) */
const WIDTH = 160

/** `v` on one line, JSON's own spacing after `:` and `,` */
function inline(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(inline).join(', ')}]`
  if (isObj(v))
    return `{${Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`)
      .join(', ')}}`
  return JSON.stringify(v)
}

/**
 * Layout's rules: the project and each track one field a line; `sources`, `tracks`, `clips`
 * and `labels` one item a line; any other object on one line when it fits in 160 columns,
 * else one field a line; `extensions` keeps its own key order.
 */
function pretty(v: unknown, indent: string, spread: boolean): string {
  const next = `${indent}  `
  if (Array.isArray(v)) {
    if (!v.length) return '[]'
    return `[\n${v.map((x) => next + pretty(x, next, false)).join(',\n')}\n${indent}]`
  }
  if (!isObj(v)) return JSON.stringify(v)
  const entries = Object.entries(v).filter(([, x]) => x !== undefined)
  if (!entries.length) return '{}'
  const one = inline(v)
  if (!spread && indent.length + one.length <= WIDTH) return one
  const isTrack = 'clips' in v
  return `{\n${entries
    .map(([k, x]) => `${next}${JSON.stringify(k)}: ${pretty(x, next, isTrack && k === 'clips')}`)
    .join(',\n')}\n${indent}}`
}

/** `project.json`'s text: keys in the tables' order, defaults left out, a final newline */
export function projectJsonText(project: ProjectJson): string {
  const order = <T extends object>(o: T, fields: readonly string[]): T =>
    Object.fromEntries(
      fields.filter((k) => (o as Obj)[k] !== undefined).map((k) => [k, (o as Obj)[k]]),
    ) as T
  const fade = (f?: ProjectFade) => f && order(f, FADE_FIELDS)
  const meta = project.meta && cleanProjectMeta(project.meta)
  const body = {
    ...order(project, PROJECT_FIELDS),
    meta: meta && Object.keys(meta).length ? meta : undefined,
    sources: project.sources.map((s) => order(s, SOURCE_FIELDS)),
    tracks: project.tracks.map((t) =>
      order(
        {
          ...t,
          ...(t.ducking ? { ducking: order(t.ducking, DUCKING_FIELDS) } : {}),
          ...(t.curves ? { curves: curvesJson(t.curves) } : {}),
          clips: t.clips.map((c) =>
            order({ ...c, fadeIn: fade(c.fadeIn), fadeOut: fade(c.fadeOut) }, CLIP_FIELDS),
          ),
        },
        TRACK_FIELDS,
      ),
    ),
    ...(project.labels ? { labels: project.labels.map((l) => order(l, LABEL_FIELDS)) } : {}),
  }
  const ordered = order(body, PROJECT_FIELDS)
  const lines = `{\n${Object.entries(ordered)
    .map(([k, x]) => {
      const spread = k === 'tracks'
      const text = Array.isArray(x)
        ? x.length
          ? `[\n${x.map((item) => `    ${pretty(item, '    ', spread)}`).join(',\n')}\n  ]`
          : '[]'
        : pretty(x, '  ', false)
      return `  ${JSON.stringify(k)}: ${text}`
    })
    .join(',\n')}\n}\n`
  return lines
}
