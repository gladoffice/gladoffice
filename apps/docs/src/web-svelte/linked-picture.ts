// SPDX-License-Identifier: Apache-2.0
/**
 * Linked tab (docs/spec/image-editor.md, Linked tab): a picture of the document opened in
 * an Image tab whose Save puts it back as one undo step. Docs pictures carry no id, so the
 * link follows the picture's place through every change of the document; a deleted picture
 * is gone until an undo brings it back there. Loaded when first used.
 */
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import type { EditorContext } from '@gladoffice/platform'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { openLinkedPicture as openPictureTab } from '@gladoffice/ui/linked-picture'
import { imageSizeOf, replacedPictureAttrs } from '@gladoffice/docs-core/editor/image-actions'
import {
  isEditableRunPicture,
  PICTURE_MOVED,
  runPictureView,
  setPictureAttrs,
} from '@gladoffice/docs-core/editor/run-picture'
import {
  svgPng,
  svgSize,
  svgTextOf,
  type SvgRasterizer,
} from '@gladoffice/docs-core/editor/svg-picture'
import { dispatchToHidden } from './hidden-dispatch'

const PICTURE = /^image\/(?:png|jpeg|gif)$/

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
  await openPictureTab({
    openLinked: options.openLinked,
    src: options.src,
    name: options.name,
    ...(options.from ? { from: options.from } : {}),
    async save(saved) {
      if (!picture() || !options.canEdit() || !editor.isEditable) return 'gone'
      const mime = PICTURE.test(saved.mimeType) ? saved.mimeType : 'image/png'
      const src = bytesToDataUrl(saved.bytes, mime)
      const natural = await imageSizeOf(src)
      // the same replacement Apply makes (picture-edit-target.ts), at the picture's place now
      const node = picture()
      if (!node) return 'gone'
      const base64 = src.slice(src.indexOf(',') + 1)
      const attrs = node.type.name === 'docInlineImage' ? runPictureView(node.attrs) : node.attrs
      const changes = replacedPictureAttrs(
        attrs,
        { base64, mime: mime as 'image/png' | 'image/jpeg' | 'image/gif' },
        natural,
      )
      dispatchToHidden(
        editor,
        setPictureAttrs(closeHistory(editor.state.tr), followed.at, node, changes),
      )
      return 'saved'
    },
  })
}

const isPicture = (node: PmNode | null | undefined): node is PmNode =>
  !!node &&
  ((node.type.name === 'docProtected' && node.attrs.blockType === 'image') ||
    isEditableRunPicture(node))

/** where `doc` holds one of `nodes` (the same node objects, not equal ones) */
function placeOf(
  { before, doc, mapping }: Transaction,
  nodes: ReadonlySet<PmNode>,
  followed: number | null,
): number | undefined {
  // a copy dragged with Ctrl shares the picture's node objects: one that was already in the
  // document elsewhere is that copy, not the picture coming back
  const copies = new Set<number>()
  before.descendants((child, pos) => {
    if (nodes.has(child) && pos !== followed) copies.add(mapping.map(pos, 1))
    return !child.isAtom
  })
  let place: number | undefined
  doc.descendants((child, pos) => {
    if (place !== undefined) return false
    if (nodes.has(child) && !copies.has(pos)) place = pos
    return !child.isAtom
  })
  return place
}

/** the picture (block or run) at a place that follows every change of the document */
function followPicture(editor: Editor, position: number) {
  let at = position
  let gone = false
  // every node object the picture has been: undo and redo put back the very objects they
  // took out (a move's original and moved nodes, a deleted picture), while a paste, even of
  // an identical copy, makes new ones
  const known = new Set<PmNode>()
  const first = editor.state.doc.nodeAt(position)
  if (first) known.add(first)
  // text typed right before the picture goes in front of it, so its start maps forward
  const follow = ({ transaction }: { transaction: Transaction }) => {
    const { mapping, before, doc } = transaction
    const moved = transaction.getMeta(PICTURE_MOVED) as { from: number; to: number } | undefined
    const node = before.nodeAt(at)
    const start = mapping.map(at, 1)
    if (!gone && moved?.from === at) at = moved.to
    else if (
      !gone &&
      isPicture(node) &&
      mapping.map(at + node.nodeSize, -1) - start === node.nodeSize
    )
      at = start
    else if (transaction.docChanged) {
      const found = placeOf(transaction, known, gone ? null : at)
      gone = found === undefined
      at = found ?? mapping.map(at, -1)
    }
    const now = gone ? null : doc.nodeAt(at)
    if (isPicture(now)) known.add(now)
  }
  editor.on('transaction', follow)
  editor.on('destroy', () => editor.off('transaction', follow))
  return {
    get at() {
      return at
    },
    node() {
      if (editor.isDestroyed || gone) return null
      const node = editor.state.doc.nodeAt(at)
      return isPicture(node) ? node : null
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
        dispatchToHidden(editor, tr)
        return 'saved'
      },
    },
  )
}
