// SPDX-License-Identifier: Apache-2.0
/**
 * Linked tab (docs/spec/image-editor.md, Linked tab): a picture of the design opened in a
 * Picture tab whose Save puts it back, by the element's id, as one undo step; an SVG editor
 * picture opened in the SVG editor as its own file (docs/spec/svg-editor.md, Artwork in
 * Design and Video). Loaded when Edit image in a new tab or Edit in the SVG Vector editor is first
 * chosen.
 */
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { t } from '../i18n'
import { editor, findElement } from '../store/editorStore.svelte'
import { recordHandEdit } from '../utils/custom'
import type { CanvasElement } from '../types'
import { svgArtworkOf } from './artwork'

type OpenLinked = NonNullable<EditorContext['openLinked']>

/** the element `id` on whichever page holds it now (also the 3D model's linked tab) */
export function elementById(id: string): CanvasElement | undefined {
  for (const page of editor.doc.pages) {
    const found = findElement(page, id)
    if (found) return found
  }
  return undefined
}

/** a file's bytes as a data URL of its type */
export function dataUrlOf(bytes: Uint8Array, mimeType: string): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${mimeType};base64,${btoa(binary)}`
}

/** a picture's bytes from its data, blob or same-origin URL (a data URL is read here, not fetched) */
export async function blobOf(src: string): Promise<Blob> {
  const data = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(src)
  if (!data) return (await fetch(src)).blob()
  const text = data[2] ? atob(data[3]!) : decodeURIComponent(data[3]!)
  return new Blob([Uint8Array.from(text, (c) => c.charCodeAt(0))], { type: data[1] || 'image/png' })
}

const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' }

/** A file name for the picture: its element's name, as JPEG, SVG or PNG. */
function pictureFileName(name: string | undefined, mimeType: string): string {
  const stem = (name ?? '').replace(/[/\\?%*:|"<>]/g, '').trim() || t('Image')
  return `${stem}.${EXTENSIONS[mimeType] ?? 'png'}`
}

/**
 * Open the picture `id` in a linked tab: as it is in the design, or `from` the modal (its
 * picture with the changes made there).
 */
export async function openLinkedPicture(
  openLinked: OpenLinked,
  id: string,
  from?: { blob: Blob; unsaved?: boolean },
): Promise<void> {
  const element = elementById(id)
  if (element?.type !== 'image' || !element.src) return
  const blob = from?.blob ?? (await blobOf(element.src))
  const mimeType = blob.type === 'image/jpeg' ? 'image/jpeg' : blob.type || 'image/png'
  // an SVG goes to the Image editor, which rasterises it: a .png name
  const name = pictureFileName(element.name, mimeType === 'image/svg+xml' ? '' : mimeType)
  await openLink(openLinked, id, name, mimeType, blob, from?.unsaved)
}

/**
 * Open the SVG picture `id` in a linked SVG Vector editor tab: its own bytes as an `.svg`,
 * metadata (tracks, bones) included when it has them; Save writes the editor's file back.
 */
export async function openLinkedArtwork(openLinked: OpenLinked, id: string): Promise<void> {
  const element = elementById(id)
  if (element?.type !== 'image' || !element.src || !svgArtworkOf(element.src)) return
  const mimeType = 'image/svg+xml'
  const blob = await blobOf(element.src)
  await openLink(openLinked, id, pictureFileName(element.name, mimeType), mimeType, blob)
}

/** the linked tab on `blob`, whose Save replaces the picture `id` as one undo step */
async function openLink(
  openLinked: OpenLinked,
  id: string,
  name: string,
  mimeType: string,
  blob: Blob,
  unsaved?: boolean,
): Promise<void> {
  const file: OfficeFile = {
    id: crypto.randomUUID(),
    name,
    bytes: new Uint8Array(await blob.arrayBuffer()),
    mimeType,
    lastModified: Date.now(),
  }
  openLinked(file, {
    label: name,
    ...(unsaved ? { unsaved: true } : {}),
    async save(saved) {
      const src = dataUrlOf(saved.bytes, saved.mimeType || mimeType)
      if (elementById(id)?.type !== 'image') return 'gone'
      // the replacement Apply makes (updateElements' hand edit), on the page that holds it
      editor.mapDocument((doc) => {
        for (const page of doc.pages) {
          const target = findElement(page, id)
          if (target?.type === 'image')
            recordHandEdit(target, (el) => {
              if (el.type === 'image') el.src = src
            })
        }
      })
      return 'saved'
    },
  })
}
