// SPDX-License-Identifier: Apache-2.0
import type { FormatVersion } from '@gladoffice/gladformat/version'
import type { JsonLinesLayout } from '@gladoffice/platform/json-lines'
import { atOnce, inSlices } from '@gladoffice/platform/slices'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { TooManyFramesError } from '../bones/bake'
import type { TranslationMessage } from '../i18n'
import { readAssetMetadata, rigAsset } from '../library/asset-import'
import { ASSET_NAMESPACE } from '../library/index'
import { MAX_LEVELS, NestedTooDeepError } from '../model/levels'
import type { Project } from '../model/types'
import { measureMarkupBBox, releaseMarkupMeasurements } from '../utils/svg-measure'
import { exportAnimatedSvg } from './animated-svg-export'
import { newerFormatOf, type NewerFormat } from '@gladoffice/platform/newer-format'
import { deserializeProject, serializeProject, SVG_VERSION } from './project-file'
import { exportStaticSvg } from './svg-export'
import { importSvgSteps } from './svg-import'
import { takeDublinCore } from './svg-info'
import { SVG_NAMESPACE } from './svg-preserve'
import { linkedPictures, withWebAddresses, type SvgText } from './svg-serialization'
import { prettySvg } from './svg-pretty'

/**
 * The SVG editor's file format: an ordinary SVG that every browser shows (and
 * plays through CSS animations when it has tracks), carrying the editor's
 * project model in `<metadata>`, laid out for git (docs/spec/svg-editor.md, Git-friendly
 * layout): the artwork one element per line, the model's JSON a field or an item per line,
 * the same bytes for the same project.
 *
 *   <svg …>
 *     <metadata>
 *       <gladoffice:svg xmlns:gladoffice="https://gladoffice.com/ns/svg/1">
 *   {project JSON}
 *       </gladoffice:svg>
 *     </metadata>
 *     …the artwork
 *
 * The JSON is plain XML text, without CDATA: `<`, `>` and `&` can only occur
 * inside JSON strings, where they are written as `\u003c`, `\u003e` and
 * `\u0026` (the same strings to a JSON parser), so the text needs no XML
 * escaping and can never contain `]]>` or close the element early. U+FFFE and
 * U+FFFF, which XML forbids, are escaped the same way. The namespace URI is an
 * identifier; nothing is ever fetched from it.
 *
 * Whether the markup still matches the model is checked by writing the model's artwork
 * again (no stored digest: every git merge would conflict on it). Files of earlier versions
 * carry `hash`, an FNV-1a hash of the file without the metadata, and are checked by it.
 * When the two disagree, the model wins and the markup is offered (`importMarkup`).
 */

export const GLADOFFICE_SVG_NAMESPACE = 'https://gladoffice.com/ns/svg/1'

function jsonAsXmlText(json: string): string {
  return json.replace(
    /[<>&￾￿]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )
}

/** The metadata element as this editor writes it, first inside the root, with its line. */
const METADATA_MARKUP =
  /(?:\r?\n[ \t]*)?<metadata>\s*<gladoffice:svg [^>]*>[^<]*<\/gladoffice:svg>\s*<\/metadata>/

/** The model's JSON layout: what a node is first, its long lists last, an item per line. */
const JSON_LAYOUT: JsonLinesLayout = {
  head: ['format', 'schema', 'minor', 'id', 'type', 'name'],
  tail: ['nodes', 'rootIds', 'tracks', 'children', 'keyframes'],
  spread: ['rootIds', 'children', 'keyframes', 'boneOrder', 'ik', 'info'],
  items: ['nodes', 'tracks', 'bones'],
  // an element's attributes keep the order they are written in, the info its fields' order
  keep: ['attrs', 'rootAttributes', 'tones', 'info'],
}

/** FNV-1a (32 bits) of the artwork, as 8 hex digits. */
function artworkHash(artwork: string): string {
  const text = artwork.replaceAll('\r\n', '\n')
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** The metadata element, laid out as it goes after the root's start tag. */
function metadataMarkup(project: Project): string {
  const json = jsonAsXmlText(serializeProject(project, JSON_LAYOUT))
  return `<metadata>\n    <gladoffice:svg xmlns:gladoffice="${GLADOFFICE_SVG_NAMESPACE}">\n${json}\n    </gladoffice:svg>\n  </metadata>`
}

/** True when a part is attached to a bone: its file carries the bone wrapper groups. */
function hasAttachedParts(project: Project): boolean {
  const bones = project.bones
  return !!bones && Object.values(project.nodes).some((node) => node.boneId && bones[node.boneId])
}

function byId<T>(record: Record<string, T>): Record<string, T> {
  const sorted = Object.create(null) as Record<string, T>
  for (const id of Object.keys(record).sort()) sorted[id] = record[id]!
  return sorted
}

/** The model's artwork: animated SVG when it has tracks or attached parts (bones are
 * written as wrapper groups), static otherwise; `text` embeds fonts or outlines (exports). */
export function savedArtwork(project: Project, text?: SvgText): string {
  return project.tracks.length > 0 || hasAttachedParts(project)
    ? exportAnimatedSvg(project, { loop: project.loop !== false, ...(text ? { text } : {}) })
    : exportStaticSvg(project, undefined, text ? { text } : {})
}

/** The saved file: the model's artwork, one element per line, with the model. */
export function serializeSvgFile(unsorted: Project): string {
  // the nodes and bones in the order the file keeps them (by id), so the artwork of a model in memory
  // and of the same model read back are the same
  const project = {
    ...unsorted,
    nodes: byId(unsorted.nodes),
    ...(unsorted.bones ? { bones: byId(unsorted.bones) } : {}),
  }
  const artwork = withWebAddresses(savedArtwork(project))
  // The root start tag ends at the first `>`: attribute values escape theirs.
  const rootEnd = artwork.indexOf('>') + 1
  return prettySvg(
    `${artwork.slice(0, rootEnd)}${metadataMarkup(project)}${artwork.slice(rootEnd)}`,
  )
}

/** False when the markup is not the model's own (changed elsewhere, merged, older writer). */
function artworkMatches(text: string, element: Element, project: Project): boolean {
  const metadata = METADATA_MARKUP.exec(text)
  if (!metadata) return false
  const rest = text.replace(metadata[0], () => '')
  const hash = element.getAttribute('hash')
  if (hash !== null) return artworkHash(rest) === hash
  let own: string
  try {
    own = withWebAddresses(savedArtwork(project))
  } catch (error) {
    // a model this version cannot write (too many frames to sample) still opens
    if (error instanceof TooManyFramesError) return false
    throw error
  }
  return prettySvg(rest.replaceAll('\r\n', '\n')) === prettySvg(own)
}

interface OpenedSvg {
  project: Project
  warnings: Array<string | TranslationMessage>
  /** a newer minor: read-only until Save As (from its model, or its markup when that fails) */
  newer?: FormatVersion
  /** a newer major: its markup alone, read-only until Save As */
  newerFormat?: NewerFormat
  /** True when the project came from GladOffice metadata, false when the SVG was imported. */
  fromMetadata: boolean
  /** True when the model opened although the markup differs from its own (say so). */
  markupDiffers: boolean
  /** The file's markup imported as any SVG, the model left out (the notice's action). */
  importMarkup: () => OpenedSvg
}

const XLINK_NAMESPACE = 'http://www.w3.org/1999/xlink'

/** The root's start tag; a comment before the drawing may name the tag too. */
const ROOT_TAG = /^((?:\s|<!--[^]*?-->|<\?[^]*?\?>|<!DOCTYPE[^>]*>)*<svg)(?=[\s/>])([^>]*)/i

/** The markup as XML, holding a `parsererror` when it is none. */
function parsed(text: string): Document {
  const read = (svg: string) => new DOMParser().parseFromString(trustedHtml(svg), 'image/svg+xml')
  const failed = (document: Document) => !!document.querySelector('parsererror')
  const document = read(text)
  if (!failed(document) && document.documentElement.namespaceURI) return document
  // HTML needs no namespace on an inline <svg>, so a drawing copied from a page has none (none
  // of its elements would be a shape), nor one for its `xlink:` links (no XML at all)
  const declared = text.replace(ROOT_TAG, (_, start: string, attributes: string) => {
    const missing = (name: string, namespace: string) =>
      new RegExp(`\\s${name}\\s*=`).test(attributes) ? '' : ` ${name}="${namespace}"`
    const links = /\sxlink:/.test(text) ? missing('xmlns:xlink', XLINK_NAMESPACE) : ''
    return `${start}${missing('xmlns', SVG_NAMESPACE)}${links}${attributes}`
  })
  if (declared === text) return document
  const repaired = read(declared)
  // the message is about the markup as it was given
  return failed(repaired) ? document : repaired
}

function parse(text: string): Document | null {
  const document = parsed(text)
  return document.querySelector('parsererror') ? null : document
}

/** The SVG without this editor's metadata, so a fresh import does not keep a stale copy. */
function withoutMetadata(document: Document, element: Element): Document {
  const parent = element.parentElement
  element.remove()
  if (
    parent?.localName === 'metadata' &&
    parent.children.length === 0 &&
    !parent.textContent?.trim()
  ) {
    parent.remove()
  }
  return document
}

/** Says that the drawing's linked pictures are not loaded, so an empty frame is explained. */
function pictureNotice(project: Project): TranslationMessage[] {
  const count = linkedPictures(project)
  return count > 0 ? [{ key: 'io.svg.linkedPictures', vars: { count } }] : []
}

function checkLevels(document: Document): void {
  let level = 1
  for (let at: Element | null = document.documentElement; at;) {
    if (at.firstElementChild) {
      at = at.firstElementChild
      if (++level > MAX_LEVELS) throw new NestedTooDeepError()
      continue
    }
    while (at && !at.nextElementSibling) {
      at = at.parentElement
      level -= 1
    }
    at = at?.nextElementSibling ?? null
  }
}

/** The import of a parsed SVG, which it uses up; text that did not parse throws. */
function* importedProject(
  svg: Document | string,
  fileName: string,
  boneGroups = false,
): Generator<void, OpenedSvg> {
  if (typeof svg !== 'string') checkLevels(svg)
  // the Dublin Core becomes the project's info, not a kept copy beside it (svg-info.ts)
  const info = typeof svg === 'string' ? undefined : takeDublinCore(svg)
  yield
  let result
  try {
    result = yield* importSvgSteps(svg, { measureBBox: measureMarkupBBox, boneGroups })
  } finally {
    // The measurer mounts the imported document off-screen; drop it once done.
    if (typeof svg !== 'string') releaseMarkupMeasurements(svg)
  }
  const stem = fileName.replace(/\.svg$/i, '')
  const project = {
    ...result.project,
    ...(result.project.name === 'Imported SVG' && stem ? { name: stem } : {}),
    ...(info ? { info } : {}),
  }
  const opened: OpenedSvg = {
    project,
    warnings: [...result.warningMessages, ...pictureNotice(project)],
    fromMetadata: false,
    markupDiffers: false,
    importMarkup: () => opened,
  }
  return opened
}

/**
 * A library asset (docs/spec/svg-asset-library.md, 11) opens rigged: its bone groups become
 * groups attached to the bones of its metadata, which is not kept in the drawing.
 */
function* openedAsset(
  document: Document,
  element: Element,
  fileName: string,
): Generator<void, OpenedSvg> {
  const meta = readAssetMetadata(element.textContent ?? '')
  if (!meta) return yield* importedProject(document, fileName)
  const [x = 0, y = 0] = (document.documentElement.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  const opened = yield* importedProject(withoutMetadata(document, element), fileName, true)
  const origin = { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 }
  return { ...opened, project: rigAsset(opened.project, meta, origin) }
}

/** The version of a model of this major and a newer minor, else undefined. */
function newerMinorOf(json: string): FormatVersion | undefined {
  let model: unknown
  try {
    model = JSON.parse(json)
  } catch {
    return undefined
  }
  const { schema, minor } = (model ?? {}) as { schema?: unknown; minor?: unknown }
  return schema === SVG_VERSION.schema &&
    typeof minor === 'number' &&
    Number.isInteger(minor) &&
    minor > SVG_VERSION.minor
    ? { schema, minor }
    : undefined
}

/** The file's markup without the editor's metadata, imported as any SVG. */
function markupOnly(text: string, fileName: string): OpenedSvg {
  const document = parse(text)
  const element = document?.getElementsByTagNameNS(GLADOFFICE_SVG_NAMESPACE, 'svg')[0]
  return atOnce(
    importedProject(
      document && element ? withoutMetadata(document, element) : (document ?? text),
      fileName,
    ),
  )
}

/**
 * Markup typed in Code mode or given to the replaceMarkup op, read as an opened file is, but
 * the artwork wins when it no longer matches the model: that is the edit the user made
 * (docs/spec/svg-editor.md, Code mode). Markup that does not parse throws the parser's text.
 */
export function drawingFromMarkup(text: string, name: string) {
  const error = parsed(text).querySelector('parsererror')
  // Chromium wraps its message between two headings, in a div
  if (error) throw new Error((error.querySelector('div') ?? error).textContent?.trim())
  const opened = readSvgFile(text, `${name}.svg`)
  const chosen = opened.markupDiffers ? opened.importMarkup() : opened
  return { project: { ...chosen.project, name }, warnings: chosen.warnings }
}

/**
 * Opens an `.svg`: the project model from its GladOffice metadata when that is present and
 * valid (also when the markup differs from it: `markupDiffers`), otherwise an import of the
 * SVG itself.
 */
export const readSvgFile = (text: string, fileName: string): OpenedSvg =>
  atOnce(readSvgSteps(text, fileName))

/** `readSvgFile` with the page answering in between; an aborted `signal` stops and rejects it. */
export const readSvgFileInSlices = (
  text: string,
  fileName: string,
  signal?: AbortSignal,
): Promise<OpenedSvg> => inSlices(readSvgSteps(text, fileName), signal)

function* readSvgSteps(text: string, fileName: string): Generator<void, OpenedSvg> {
  const document = parse(text)
  yield
  const element = document?.getElementsByTagNameNS(GLADOFFICE_SVG_NAMESPACE, 'svg')[0]
  const asset = document?.getElementsByTagNameNS(ASSET_NAMESPACE, 'asset')[0]
  if (document && !element && asset) return yield* openedAsset(document, asset, fileName)
  if (!document || !element) return yield* importedProject(document ?? text, fileName)
  let result: ReturnType<typeof deserializeProject>
  try {
    result = deserializeProject(element.textContent ?? '', element.getAttribute('version') === '1')
  } catch (error) {
    // Unreadable metadata: the drawing itself is still there to import. A model of a newer
    // version (a higher major, or a newer minor this version cannot read) opens that way
    // read-only, so a save never drops the bones and keyframes it holds.
    const opened = yield* importedProject(withoutMetadata(document, element), fileName)
    const newerFormat = newerFormatOf(error)
    if (newerFormat) return { ...opened, newerFormat }
    const newer = newerMinorOf(element.textContent ?? '')
    return newer ? { ...opened, newer } : opened
  }
  yield
  let markup: OpenedSvg | undefined
  return {
    project: result.project,
    warnings: [...result.warningMessages, ...pictureNotice(result.project)],
    fromMetadata: true,
    markupDiffers: !artworkMatches(text, element, result.project),
    importMarkup: () => (markup ??= markupOnly(text, fileName)),
    ...(result.newer ? { newer: result.newer } : {}),
  }
}
