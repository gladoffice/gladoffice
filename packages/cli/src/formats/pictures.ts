// SPDX-License-Identifier: Apache-2.0
// The GladOffice image library for outside agents (docs/spec/ai.md, Outside agents, Library
// pictures): the in-app agent's search (packages/templates/src/picture-search.ts) over the
// checkout's index and pictures, and the `src` fields of design ops that name a picture file.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'
import { lexiconExpander, type Lexicon, type Slot } from '@gladoffice/artboard/search/expand'
import type {
  IndexHead,
  IndexNames,
  IndexRow,
  KeywordShard,
} from '@gladoffice/templates/picture-records'
import {
  decode,
  keywordTokens,
  pictureTerms,
  searchPictures,
  type DescribedEntry,
  type PictureKind,
  type PictureTerms,
} from '@gladoffice/templates/picture-search'
import { ofPictureType } from '@gladoffice/platform/picture-mediums.mjs'
import { PICTURE_KINDS } from '@gladoffice/templates/picture-records'
import { subjectOf, subjectsNamed, type SubjectData } from '@gladoffice/stylepick/picker/subjects'
import { assertAllowed, type PathContext } from '../fs'
import { modelLibraryDir, type PictureLibraryFiles } from '../resources'
import { MODEL_REF, modelRefId } from '@gladoffice/artboard/template-rules/model-sources'
import { imageSize } from './image-size'

export const ORIENTATIONS = ['landscape', 'portrait', 'square'] as const
type Orientation = (typeof ORIENTATIONS)[number]

/**
 * What `--kind` takes (docs/spec/agent-editors.md, Library pictures): a kind of the library
 * (IMAGES.md §12) or `any`; without it, the suggested pictures of a subject, as before.
 */
export const PICTURE_SEARCH_KINDS = [...PICTURE_KINDS, 'any'] as const
type SearchKind = PictureKind | 'any'

/** A search hit as the CLI and MCP give it. */
interface PictureResult {
  id: string
  description?: string
  subject?: string
  /** a picture of a subject: photo, illustration or cut-out; another kind (`--kind`): that kind */
  kind: 'photo' | 'illustration' | 'cut-out' | Exclude<PictureKind, 'picture'>
  width?: number
  height?: number
  aspect: number
  textSide: string
  styles: string[]
  path: string
}

interface Library {
  entries: DescribedEntry[]
  photoStyles: Set<string>
  subjects: SubjectData
  /** the words of the subject ids (`business`, `desk`, `office`, …) */
  subjectWords: Set<string>
  /** what each picture is searched by: its ids and their English names */
  terms: (entry: DescribedEntry) => PictureTerms
  /** a query's positions over the lexicon shards it needs */
  expand: (query: string, lang: string) => Promise<Slot[]>
}

let cached: { img: string; library: Library } | undefined

/** The index's pictures whose file is on disk, each once, with their subject sentences. */
function load(files: PictureLibraryFiles): Library {
  if (cached?.img === files.img) return cached.library
  const read = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T
  const head = read<IndexHead>(join(files.index, 'index.json'))
  const records = read<{ pictures: Record<string, { subjectSentence?: string }> }>(
    files.records,
  ).pictures
  const seen = new Map<string, DescribedEntry>()
  // every file of the index: the shards' parts and the extra shards (IMAGES.md §12)
  const shardFiles = [
    ...(head.parts ?? head.shards.map((shard) => [shard])).flat(),
    ...(head.extra ?? []),
  ]
  for (const shard of shardFiles) {
    const path = join(files.index, `${shard}.json`)
    if (!existsSync(path)) continue
    for (const row of read<IndexRow[]>(path)) {
      if (seen.has(row[0])) continue
      const entry: DescribedEntry = decode(row, head)
      const sentence = records[entry.name]?.subjectSentence
      if (sentence) entry.sentence = sentence
      seen.set(entry.name, entry)
    }
  }
  const subjects = read<SubjectData>(files.subjects)
  const library: Library = {
    entries: [...seen.values()].filter((e) => existsSync(join(files.img, e.name))),
    // the styles of the catalogue's photo family
    photoStyles: new Set(head.styles.filter((_, i) => head.shards[head.shard[i]!] === 'photo')),
    subjects,
    subjectWords: new Set(
      subjects.groups.flatMap((g) => g.subjects.flatMap((s) => s.id.split(/[/-]/))),
    ),
    terms: pictureTerms(
      head,
      [read<IndexNames>(join(files.index, 'names.en.json'))],
      // every keyword shard: a process reads them once
      keywordTokens(
        Array.from({ length: head.keywordShards }, (_, n) =>
          read<KeywordShard>(join(files.index, `keywords-${n}.json`)),
        ),
      ),
    ),
    expand: lexiconExpander(read<Record<string, number>>(files.lexiconShards), (lang, n) =>
      read<Lexicon>(join(files.lexicon, `lexicon.${lang}.${n}.json`)),
    ),
  }
  cached = { img: files.img, library }
  return library
}

function orientationOf(aspect: number): Orientation {
  return aspect > 1.1 ? 'landscape' : aspect < 0.9 ? 'portrait' : 'square'
}

/** Pixel size of a WebP (VP8, VP8L or VP8X), PNG, JPEG or GIF file; undefined otherwise. */
function pixelSize(bytes: Buffer): { width: number; height: number } | undefined {
  if (
    bytes.length >= 30 &&
    bytes.toString('latin1', 0, 4) === 'RIFF' &&
    bytes.toString('latin1', 8, 12) === 'WEBP'
  ) {
    const chunk = bytes.toString('latin1', 12, 16)
    if (chunk === 'VP8X')
      return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) }
    if (chunk === 'VP8L') {
      const bits = bytes.readUInt32LE(21)
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) }
    }
    if (chunk === 'VP8 ')
      return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff }
    return undefined
  }
  const size = imageSize(bytes)
  return size ? { width: size.width, height: size.height } : undefined
}

/**
 * Library pictures for a topic in any language, best first: the in-app search, with the
 * subjects the query names (by English keywords or by a name in any UI language) added.
 */
export async function searchLibrary(
  files: PictureLibraryFiles,
  query: string,
  options: {
    limit: number
    orientation?: Orientation
    aspect?: number
    kind?: SearchKind
    /** only pictures of this type (IMAGES.md §12, Type filter) */
    type?: string
  },
): Promise<{ pictures: PictureResult[]; previews: { id: string; path: string }[] }> {
  const library = load(files)
  // a query without a word of a subject id ("coffee cup", a topic in another language) gets
  // the subjects it names; one that has such words is ranked as the in-app search ranks it
  const words = (text: string) =>
    text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
  const named = library.subjectWords
  const subjects = words(query).some((w) => named.has(w))
    ? []
    : [subjectOf(query, library.subjects), ...subjectsNamed(query, library.subjects)]
  const extra = new Set(subjects.flatMap((s) => (s ? words(s) : [])))
  // the query's words through the lexicon (IMAGES.md §12, Searching), then the named subjects'
  const positions = [
    ...(await library.expand(query, 'en')),
    ...[...extra].map((word) => ({ concepts: [word] })),
  ]
  const pool = options.orientation
    ? library.entries.filter((e) => orientationOf(e.aspect) === options.orientation)
    : library.entries
  const byName = new Map(pool.map((e) => [e.name, e]))
  const kinds = options.kind
    ? options.kind === 'any'
      ? [...PICTURE_KINDS]
      : [options.kind]
    : undefined
  const hits = searchPictures(pool, query, {
    n: options.limit,
    positions,
    terms: library.terms,
    ...(options.aspect ? { slot: { width: options.aspect * 1000, height: 1000 } } : {}),
    ...(kinds ? { kinds } : {}),
    ...(options.type ? { type: options.type } : {}),
  })
  const pictures = hits.map((hit): PictureResult => {
    const entry = byName.get(hit.name)!
    const path = join(files.img, hit.name)
    const size = hit.name.endsWith('.svg') ? undefined : pixelSize(readFileSync(path))
    // the Type filter's own rule (`--type photo` keeps what it calls a photo); the styles only
    // for an entry without a form or medium
    const photos =
      entry.form || entry.medium
        ? Number(ofPictureType('photo', entry.form, entry.medium))
        : entry.styles.filter((s) => library.photoStyles.has(s)).length / entry.styles.length
    return {
      id: hit.name,
      ...(entry.sentence ? { description: entry.sentence } : {}),
      ...(hit.subject ? { subject: hit.subject } : {}),
      kind:
        entry.kind && entry.kind !== 'picture'
          ? entry.kind
          : entry.cutout
            ? 'cut-out'
            : photos >= 0.5
              ? 'photo'
              : 'illustration',
      ...(size ?? {}),
      aspect: hit.aspect,
      textSide: hit.textSide,
      styles: hit.styles,
      path,
    }
  })
  // a model looks at the thumbnail where there is one; an SVG is not sent as an image
  const previews = pictures.flatMap((p) => {
    const thumb = join(files.img, 'thumb', p.id)
    if (byName.get(p.id)!.thumb && existsSync(thumb)) return [{ id: p.id, path: thumb }]
    return p.id.endsWith('.svg') ? [] : [{ id: p.id, path: p.path }]
  })
  return { pictures, previews }
}

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  // a video fills a slot (docs/spec/video.md, 11, Slots)
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  // a 3D model's GLB (docs/spec/video.md, 12, Outside agents)
  glb: 'model/gltf-binary',
}

/** `model:<id>` of the fetched model library as its GLB file, or nothing (the op refuses it) */
function libraryModelFile(src: string): string | undefined {
  const id = modelRefId(src)
  const dir = modelLibraryDir()
  if (!dir || !id || !/^[a-z0-9][a-z0-9-]*$/.test(id)) return undefined
  const path = join(dir, 'models', `${id}.glb`)
  return existsSync(path) ? path : undefined
}

/** An op whose `src` names no image file and no library picture. */
export class PictureSourceError extends Error {
  constructor(
    readonly index: number,
    readonly op: string,
    readonly src: string,
    key = 'src',
    why?: string,
  ) {
    super(
      why ??
        `${key} "${src}" is not a data URL, an image file (png, jpg, gif, webp, svg), a video file (mp4, m4v, webm, mov), a 3D model (a .glb file or model:<id>) or a library picture id`,
    )
  }
}

/** the largest 3D model a `.glb` path may bring into a design (docs/spec/video.md, 12) */
const GLB_MAX_BYTES = 50 * 1024 * 1024

/**
 * The design ops with every `src` that names a local image file (absolute, or relative to
 * the working directory) or a library picture id replaced by the file as a data URL, as
 * `design create` inlines template pictures. Data URLs, "" and web addresses stay as they are.
 * `key` is the field read (the SVG editor's addImage names it `href`).
 */
export function inlinePictureSources(
  ops: unknown[],
  ctx: PathContext,
  files: PictureLibraryFiles | null,
  key = 'src',
): unknown[] {
  const fileOf = (src: string): string | undefined => {
    const ext = /\.([a-z0-9]+)$/i.exec(src)?.[1]?.toLowerCase()
    if (!ext || !MIME[ext]) return undefined
    const local = isAbsolute(src) ? src : resolve(ctx.cwd, src)
    // checked before it is probed, so a file outside the roots and a missing one answer alike
    if (existsSync(assertAllowed(local, ctx.env, 'read'))) return local
    // a library picture id is a file name of the library
    const named = files && basename(src) === src ? join(files.img, src) : undefined
    return named && existsSync(named) ? named : undefined
  }
  const visit = (value: unknown, index: number, op: string): unknown => {
    if (Array.isArray(value)) return value.map((v) => visit(v, index, op))
    if (!value || typeof value !== 'object') return value
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      if (k === key && typeof v === 'string' && v.startsWith(MODEL_REF)) {
        const path = libraryModelFile(v)
        out[k] = path ? `data:${MIME.glb};base64,${readFileSync(path).toString('base64')}` : v
      } else if (
        k === key &&
        typeof v === 'string' &&
        v &&
        !/^(data:|https?:|attachment:)/i.test(v)
      ) {
        const path = fileOf(v)
        if (!path) throw new PictureSourceError(index, op, v, key)
        assertAllowed(path, ctx.env, 'read')
        const ext = path.split('.').pop()!.toLowerCase()
        if (ext === 'glb' && statSync(path).size > GLB_MAX_BYTES)
          throw new PictureSourceError(
            index,
            op,
            v,
            key,
            `${key} "${v}" is a 3D model over 50 MB; simplify or compress it (fewer triangles, smaller textures) first`,
          )
        out[k] = `data:${MIME[ext]};base64,${readFileSync(path).toString('base64')}`
      } else out[k] = visit(v, index, op)
    }
    return out
  }
  return ops.map((op, i) => {
    const name = String((op as { op?: unknown } | null)?.op ?? '')
    // A bulk-create row's src column is literal text.
    return name === 'bulkCreate' ? op : visit(op, i, name)
  })
}
