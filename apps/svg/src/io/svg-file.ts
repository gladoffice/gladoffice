// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { msg, type TranslationMessage } from '../i18n'
import { readAssetMetadata, rigAsset } from '../library/asset-import'
import { ASSET_NAMESPACE } from '../library/index'
import type { Project } from '../model/types'
import { measureMarkupBBox, releaseMarkupMeasurements } from '../utils/svg-measure'
import { exportAnimatedSvg } from './animated-svg-export'
import { deserializeProject, serializeProject } from './project-file'
import { exportStaticSvg } from './svg-export'
import { importSvg } from './svg-import'

/**
 * The SVG editor's file format: an ordinary SVG that every browser shows (and
 * plays through CSS animations when it has tracks), carrying the editor's
 * project model in `<metadata>`:
 *
 *   <metadata><gladoffice:svg xmlns:gladoffice="https://gladoffice.com/ns/svg/1"
 *     version="1">{project JSON}</gladoffice:svg></metadata>
 *
 * The JSON is plain XML text, without CDATA: `<`, `>` and `&` can only occur
 * inside JSON strings, where they are written as `<`, `>` and
 * `&` (the same strings to a JSON parser), so the text needs no XML
 * escaping and can never contain `]]>` or close the element early. U+FFFE and
 * U+FFFF, which XML forbids, are escaped the same way. The namespace URI is an
 * identifier; nothing is ever fetched from it.
 *
 * `hash` is a hash of the artwork: the file without this `<metadata>` element,
 * with CRLF line ends read as LF. When another app has changed the drawing, the
 * hash no longer matches, and the file opens from its markup, not the stale model.
 */

export const GLADOFFICE_SVG_NAMESPACE = 'https://gladoffice.com/ns/svg/1'
const FORMAT_VERSION = '1'

function jsonAsXmlText(json: string): string {
  return json.replace(
    /[<>&￾￿]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )
}

/** The metadata element exactly as this editor writes it, first inside the root. */
const METADATA_MARKUP = /<metadata><gladoffice:svg [^>]*>[^<]*<\/gladoffice:svg><\/metadata>/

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

function metadataMarkup(project: Project, hash: string): string {
  const json = jsonAsXmlText(serializeProject(project))
  return `<metadata><gladoffice:svg xmlns:gladoffice="${GLADOFFICE_SVG_NAMESPACE}" version="${FORMAT_VERSION}" hash="${hash}">${json}</gladoffice:svg></metadata>`
}

/** True when a part is attached to a bone: its file carries the bone wrapper groups. */
function hasAttachedParts(project: Project): boolean {
  const bones = project.bones
  return !!bones && Object.values(project.nodes).some((node) => node.boneId && bones[node.boneId])
}

/**
 * The saved file: animated SVG when the project has tracks or attached parts (bones are
 * written as wrapper groups), static otherwise, plus the model.
 */
export function serializeSvgFile(project: Project): string {
  const artwork =
    project.tracks.length > 0 || hasAttachedParts(project)
      ? exportAnimatedSvg(project, { loop: project.loop !== false })
      : exportStaticSvg(project)
  // The root start tag ends at the first `>`: attribute values escape theirs.
  const rootEnd = artwork.indexOf('>') + 1
  return `${artwork.slice(0, rootEnd)}${metadataMarkup(project, artworkHash(artwork))}${artwork.slice(rootEnd)}`
}

/** False when the drawing was changed after this editor wrote the metadata. */
function artworkUnchanged(text: string, element: Element): boolean {
  const hash = element.getAttribute('hash')
  // Files written before the hash existed trust their metadata.
  if (hash === null) return true
  const metadata = METADATA_MARKUP.exec(text)
  return metadata !== null && artworkHash(text.replace(metadata[0], () => '')) === hash
}

interface OpenedSvg {
  project: Project
  warnings: Array<string | TranslationMessage>
  /** True when the project came from GladOffice metadata, false when the SVG was imported. */
  fromMetadata: boolean
}

function parse(text: string): Document | null {
  const document = new DOMParser().parseFromString(trustedHtml(text), 'image/svg+xml')
  return document.querySelector('parsererror') ? null : document
}

/** The SVG without this editor's metadata, so a fresh import does not keep a stale copy. */
function withoutMetadata(document: Document, element: Element): string {
  const parent = element.parentElement
  element.remove()
  if (
    parent?.localName === 'metadata' &&
    parent.children.length === 0 &&
    !parent.textContent?.trim()
  ) {
    parent.remove()
  }
  return new XMLSerializer().serializeToString(document)
}

function importedProject(text: string, fileName: string, boneGroups = false): OpenedSvg {
  const result = (() => {
    try {
      return importSvg(text, { measureBBox: measureMarkupBBox, boneGroups })
    } finally {
      // The measurer mounts the imported document off-screen; drop it once done.
      releaseMarkupMeasurements()
    }
  })()
  const stem = fileName.replace(/\.svg$/i, '')
  const project =
    result.project.name === 'Imported SVG' && stem
      ? { ...result.project, name: stem }
      : result.project
  return { project, warnings: result.warningMessages, fromMetadata: false }
}

/**
 * A library asset (docs/spec/svg-asset-library.md, 11) opens rigged: its bone groups become
 * groups attached to the bones of its metadata, which is not kept in the drawing.
 */
function openedAsset(document: Document, element: Element, text: string, fileName: string) {
  const meta = readAssetMetadata(element.textContent ?? '')
  if (!meta) return importedProject(text, fileName)
  const [x = 0, y = 0] = (document.documentElement.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  const opened = importedProject(withoutMetadata(document, element), fileName, true)
  const origin = { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 }
  return { ...opened, project: rigAsset(opened.project, meta, origin) }
}

/**
 * Opens an `.svg`: the project model from its GladOffice metadata when that is
 * present and valid, otherwise an import of the SVG itself.
 */
export function readSvgFile(text: string, fileName: string): OpenedSvg {
  const document = parse(text)
  const element = document?.getElementsByTagNameNS(GLADOFFICE_SVG_NAMESPACE, 'svg')[0]
  const asset = document?.getElementsByTagNameNS(ASSET_NAMESPACE, 'asset')[0]
  if (document && !element && asset) return openedAsset(document, asset, text, fileName)
  if (!document || !element) return importedProject(text, fileName)
  let stale: Project | null = null
  if (element.getAttribute('version') === FORMAT_VERSION) {
    try {
      const result = deserializeProject(element.textContent ?? '')
      if (artworkUnchanged(text, element)) {
        return { project: result.project, warnings: result.warningMessages, fromMetadata: true }
      }
      stale = result.project
    } catch {
      // Unreadable metadata: the drawing itself is still there to import.
    }
  }
  const imported = importedProject(withoutMetadata(document, element), fileName)
  // The CSS animation stays in the markup, but the timeline cannot be rebuilt from it.
  if (stale && stale.tracks.length > 0) imported.warnings.push(msg('io.svg.changedOutside'))
  return imported
}
