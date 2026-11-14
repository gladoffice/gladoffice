// SPDX-License-Identifier: Apache-2.0
// Place image: File › Place image…, a dropped and a pasted picture (docs/spec/svg-editor.md,
// Editing). The picture lives in the node as a data URL, so the file stays self-contained.
import { toBase64 } from '@gladoffice/platform/base64'
import { msg } from '../i18n'
import { createImage } from '../model/factories'
import type { NodeId, Vec2 } from '../model/types'
import type { Editor } from './editor.svelte'
import { AddNodeCommand } from './structure-commands'

const PICTURE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
}

/** What File › Place image… offers in the picker. */
export const PLACE_IMAGE_ACCEPT = Object.keys(PICTURE_TYPES).map((extension) => `.${extension}`)

/** The size given to a picture without a natural size (an SVG with no width or height). */
const FALLBACK_SIZE = { width: 300, height: 150 }

/** The picture's media type when it is one the editor places; null for any other file. */
export function pictureType(name: string, type = ''): string | null {
  if (Object.values(PICTURE_TYPES).includes(type)) return type
  const extension = name.split('.').pop()?.toLowerCase() ?? ''
  return name.includes('.') ? (PICTURE_TYPES[extension] ?? null) : null
}

/** The first picture among dropped or pasted files. */
export function pictureFileOf(files: ArrayLike<File> | undefined): File | null {
  return Array.from(files ?? []).find((file) => pictureType(file.name, file.type)) ?? null
}

interface PictureFile {
  name: string
  bytes: Uint8Array
  type?: string
}

export interface Picture {
  name: string
  href: string
  width: number
  height: number
}

/** Adds the picture on top of the root layers, fitted into the artboard, as one undo step. */
export function placeImage(editor: Editor, picture: Picture, at?: Vec2): NodeId {
  const { width: artboardWidth, height: artboardHeight } = editor.document.project
  const scale = Math.min(1, artboardWidth / picture.width, artboardHeight / picture.height)
  const width = picture.width * scale
  const height = picture.height * scale
  const centre = at ?? { x: artboardWidth / 2, y: artboardHeight / 2 }
  const node = createImage({
    name: picture.name,
    href: picture.href,
    width,
    height,
    fill: { kind: 'none' },
    transform: { x: centre.x - width / 2, y: centre.y - height / 2 },
  })
  editor.document.execute(AddNodeCommand(node))
  editor.selection.select([node.id])
  return node.id
}

async function naturalSize(href: string): Promise<{ width: number; height: number }> {
  const image = new Image()
  image.src = href
  await image.decode()
  const { naturalWidth: width, naturalHeight: height } = image
  return width > 0 && height > 0 ? { width, height } : FALLBACK_SIZE
}

/** Reads a picture file and places it; a file that cannot be read shows a toast. */
export async function placePictureFile(
  editor: Editor,
  source: PictureFile | Promise<PictureFile | null>,
  at?: Vec2,
): Promise<void> {
  try {
    const file = await source
    if (!file) return
    const type = pictureType(file.name, file.type)
    if (!type) throw new Error('not a picture')
    const href = `data:${type};base64,${toBase64(file.bytes)}`
    const size = await naturalSize(href)
    const name = file.name.replace(/\.[^.]*$/, '') || 'Image'
    placeImage(editor, { name, href, ...size }, at)
  } catch {
    editor.showToast(msg('toast.placeImageFailed'), 'error')
  }
}

/** A dropped or pasted `File`, placed as `placePictureFile` does. */
export function placeDomFile(editor: Editor, file: File, at?: Vec2): Promise<void> {
  const read = file
    .arrayBuffer()
    .then((buffer) => ({ name: file.name, bytes: new Uint8Array(buffer), type: file.type }))
  return placePictureFile(editor, read, at)
}

/** File › Place image…: the picked picture, centred on the artboard. */
export function placeImageFromPicker(editor: Editor): Promise<void> {
  return placePictureFile(editor, editor.host.pickFile(PLACE_IMAGE_ACCEPT))
}
