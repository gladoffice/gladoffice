// SPDX-License-Identifier: Apache-2.0
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { ArtboardDocument, DocKind, Template } from '@gladoffice/artboard/types'
import {
  gladEntries,
  gladFolderFormat,
  readGlad,
  readGladEntries,
  writeGlad,
} from '@gladoffice/artboard/export/glad-package'
import { newNotes, pageNames, type GladReadNotes } from '@gladoffice/artboard/export/glad-files'
import { GLAD_MINOR, GLAD_SCHEMA_VERSION } from '@gladoffice/artboard/export/glad-schema'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import type { PackageFiles } from '@gladoffice/platform/package-folder'
import { GLAD_MIMETYPE } from '@gladoffice/platform/zip-head'
import { createDocument, docFromTemplate } from '@gladoffice/artboard/utils/factory'
import { forEachElement } from '@gladoffice/artboard/utils/pages'
import {
  applyDesignOps,
  DESIGN_ELEMENT_FIELDS,
  DESIGN_GUIDE_INTRO,
  describeDesign,
  designOpCatalogBody,
  newErrors,
  touchedIds,
  type ElementSummary,
  type PageSummary,
} from '@gladoffice/artboard/agent/design-ops'
import { registerVideoOps } from '@gladoffice/artboard/agent/video-ops'
import { registerFlyThroughOps } from '@gladoffice/artboard/agent/fly-through-ops'
import templateSchema from '@gladoffice/templates/schema/template.json'
import { warnUnknownFields } from '../ops-input'
import { loadCatalog, validateDocument } from '@gladoffice/templates/validate-core'
import { SCRIPTS } from '@gladoffice/fonts/scripts'
import { SHAPES } from '@gladoffice/artboard/data/shapes'
import type { IssueDraft } from '../check'
import {
  groupExamples,
  renderGroups,
  signatureFromSchema,
  withFingerprint,
  type OpCatalog,
} from '../op-catalog'
import { altReader, describeTemplate } from '@gladoffice/templates/picture-alts'
import { templateShardFile } from '@gladoffice/templates/shards'
import { siteFile, sitePictures, templatesAvailable } from '../library-site'
import { modelLibraryDir, pictureLibrary, templatesDir } from '../resources'
import { forEachModelSource, modelRefId } from '@gladoffice/artboard/template-rules/model-sources'
import { CliError, EXIT, newerFormatError, unavailable, type Warning } from '../result'
import { didYouMean } from '../suggest'
import { isEmptyFolder, isGladFolder, readInput, realizedPath, writeChecked } from '../fs'
import { warnRunning } from '../open-files'
import {
  GLAD_LIMITS,
  readFolderInput,
  withUnreadNames,
  writePackageFolder,
} from '../package-folder'

/**
 * GladOffice designs (`.glad`, the ZIP package the Design, Slides, Website & App and
 * Video editors save: docs/spec/editors/design.md, The .glad file): read, edit with a small op set, validate with
 * the template validator CI runs (packages/templates/scripts/validate-core.mjs)
 * and create from a template or a blank size. The document model, factory, parser
 * and the op catalog are the editor's own (packages/artboard/src, DOM-free modules;
 * the ops in agent/design-ops.ts are shared with the in-app agent).
 */

// the video ops (docs/spec/video.md, 6): the CLI takes every kind, so they are always in its catalog
registerVideoOps()
// the fly-through's ops (docs/spec/fly-through.md, 6), for decks, videos and websites
registerFlyThroughOps()

export type { ArtboardDocument }
export { applyDesignOps, describeDesign, newErrors, touchedIds }
export type { ElementSummary, PageSummary }

// ── files ──────────────────────────────────────────────────────────────

/**
 * a `.glad` file's bytes, or a `.glad` folder's entries, as the document; one that is not a
 * design is a CliError, and one made by a newer GladOffice keeps the reader's own sentence
 * (design.md, Forward safety)
 */
export async function parseDesign(
  source: Uint8Array | PackageFiles,
  file: string,
  notes?: GladReadNotes,
): Promise<ArtboardDocument> {
  try {
    if (source instanceof Uint8Array) return await readGlad(source, notes, embedAssetPictures)
    const entries = new Map(source)
    embedAssetPictures(entries)
    return await readGladEntries(entries, notes)
  } catch (err) {
    const newer = newerFormatError(err)
    if (newer) throw newer
    const message = err instanceof Error ? err.message : String(err)
    const invalid = /^Not a valid \.glad design file: /
    throw new CliError(
      EXIT.file,
      invalid.test(message)
        ? `${file} is not a valid .glad design: ${message.replace(invalid, '')}`
        : message,
      undefined,
      {
        reason: 'invalid_file',
        suggestion: 'run `gladoffice design check <file>` for the details',
      },
    )
  }
}

/** what a `.glad` folder save asks its format: the artboard's, which the app's folder save
 * asks too (docs/spec/gladdoc.md, Ownership) */
export { gladFolderFormat }

/** a `.glad` folder's package entries; a folder that is not one is `invalid_file` */
export async function readFolderEntries(path: string, file = path): Promise<PackageFiles> {
  if (!isGladFolder(path))
    throw new CliError(
      EXIT.file,
      `${file} is not a valid .glad design: not a GladOffice package folder`,
      undefined,
      {
        reason: 'invalid_file',
        suggestion: 'a .glad folder holds a mimetype file naming the package',
      },
    )
  // as far as the design owns them: a note beside it, readable or not, is never read
  const entries = await readFolderInput(path, gladFolderFormat, GLAD_LIMITS)
  // the entry without the final newline a checkout may have added (isGladFolder allows it)
  entries.set('mimetype', new TextEncoder().encode(GLAD_MIMETYPE))
  return entries
}

/**
 * The design at a checked input path: a `.glad` file or a `.glad` folder (ai.md, The folder
 * form). `notes` (`newNotes()`) learns the values the reader reset and a newer minor.
 */
export async function readDesignFile(
  path: string,
  file = path,
  notes?: GladReadNotes,
): Promise<ArtboardDocument> {
  // a file beside the package is warned about by its name (`notes`), never read
  if (isGladFolder(path))
    return parseDesign(withUnreadNames(path, await readFolderEntries(path, file)), file, notes)
  if (/\.html?$/i.test(path)) {
    throw new CliError(EXIT.file, `${file} is not a valid .glad design.`, undefined, {
      reason: 'invalid_file',
      suggestion:
        'For an exact edit to a plain HTML file, use `text_read` and `text_apply`. Design tools open `.glad` projects.',
    })
  }
  return parseDesign(readInput(path), file, notes)
}

export { newNotes, type GladReadNotes }

/** at most this many of a newer minor's dropped fields are named in a message */
const IGNORED_LISTED = 10

/** A newer minor's version and the fields this version dropped, as a sentence. */
function newerMessage(file: string, notes: GladReadNotes): string | undefined {
  if (!notes.newer) return undefined
  const { schema, minor } = notes.newer
  const ignored = notes.ignored ?? []
  const listed = ignored.slice(0, IGNORED_LISTED).join(', ')
  const more = ignored.length > IGNORED_LISTED ? ` and ${ignored.length - IGNORED_LISTED} more` : ''
  return `${basename(file)} was made by a newer GladOffice (schema ${schema}.${minor}; this version reads ${GLAD_SCHEMA_VERSION}.${GLAD_MINOR}): it is read-only here${ignored.length ? `, and the fields this version does not know were left out: ${listed}${more}` : ''}`
}

const NEWER_FIX = 'write changes to another path (--out); the file itself stays as it is'

/**
 * The design check's findings from reading the file (design.md, Forward safety and Resets
 * are named): a newer minor, and each value the reader reset or dropped, as warnings. A
 * reset in a page file is that page's finding.
 */
export function readNoteIssues(
  file: string,
  doc: ArtboardDocument,
  notes: GladReadNotes,
): IssueDraft[] {
  const names = pageNames(doc.pages.map((page) => page.id))
  const newer = newerMessage(file, notes)
  return [
    ...(newer
      ? [
          {
            code: 'newer_minor',
            level: 'warning' as const,
            path: 'document',
            message: newer,
            fix: NEWER_FIX,
          },
        ]
      : []),
    ...(notes.resets ?? []).map((message) => {
      const page = names.indexOf(/^pages\/(.+)\.json: /.exec(message)?.[1] ?? '')
      return {
        code: 'value_reset',
        level: 'warning' as const,
        path: page < 0 ? 'document' : `page ${page}`,
        message,
        fix: 'set a valid value with design apply (guide design lists each field)',
      }
    }),
    // a key inside a field that the format does not define: kept, but no version reads it
    // (docs/format/glad.md, Unknown keys inside a field)
    ...(notes.unknown ?? []).map((place) => {
      const page = names.indexOf(/^pages\/(.+)\.json: /.exec(place)?.[1] ?? '')
      return {
        code: 'unknown_field',
        level: 'warning' as const,
        path: page < 0 ? 'document' : `page ${page}`,
        message: `${place}: a key the .glad format does not define; GladOffice keeps it but nothing reads it`,
        fix: 'remove it, or move another tool\'s data into "extensions"',
      }
    }),
    // a file in the package that is not part of it: a .glad file's next save leaves it out, a
    // folder save keeps a file the package does not own where it is
    ...(notes.extra ?? []).map((entry) => ({
      code: 'unknown_entry',
      level: 'warning' as const,
      path: 'document',
      message: `${entry}: not part of the .glad package (a media file nothing uses, or another file); a .glad file save leaves it out, a folder save keeps a file the package does not own in place`,
      fix: 'keep other files outside the package, or refer to the media file from the design',
    })),
  ]
}

/** The same as a command's warnings: a newer minor, and how many values were reset. */
export function readNoteWarnings(file: string, notes: GladReadNotes): Warning[] {
  const newer = newerMessage(file, notes)
  const resets = notes.resets ?? []
  return [
    ...(newer ? [{ code: 'newer_minor', message: newer, suggestion: NEWER_FIX }] : []),
    ...(resets.length
      ? [
          {
            code: 'value_reset',
            message: `${resets.length} malformed value(s) were reset or dropped while reading ${basename(file)}, first: ${resets[0]}`,
            suggestion: 'run `gladoffice design check` for each one',
          },
        ]
      : []),
  ]
}

/**
 * A design read from a newer minor is never written back where it was read (design.md,
 * Forward safety): the fields this version dropped would be lost. Another path is fine.
 */
export function assertNotOverNewer(notes: GladReadNotes, input: string, output: string): void {
  if (!notes.newer || realizedPath(output) !== realizedPath(input)) return
  throw new CliError(
    EXIT.usage,
    `${newerMessage(input, notes)}; this version does not write over it`,
    undefined,
    {
      reason: 'unsupported',
      suggestion: `${NEWER_FIX}, which becomes a schema ${GLAD_SCHEMA_VERSION}.${GLAD_MINOR} file`,
    },
  )
}

/** the design as a `.glad` file (the file carries no save time: design.md, Git-friendly) */
export async function serializeDesign(doc: ArtboardDocument): Promise<Uint8Array> {
  const notes = newNotes()
  const bytes = await writeGlad(doc, undefined, notes)
  warnLeftOut(notes)
  return bytes
}

/** What the file cannot hold is said, never left out silently (design.md, Resets are named). */
function warnLeftOut({ resets = [] }: GladReadNotes): void {
  if (resets.length)
    warnRunning({
      code: 'value_reset',
      message: `${resets.length} value(s) the .glad format cannot hold were reset or left out of the file, first: ${resets[0]}`,
      suggestion: 'set a value inside its limits (guide design lists each field)',
    })
}

/**
 * Whether a design written to `output` is a folder: an existing `.glad` folder or empty folder
 * is, an existing file is not, and a new path takes the form of the input (`fromFolder`).
 * A folder that holds other things is refused (docs/spec/ai.md, The folder form).
 */
export function writesFolder(output: string, fromFolder: boolean): boolean {
  if (isGladFolder(output) || isEmptyFolder(output)) return true
  if (existsSync(output) && statSync(output).isDirectory())
    throw new CliError(EXIT.file, `${output} is a folder that is not a .glad folder`, undefined, {
      reason: 'output_exists',
      suggestion: 'write to a new path, an empty folder or a .glad folder',
    })
  return existsSync(output) ? false : fromFolder
}

/** Write the design at `output` as a `.glad` file or, with `folder`, as a `.glad` folder
 * (only its changed files are written). */
export async function saveDesign(
  output: string,
  doc: ArtboardDocument,
  folder: boolean,
): Promise<void> {
  if (!folder) return writeChecked(output, await serializeDesign(doc))
  const notes = newNotes()
  const entries = await gladEntries(doc, undefined, notes)
  warnLeftOut(notes)
  await writePackageFolder(output, entries, GLAD_LIMITS, gladFolderFormat)
}

// ── validation ─────────────────────────────────────────────────────────

interface Catalog {
  FONTS: Set<string>
  FONT_SCRIPTS: Map<string, Set<string>>
  FONT_AXES?: Map<string, Record<string, [number, number]>>
  SHAPE_IDS: Set<string>
  CATEGORIES: Set<string>
  ASSETS: { root: string; manifest: Record<string, unknown>; files: Map<string, unknown> }
}

let catalog: Catalog | undefined

/**
 * The validator's catalog: the snapshot build.mjs writes beside the bundle, or
 * in a checkout the editor and template sources validate-core reads itself.
 */
function designCatalog(): Catalog {
  if (catalog) return catalog
  const here = typeof __dirname === 'string' ? __dirname : null
  const snapshot = here ? join(here, 'design-catalog.json') : null
  if (snapshot && existsSync(snapshot)) {
    const c = JSON.parse(readFileSync(snapshot, 'utf8')) as {
      fonts: string[]
      fontScripts: Record<string, string[]>
      fontAxes?: Record<string, Record<string, [number, number]>>
      shapes: string[]
      categories: string[]
    }
    catalog = {
      FONTS: new Set(c.fonts),
      FONT_SCRIPTS: new Map(Object.entries(c.fontScripts).map(([f, s]) => [f, new Set(s)])),
      FONT_AXES: new Map(Object.entries(c.fontAxes ?? {})),
      SHAPE_IDS: new Set(c.shapes),
      CATEGORIES: new Set(c.categories),
      ASSETS: { root: '', manifest: {}, files: new Map() },
    }
  } else {
    catalog = loadCatalog() as Catalog
  }
  // the PowerPoint presets (prst:arc …) the editor draws, which the sources' scan misses
  for (const shape of SHAPES) catalog.SHAPE_IDS.add(shape.id)
  return catalog
}

/** At most this many families are named for a script. */
const SCRIPT_FONTS_LISTED = 10

/**
 * For "font X cannot render Han text" findings: the GladOffice families that draw each
 * script named, its fallback first (docs/spec/ai.md, Outside agents), or undefined.
 */
export function scriptFontHint(messages: readonly string[]): string | undefined {
  const named = new Set(
    messages.flatMap((m) => [...m.matchAll(/cannot render (\S+) text/g)].map((x) => x[1]!)),
  )
  if (!named.size) return undefined
  const { FONT_SCRIPTS } = designCatalog()
  const parts = SCRIPTS.filter((c) => named.has(c.name)).map((c) => {
    // the fallback, then by the script's first tag a family has (Han: simplified Chinese first)
    const rank = (family: string, tags: Set<string>) =>
      family === c.fallback ? -1 : c.tags.findIndex((t) => tags.has(t))
    const families = [...FONT_SCRIPTS]
      .filter(([, tags]) => c.tags.some((t) => tags.has(t)))
      .sort(([a, at], [b, bt]) => rank(a, at) - rank(b, bt) || a.localeCompare(b, 'en'))
      .map(([family]) => family)
    const listed = families.slice(0, SCRIPT_FONTS_LISTED).join(', ')
    const more = families.length > SCRIPT_FONTS_LISTED ? ` (${families.length} in all)` : ''
    return `${c.name}: ${listed}${more}`
  })
  return parts.length ? `fonts that draw it — ${parts.join('; ')}` : undefined
}

/** The template validator's verdict; layout estimates and fonts that are not GladOffice fonts warn. */
export function checkDesign(doc: ArtboardDocument): IssueDraft[] {
  const { errors, warnings } = validateDocument(doc, designCatalog())
  return [
    ...errors.map((message: string) => ({ message, code: 'schema', level: 'error' as const })),
    ...warnings.map(({ message, code }: { message: string; code: string }) => ({
      message,
      code,
      level: 'warning' as const,
    })),
  ].map(({ message, code, level }) => {
    const page = /^page(\d+)#/.exec(message)?.[1] ?? /^page (\d+)/.exec(message)?.[1]
    return {
      code,
      level,
      path: page !== undefined ? `page ${page}` : 'document',
      message,
    }
  })
}

export const DESIGN_CHECKS = [
  'document schema (fields, types, colors, fills)',
  'fonts are GladOffice fonts (in a saved design, another family is a warning) and cover the text scripts',
  'shape ids, line caps, image sources, links and animations',
  'text overflow and off-page elements (estimates)',
  'layout critic: overflow, letter spacing, off-page, overlap, text on pictures, contrast, small text, orphans, kinsoku, alignment, gaps, empty areas, fonts, colours, stretched and upscaled pictures, site pages no link reaches (guide design check)',
  'accessibility of a presentation: slide titles, alt text, table headers, reading order (accessibility: true)',
  'video motion: still stretches, end hold, crossfades and uniform slow pushes (motion fail), pacing, camera, type, photos and the beat (detail.motion)',
  "video and audio clips: each one's length, size, sound and bytes (the frames and sound inside a clip are not checked)",
]

// ── creating ───────────────────────────────────────────────────────────

const TEMPLATE_ID = /^[a-z0-9][a-z0-9-]*$/

interface AssetDir {
  dir: string
  /** Checks a template file's own picture against the allowed roots. */
  check?: (path: string) => void
}

export type LoadedTemplate = Template & { assetDirs: AssetDir[] }

const noTemplate = (id: string, suggestion: string) =>
  new CliError(EXIT.file, `no template "${id}"`, undefined, {
    reason: 'file_not_found',
    suggestion,
  })

/** a library template of an installation without the library, from our site; its pictures come with `withPictures` */
async function siteTemplate(id: string, env: NodeJS.ProcessEnv): Promise<LoadedTemplate> {
  const bytes = await siteFile(env, 'templates', templateShardFile(id))
  const shard = JSON.parse(bytes?.toString('utf8') ?? '{}') as Record<string, Template>
  if (!Object.hasOwn(shard, id))
    throw noTemplate(id, 'check the id with `gladoffice design search`')
  return { ...shard[id]!, assetDirs: [] }
}

/** the template with its pictures at hand: a template from our site names them only */
export async function withPictures(
  t: LoadedTemplate,
  env: NodeJS.ProcessEnv,
): Promise<LoadedTemplate> {
  if (t.assetDirs.length) return t
  const names = JSON.stringify(t.pages).matchAll(/"asset:([a-z0-9][a-z0-9-]*\.[a-z]+)"/g)
  return {
    ...t,
    assetDirs: [
      {
        dir: await sitePictures(
          env,
          [...names].map((m) => m[1]!),
        ),
      },
    ],
  }
}

/** `--template <id|file.json>`: a library id or a template JSON file. */
export async function loadTemplate(
  spec: string,
  env: NodeJS.ProcessEnv,
  resolvePath: (p: string) => string,
  checkRead: (p: string) => void,
  warn: (warning: Warning) => void,
): Promise<LoadedTemplate> {
  let file: string
  let assetDirs: AssetDir[]
  const libraryId = TEMPLATE_ID.test(spec) && !spec.endsWith('.json')
  if (libraryId) {
    const dir = templatesDir()
    if (!dir) {
      if (templatesAvailable(env)) return siteTemplate(spec, env)
      throw unavailable(
        `template "${spec}": this installation has no template library`,
        'library:templates',
        { suggestion: 'pass the path of a template .json file, or use --blank WxH' },
      )
    }
    file = join(dir, `${spec}.json`)
    assetDirs = [{ dir: join(dir, '..', 'assets', 'img') }]
    if (!existsSync(file)) {
      const ids = readdirSync(dir).map((n) => n.replace(/\.json$/, ''))
      const guess = didYouMean(spec, ids)
      throw noTemplate(
        spec,
        guess ? `did you mean "${guess}"?` : 'check the id with `gladoffice design search`',
      )
    }
  } else {
    file = resolvePath(spec)
    assetDirs = [{ dir: join(dirname(file), '..', 'assets', 'img'), check: checkRead }]
    const library = pictureLibrary()
    if (library) assetDirs.push({ dir: library.img })
  }
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch (err) {
    throw new CliError(
      EXIT.file,
      `${file}: ${err instanceof Error ? err.message : String(err)}`,
      undefined,
      {
        reason: 'invalid_file',
      },
    )
  }
  const t = raw as Template
  if (
    !t ||
    !Array.isArray(t.pages) ||
    typeof t.width !== 'number' ||
    typeof t.height !== 'number'
  ) {
    throw new CliError(EXIT.usage, `${file} is not a design template`, undefined, {
      reason: 'invalid_argument',
    })
  }
  if (!libraryId) warnUnknownFields(warn, t, Object.keys(templateSchema.properties))
  else describeTemplate(t, altReader(join(dirname(file), '..', 'src', 'library')))
  return { ...t, assetDirs }
}

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
}

function assetPictureDataUrl(name: string, dirs: AssetDir[]): string | undefined {
  const match = /^[a-z0-9][a-z0-9-]*\.(webp|svg|png|jpg)$/.exec(name)
  if (!match) return undefined
  for (const { dir, check } of dirs) {
    const path = join(dir, name)
    if (!existsSync(path)) continue
    check?.(path)
    return bytesToDataUrl(readFileSync(path), MIME[match[1]!]!)
  }
}

/** Resolve whole JSON strings before the document reader resets an asset: picture. */
function embedAssetPictures(entries: PackageFiles): void {
  const library = pictureLibrary()
  if (!library) return
  const dirs = [{ dir: library.img }]
  for (const [path, bytes] of entries) {
    if (!path.endsWith('.json')) continue
    const text = new TextDecoder().decode(bytes)
    if (!text.includes('"asset:')) continue
    const embedded = text.replace(/(?<!\\)"asset:([^"\\]+)"/g, (ref, name: string) => {
      const url = assetPictureDataUrl(name, dirs)
      return url ? `"${url}"` : ref
    })
    if (embedded !== text) entries.set(path, new TextEncoder().encode(embedded))
  }
}

/**
 * Embed each `asset:` picture from the first directory that has it. A missing picture
 * leaves an empty image frame or drops the background or fill that names it.
 */
function inlineAssetPictures(doc: Pick<ArtboardDocument, 'pages'>, dirs: AssetDir[]): string[] {
  const missingAssets: string[] = []
  const inline = (source: { src: string }): boolean => {
    if (!source.src.startsWith('asset:')) return true
    const name = source.src.slice('asset:'.length)
    const url = assetPictureDataUrl(name, dirs)
    if (url) {
      source.src = url
      return true
    }
    missingAssets.push(name)
    source.src = ''
    return false
  }
  for (const p of doc.pages) {
    if (p.backgroundImage && !inline(p.backgroundImage)) delete p.backgroundImage
    forEachElement(p, (el) => {
      const name = el.type === 'image' && el.src.replace(/^asset:/, '')
      // the picture's library name, as the editor keeps it
      if (el.type === 'image' && inline(el) && name && name !== el.src)
        el.picture = el.pictureOrigin = name
      if (el.type === 'shape' && el.fillImage && !inline(el.fillImage)) delete el.fillImage
    })
  }
  return missingAssets
}

/** A new document with fresh ids, the template's kind, and its pictures and models embedded. */
export function designFromTemplate(t: LoadedTemplate): {
  doc: ArtboardDocument
  missingAssets: string[]
} {
  // the pictures first: a sample's id is a print of what it holds
  const { pages } = structuredClone({ pages: t.pages })
  const missingAssets = inlineAssetPictures({ pages }, t.assetDirs)
  const doc = docFromTemplate({ ...t, pages })
  // the library models (`model:<id>`) from the fetched model library, as the editor embeds
  // them (docs/spec/fly-through.md, 4.1); one that is not there is taken out
  const models = modelLibraryDir()
  forEachModelSource(doc, (source) => {
    const id = modelRefId(source.holder.src)
    if (id === undefined) return
    const path =
      models && /^[a-z0-9][a-z0-9-]*$/.test(id) ? join(models, 'models', `${id}.glb`) : null
    if (path && existsSync(path))
      source.holder.src = `data:model/gltf-binary;base64,${readFileSync(path).toString('base64')}`
    else {
      missingAssets.push(`model:${id}`)
      source.remove()
    }
  })
  return { doc, missingAssets }
}

export function blankDesign(size: string, name?: string, kind?: DocKind): ArtboardDocument {
  const m = /^(\d{2,5})x(\d{2,5})$/i.exec(size)
  const width = m ? Number(m[1]) : NaN
  const height = m ? Number(m[2]) : NaN
  if (!m || width < 50 || height < 50 || width > 20000 || height > 20000) {
    throw new CliError(
      EXIT.usage,
      `--blank expects WxH in pixels (50-20000), got "${size}"`,
      undefined,
      {
        reason: 'invalid_argument',
        suggestion: 'for example --blank 1080x1080 or --blank 1920x1080',
      },
    )
  }
  const doc = createDocument({ name, width, height })
  if (kind) doc.kind = kind
  return doc
}

// ── ops ────────────────────────────────────────────────────────────────

let designCatalogCache: OpCatalog | undefined

/** `guide design`: one entry per op with its JSON schema (the shared catalog, fingerprinted). */
export function designOpCatalog(): OpCatalog {
  designCatalogCache ??= withFingerprint(designOpCatalogBody())
  return designCatalogCache
}

/**
 * The guide prints each op's typed fields: the MCP tools advertise no op names.
 * `pictures`: whether the image library is here (docs/spec/ai.md, Without the picture
 * library); without it the src line names only a local file.
 */
export function designGuideText(group?: string, pictures = pictureLibrary() !== null): string {
  const catalog = designOpCatalog()
  const typed = {
    ...catalog,
    ops: catalog.ops.map((e) =>
      e.schema ? { ...e, signature: signatureFromSchema(e.schema) } : e,
    ),
  }
  return [
    ...DESIGN_GUIDE_INTRO,
    '',
    ...renderGroups(typed, group),
    ...groupExamples(catalog, group),
    ...(group === 'pages'
      ? [
          '<!-- cli -->Create a website with `design create --kind site --blank 960x640 --out site.glad`. Export one local file with `convert site.glad --to html --html-format single --out site.html`.<!-- /cli --><!-- mcp -->Create a website with `gladoffice design create --kind site --blank 960x640 --out site.glad`. Export one local file with `gladoffice convert site.glad --to html --html-format single --out site.html`.<!-- /mcp -->',
        ]
      : []),
    ...(group === 'arrange'
      ? [
          'A fixed artboard scales as a whole on small screens.',
          ...(catalog.ops.some(({ op }) => op === 'setAutoLayout')
            ? [
                'Responsive website stack — group the relevant elements with `groupElements {ids, id: "repair"}`. Enable auto layout with `setAutoLayout {id: "repair", on: true, direction: "row"}`, then use `setAutoLayout {id: "repair", at: "phone", direction: "column"}`. The HTML export keeps your desktop layout and stacks the group below the 640 px phone breakpoint. See `gladoffice guide design layout`.',
              ]
            : []),
        ]
      : []),
    '',
    ...DESIGN_ELEMENT_FIELDS,
    `  src (an image's, a picture fill's, a page background's) also takes a local image file path${pictures ? ' or a picture id from `gladoffice design pictures`' : ''}: the file is embedded as a data URL. An image's src also takes a video file (mp4, m4v, webm, mov), in addElement as in updateElement: the image becomes a video element (media, kind video, with the file's length) in its box (fills a slot), embedded in the .glad (about 4/3 of the file); design check reports each clip.`,
    '`gladoffice design check` checks font names against the design catalogue and reports whether the renderer has them locally. Use `guide design fonts` to list locally renderable families. It also lists layout and type issues with page px and a fix (`gladoffice guide design check`).',
    ...(group
      ? []
      : [
          'Before a new design, page or deck, read the full design guide (`gladoffice guide design design`): brief, colour, type, composition, pictures, copy and review.',
          'For a video, also read `gladoffice guide design video-motion`: shots, beats, easing, cuts, photos, footage and a software demo.',
          'A table as a chart film: `gladoffice design create --data {file, sheet, range, periods: columns|rows, kind: race|columns|line|ring, style: isotype|swiss|editorial|dark-tech|chalkboard, title, seconds: 10 to 180, portrait, region: "DE", film} --out film.glad`; only file (.xlsx, .gladsheet, .csv) is required. The table may also be long (name, date, value in three columns). film names an earlier chart film whose chart is drawn again from the changed table: what was added to it stays. detail.film says how the table was read and what the film leaves out; every element of it can be edited.',
          'Custom motion (effect keyframes, params.kf): `gladoffice guide design keyframes` lists every field, easing and param.',
        ]),
  ].join('\n')
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const DESIGN_SCHEMA_CODES = ['schema', 'unknown_element'] as const

/** The codes reading a design gives, as check issues and as command warnings (readNoteIssues). */
export const GLAD_READ_CODES = [
  'newer_minor',
  'value_reset',
  'unknown_field',
  'unknown_entry',
] as const
