// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: extract framework-free image insertion from the Docs ribbon.
// Modified by GladOffice: fence insertion before and after asynchronous image decoding and caller session changes.
import type { Editor } from '@tiptap/core'
import { t } from '../i18n/locale'

const MAX_IMAGE_WIDTH_PX = 620 // ~content width of a US Letter page at 96dpi

export async function imageSizeOf(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight })
    img.onerror = () => reject(new Error('Failed to read image'))
    img.src = dataUrl
  })
}

/** Insert an inline image from a dataURL at the cursor (shared by paste/dialog; size scaled to content width) */
export async function insertImageFromDataUrl(
  editor: Editor,
  dataUrl: string,
  label = t('ribbonPicture'),
  isCurrent: () => boolean = () => true,
): Promise<boolean> {
  if (editor.isDestroyed || !editor.isEditable || !isCurrent()) return false
  const m = /^data:([^;]+);base64,(.*)$/s.exec(dataUrl)
  if (!m) return false
  const mime = m[1]
  if (!/^image\/(png|jpeg|gif)$/.test(mime)) return false
  try {
    const natural = await imageSizeOf(dataUrl)
    if (editor.isDestroyed || !editor.isEditable || !isCurrent()) return false
    const scale = Math.min(1, MAX_IMAGE_WIDTH_PX / natural.width)
    editor
      .chain()
      .focus()
      .insertContent({
        type: 'docProtected',
        attrs: {
          docxIndex: null,
          blockType: 'image',
          label,
          imageDataUrl: dataUrl,
          imageWidthPx: Math.round(natural.width * scale),
          imageHeightPx: Math.round(natural.height * scale),
          genImage: {
            base64: m[2],
            mime,
            widthPx: Math.round(natural.width * scale),
            heightPx: Math.round(natural.height * scale),
          },
        },
      })
      .run()
    // Pasting into an empty document leaves the image as the ONLY node with a
    // node-selection on it: there is no text position to type at, and the
    // next keystroke REPLACES the picture. Ensure a
    // paragraph follows the image and put a text caret there — also what
    // Word does after inserting a picture.
    // A mid-paragraph insert already leaves the caret in the split-off rest
    // of the paragraph; only a doc-level landing needs the paragraph check.
    {
      const { doc, selection, schema } = editor.state
      const $after = doc.resolve(Math.min(selection.to, doc.content.size))
      if (!$after.parent.isTextblock) {
        const chain = editor.chain()
        if ($after.nodeAfter?.isTextblock !== true && schema.nodes.docParagraph) {
          chain.insertContentAt($after.pos, { type: 'docParagraph' })
        }
        chain.setTextSelection($after.pos + 1).run()
      }
    }
    return true
  } catch {
    return false
  }
}
