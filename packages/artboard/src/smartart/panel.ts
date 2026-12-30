// SPDX-License-Identifier: Apache-2.0
import type { DiagramAction } from '@gladoffice/diagram-core'
import { editor } from '../store/editorStore.svelte'
import { smartArtAction } from './edit'

/** the SmartArt node panel: one action, one undo step, on the diagram element `id` is or is in */
export function editSmartArt(id: string, action: DiagramAction): void {
  let next: string | undefined
  editor.mapDocument((d) => {
    next = smartArtAction(d.pages[editor.pageIndex]!, id, action)
  })
  if (next) editor.select([next])
}
