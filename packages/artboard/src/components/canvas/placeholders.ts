// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
import { editor, findElement } from '../../store/editorStore.svelte'
import { importImageFile, pickImageFile } from '../../export/images'
import { t } from '../../i18n'
import { errorToast } from '../overlays.svelte'
import type { CanvasElement, ImageElement } from '../../types'

/** marker type on internal image drags (payload data is unreadable during dragover) */
export const IMAGE_DRAG_MIME = 'application/x-gladoffice-artboard-image'

/** An image element with no picture yet — the frames templates leave for the user's photos. */
export function isImagePlaceholder(el: CanvasElement | undefined | null): el is ImageElement {
  return !!el && el.type === 'image' && !el.src && !el.locked
}

/** The placeholder image the user can fill right now: the single selected one, if any. */
export function selectedPlaceholderId(): string | null {
  if (editor.selection.length !== 1) return null
  const el = findElement(editor.page, editor.selection[0])
  return isImagePlaceholder(el) ? el.id : null
}

export async function fillImageFromFile(id: string, file: File | Blob): Promise<void> {
  const { src, aspect } = await importImageFile(file)
  editor.setImageSource([id], src, aspect)
}

/**
 * the image elements' picture replaced with the file (Replace image, a placeholder's
 * picker); false after the could-not-import toast (docs/spec/svg-editor.md, Placing)
 */
export async function replaceImageFromFile(ids: string[], file: File): Promise<boolean> {
  try {
    const { src, aspect } = await importImageFile(file)
    editor.setImageSource(ids, src, aspect)
    return true
  } catch (error) {
    errorToast(t('Could not import {name}', { name: file.name }), error)
    return false
  }
}

export async function pickAndFillImage(id: string): Promise<void> {
  const file = await pickImageFile()
  if (file) await replaceImageFromFile([id], file)
}
