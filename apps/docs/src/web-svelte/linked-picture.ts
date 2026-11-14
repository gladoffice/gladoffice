// SPDX-License-Identifier: Apache-2.0
/**
 * Linked tab (docs/spec/image-editor.md, Linked tab): a picture of the document opened in
 * a Picture tab whose Save puts it back as one undo step. Docs pictures carry no id, so the
 * link follows the picture's place through every change of the document; a deleted picture
 * is gone until an undo brings it back there. Loaded when first used.
 */
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { imageSizeOf, replacedPictureAttrs } from '@gladoffice/docs-core/editor/image-actions'
import {
  svgPng,
  svgSize,
  svgTextOf,
  type SvgRasterizer,
} from '@gladoffice/docs-core/editor/svg-picture'

const PICTURE = /^image\/(?:png|jpeg|gif)$/

function dataUrlOf(bytes: Uint8Array, mimeType: string): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${mimeType};base64,${btoa(binary)}`
}

/** a picture's bytes from its data, blob or same-origin URL (a data URL is read here, not fetched) */
async function blobOf(src: string): Promise<Blob> {
  const data = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(src)
  if (!data) return (await fetch(src)).blob()
  const text = data[2] ? atob(data[3]!) : decodeURIComponent(data[3]!)
  return new Blob([Uint8Array.from(text, (c) => c.charCodeAt(0))], { type: data[1] || 'image/png' })
}

/**
 * Open the picture at `position` of `editor` in a linked tab: as it is (`src`), or `from`
 * the Edit picture modal with the changes made there.
 */
export async function openLinkedPicture(options: {
  openLinked: NonNullable<EditorContext['openLinked']>
  editor: Editor
  position: number
  src: string
  /** the file's name without its extension */
  name: string
  canEdit(): boolean
  from?: { blob: Blob; unsaved?: boolean }
}): Promise<void> {
  const { editor } = options
  const followed = followPicture(editor, options.position)
  const picture = () => followed.node()
  const blob = options.from?.blob ?? (await blobOf(options.src))
  const mimeType = blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'
  const fileName = `${options.name}.${mimeType === 'image/jpeg' ? 'jpg' : 'png'}`
  const file: OfficeFile = {
    id: crypto.randomUUID(),
    name: fileName,
    bytes: new Uint8Array(await blob.arrayBuffer()),
    mimeType: blob.type || mimeType,
    lastModified: Date.now(),
  }
  options.openLinked(file, {
    label: fileName,
    ...(options.from?.unsaved ? { unsaved: true } : {}),
    async save(saved) {
      if (!picture() || !options.canEdit() || !editor.isEditable) return 'gone'
      const mime = PICTURE.test(saved.mimeType) ? saved.mimeType : 'image/png'
      const src = dataUrlOf(saved.bytes, mime)
      const natural = await imageSizeOf(src)
      // the same replacement Apply makes (picture-edit-target.ts), at the picture's place now
      const node = picture()
      if (!node) return 'gone'
      const base64 = src.slice(src.indexOf(',') + 1)
      const tr = closeHistory(editor.state.tr).setNodeMarkup(followed.at, undefined, {
        ...node.attrs,
        ...replacedPictureAttrs(
          node.attrs,
          { base64, mime: mime as 'image/png' | 'image/jpeg' | 'image/gif' },
          natural,
        ),
      })
      editor.view.dispatch(tr)
      return 'saved'
    },
  })
}

/** the picture block at a place that follows every change of the document */
function followPicture(editor: Editor, position: number) {
  let at = position
  // the picture's place after each change (assoc -1: an undone deletion lands on it again)
  const follow = ({
    transaction,
  }: {
    transaction: { mapping: { map(pos: number, assoc?: number): number } }
  }) => {
    at = transaction.mapping.map(at, -1)
  }
  editor.on('transaction', follow)
  editor.on('destroy', () => editor.off('transaction', follow))
  return {
    get at() {
      return at
    },
    node() {
      if (editor.isDestroyed) return null
      const node = editor.state.doc.nodeAt(at)
      return node?.type.name === 'docProtected' && node.attrs.blockType === 'image' ? node : null
    },
  }
}

/**
 * Edit in the SVG Vector editor (docs/spec/docs-insert-ui.md, SVG pictures): the SVG picture
 * at `position` opened as its own `.svg` file in a linked tab; Save puts the saved SVG and a
 * PNG fallback drawn from it in the picture as one undo step.
 */
export async function openLinkedSvgPicture(options: {
  openLinked: NonNullable<EditorContext['openLinked']>
  editor: Editor
  position: number
  /** the picture's `imageSvg` */
  svg: string
  /** the file's name without its extension */
  name: string
  canEdit(): boolean
  rasterize?: SvgRasterizer
}): Promise<void> {
  const { editor } = options
  const text = svgTextOf(options.svg)
  if (text === null) return
  const picture = followPicture(editor, options.position)
  const fileName = `${options.name}.svg`
  options.openLinked(
    {
      id: crypto.randomUUID(),
      name: fileName,
      bytes: new TextEncoder().encode(text),
      mimeType: 'image/svg+xml',
      lastModified: Date.now(),
    },
    {
      label: fileName,
      async save(saved) {
        if (!picture.node() || !options.canEdit() || !editor.isEditable) return 'gone'
        const svg = new TextDecoder().decode(saved.bytes)
        const natural = svgSize(svg)
        const before = picture.node()
        if (!before) return 'gone'
        const width = Number(before.attrs.imageWidthPx) || natural.width
        const height = Math.max(1, Math.round((width * natural.height) / natural.width))
        const png = await (options.rasterize ?? svgPng)(svg, width, height)
        const node = picture.node()
        if (!node || !options.canEdit() || !editor.isEditable) return 'gone'
        const tr = closeHistory(editor.state.tr).setNodeMarkup(picture.at, undefined, {
          ...node.attrs,
          ...replacedPictureAttrs(node.attrs, { base64: png, mime: 'image/png', svg }, natural),
        })
        editor.view.dispatch(tr)
        return 'saved'
      },
    },
  )
}
