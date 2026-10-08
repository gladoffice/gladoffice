// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
/** payload type of panel items dragged onto the canvas (shapes, text presets, uploads) */
export const DRAG_MIME = 'application/x-artboard'

/** ondragstart for a panel item: carries `data` to the canvas drop */
export const dragPayload = (data: object) => (e: DragEvent) => {
  e.dataTransfer?.setData(DRAG_MIME, JSON.stringify(data))
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy'
}
