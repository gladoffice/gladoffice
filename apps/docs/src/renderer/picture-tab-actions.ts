// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { RibbonFormatState } from './components/ribbon-format-state'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { imageSizeOf } from '@gladoffice/docs-core/editor/image-actions'
import { selectedPicture } from '@gladoffice/docs-core/editor/run-picture'
import {
  alignRunPicture,
  runPictureAlignment,
} from '@gladoffice/docs-core/editor/extensions/run-picture-move'
import { capturePictureTarget } from '../web-svelte/picture-edit-target'
import { twipsToPx } from './units'
import { WRAP_OPTIONS } from './wrap-options'

export const PICTURE_TWIPS_MIN = 14
export const PICTURE_TWIPS_MAX = 31680
export const clampPictureTwips = (twips: number) =>
  Math.min(PICTURE_TWIPS_MAX, Math.max(PICTURE_TWIPS_MIN, twips))
export type PictureTarget = ReturnType<typeof capturePictureTarget>
export interface PictureTabProps {
  mainEditor: Editor
  formatState: Pick<
    RibbonFormatState,
    | 'imageSelected'
    | 'imageKey'
    | 'imageDataUrl'
    | 'imageWidthPx'
    | 'imageHeightPx'
    | 'imageWrap'
    | 'imageAlign'
    | 'imageFlipH'
    | 'imageFlipV'
    | 'imageModel3d'
  >
  canEdit: boolean
  documentKey?: unknown
  sectionContentWidthPx: number
  onOpenPictureDialog(kind: 'crop' | 'cutout'): void
  onReplacePicture(): void | Promise<void>
  /** a 3D picture's commands (docs/spec/docs-model3d.md, Editor); `edit` only with linked tabs */
  onModel3d?(command: Model3dCommand): void
  canEditModel3dInTab?: boolean
  /**
   * the 3D switch (docs/spec/scene3d.md, Feature switch), `FEATURE_3D` when not given:
   * without it a 3D picture still turns, but Replace model and Edit in 3D editor are hidden
   */
  with3d?: boolean
}

/** what the Picture tab's 3D model group asks for */
export type Model3dCommand =
  'turn' | 'replace' | 'edit' | 'reset' | 'front' | 'left' | 'top' | 'threeQuarter'

/** A field or menu retains its opening target; each immediate command captures afresh. */
export function createPictureTabActions(context: () => PictureTabProps) {
  let disposed = false
  // a text box or header editor in use holds the selected picture (docs-picture-tab-ui.md)
  const editing = () => getActiveSubEditor() ?? context().mainEditor
  function capture() {
    const initial = context()
    const owner = initial.mainEditor
    const documentKey = initial.documentKey
    return capturePictureTarget(owner, {
      currentEditor: () => context().mainEditor,
      canEdit: () => {
        const current = context()
        return (
          !disposed &&
          !owner.isDestroyed &&
          current.canEdit &&
          current.documentKey === documentKey &&
          current.formatState.imageSelected &&
          editing().state.selection.from === current.formatState.imageKey
        )
      },
    })
  }
  function attributes(target: PictureTarget) {
    return target.canApply() ? (selectedPicture(target.editor.state)?.attrs ?? null) : null
  }
  return {
    capture,
    canEdit() {
      return !disposed && !context().mainEditor.isDestroyed && capture().canApply()
    },
    /** Remove Background, Crop and Replace Picture write new picture bytes */
    canReplace() {
      const target = capture()
      return target.canApply() && target.newBytes
    },
    dispose() {
      disposed = true
    },
    rotate(delta: number) {
      if (!Number.isFinite(delta)) return false
      const target = capture()
      const attrs = attributes(target)
      if (!attrs) return false
      const next = ((((Number(attrs.imageRotDeg) || 0) + delta) % 360) + 360) % 360
      return target.update({ imageRotDeg: next || null })
    },
    flip(axis: 'h' | 'v') {
      const target = capture()
      const attrs = attributes(target)
      if (!attrs) return false
      const key = axis === 'h' ? 'imageFlipH' : 'imageFlipV'
      return target.update({ [key]: !attrs[key] })
    },
    // a block picture's paragraph alignment, or a floating run picture's place in its
    // paragraph (docs-picture-tab-ui.md)
    canAlign() {
      const node = selectedPicture(editing().state)?.node
      return node?.type.name === 'docProtected' || !!node?.attrs.wrap
    },
    alignment(): string {
      const editor = editing()
      return selectedPicture(editor.state)?.node.attrs.wrap
        ? (runPictureAlignment(editor.view) ?? '')
        : (context().formatState.imageAlign ?? 'left')
    },
    align(value: 'left' | 'center' | 'right') {
      if (!this.canAlign()) return false
      const target = capture()
      if (selectedPicture(target.editor.state)?.node.type.name === 'docInlineImage')
        return target.canApply() && alignRunPicture(target.editor.view, value)
      return target.update({ imageAlign: value === 'left' ? null : value })
    },
    wrap(value: string, target = capture()) {
      if (!WRAP_OPTIONS.some((option) => (option.value ?? '') === value)) return false
      return target.update({ imageWrap: value || null })
    },
    size(dim: 'w' | 'h', twips: number, locked: boolean, target = capture()) {
      const attrs = attributes(target)
      const width = Number(attrs?.imageWidthPx)
      const height = Number(attrs?.imageHeightPx)
      if (
        !attrs ||
        !Number.isFinite(twips) ||
        twips <= 0 ||
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0
      )
        return false
      const px = twipsToPx(clampPictureTwips(twips))
      const side = Math.max(1, Math.round(px))
      return target.update(
        dim === 'w'
          ? {
              imageWidthPx: side,
              imageHeightPx: locked ? Math.max(1, Math.round((px * height) / width)) : height,
            }
          : {
              imageWidthPx: locked ? Math.max(1, Math.round((px * width) / height)) : width,
              imageHeightPx: side,
            },
      )
    },
    async reset() {
      if (disposed || context().mainEditor.isDestroyed) return false
      const target = capture()
      const width = context().sectionContentWidthPx
      if (!target.canApply() || !target.dataUrl || !Number.isFinite(width) || width <= 0)
        return false
      try {
        const natural = await imageSizeOf(target.dataUrl)
        if (
          !target.canApply() ||
          context().sectionContentWidthPx !== width ||
          !Number.isFinite(natural.width) ||
          !Number.isFinite(natural.height) ||
          natural.width <= 0 ||
          natural.height <= 0
        )
          return false
        const scale = Math.min(1, width / natural.width)
        return target.update({
          imageWidthPx: Math.max(1, Math.round(natural.width * scale)),
          imageHeightPx: Math.max(1, Math.round(natural.height * scale)),
        })
      } catch {
        return false
      }
    },
  }
}
