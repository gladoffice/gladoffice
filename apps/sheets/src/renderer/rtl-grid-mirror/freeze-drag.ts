// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Dragging the freeze bars on an RTL sheet, and the freeze controller members the mirror uses (rtl-grid-mirror.ts). */
import {
  type Nullable,
  type Workbook,
  type ICommandService,
  createInterceptorKey,
} from '@univerjs/core'
import {
  type SpreadsheetSkeleton,
  type Scene,
  type Viewport,
  type Rect,
  SHEET_VIEWPORT_KEY,
  CURSOR_TYPE,
} from '@univerjs/engine-render'
import { SetFrozenCommand } from '@univerjs/sheets'
import { HeaderFreezeRenderController, getCoordByOffset } from '@univerjs/sheets-ui'
import type { ScrollManagerLike, CornerPlaceholderLike, FreezeLike } from '../rtl-grid-mirror-types'
import { rtlScenes, isRtlSkeleton } from '../rtl-grid-mirror'

/**
 * Number of frozen columns after dropping the column divider at `column`.
 * Univer derives it from the scroll state's start column (the first visible
 * scrollable column minus the old split); on an RTL sheet that state column
 * is the visually-left (highest) index, so use the LOWEST visible column of
 * the scrollable pane as the anchor instead. Drops inside the frozen band
 * anchor at the first frozen column, as in LTR.
 */
export function rtlFreezeXSplit(params: {
  column: number
  lowestVisibleColumn: number
  oldFreeze: { startColumn: number; xSplit: number }
  droppedInFrozenBand: boolean
}): number {
  const { column, lowestVisibleColumn, oldFreeze, droppedInFrozenBand } = params
  const anchor = droppedInFrozenBand
    ? oldFreeze.startColumn - oldFreeze.xSplit
    : lowestVisibleColumn - oldFreeze.xSplit
  return Math.max(0, column - anchor)
}

const FREEZE_BAR_SIZE = 2
/** The HeaderFreezeRenderController members used here (private in Univer's types). */
export interface FreezeControllerLike {
  _sheetSkeletonManagerService?: {
    getCurrentParam(): Nullable<{ skeleton?: SpreadsheetSkeleton | undefined }>
  }
  _scrollManagerService?: ScrollManagerLike
  _context: {
    scene: Scene
    unit: Workbook
    components?: Map<string, CornerPlaceholderLike>
  }
  _commandService: ICommandService
  interceptor: {
    fetchThroughInterceptors(
      key: typeof FREEZE_PERMISSION_KEY,
    ): (value: boolean, context: null) => Nullable<boolean>
  }
  _freezeActiveColor: string
  _freezeNormalHeaderColor: string
  _freezeNormalMainColor: string
  _changeToOffsetX: number
  _changeToColumn: number
  _changeToRow: number
  _activeViewport: Nullable<Viewport>
  _columnFreezeHeaderRect?: Nullable<{ translate(x: number): unknown }>
  _columnFreezeMainRect?: Nullable<{ translate(x: number): unknown }>
  _scenePointerMoveSub?: unknown
  _scenePointerUpSub?: unknown
  _getFreeze(): Nullable<FreezeLike>
  _getPositionByIndex(row: number, column: number): Nullable<{ endX: number }>
  _getSheetObject(): Nullable<{ scene: Scene }>
  _getActiveViewport(evt: unknown): Nullable<Viewport>
  _clearObserverEvent(): void
  _createFreeze(freezeDirectionType?: number, freezeConfig?: FreezeLike): unknown
  _freezeDown(evt: unknown, headerRect: Rect, mainRect: Rect, freezeDirectionType?: number): unknown
  _updateViewport(
    row?: number,
    column?: number,
    ySplit?: number,
    xSplit?: number,
    resetScroll?: number,
  ): void
}

const FREEZE_PERMISSION_KEY = createInterceptorKey('freezePermissionCheck')
const FROZEN_SIDE_VIEWPORTS: string[] = [
  SHEET_VIEWPORT_KEY.VIEW_LEFT_TOP,
  SHEET_VIEWPORT_KEY.VIEW_MAIN_LEFT_TOP,
  SHEET_VIEWPORT_KEY.VIEW_MAIN_LEFT,
  SHEET_VIEWPORT_KEY.VIEW_COLUMN_LEFT,
]

/**
 * Dragging the column freeze divider. The stock pointer handlers snap the
 * preview bar to the hovered column's LTR left edge, clamp it against an LTR
 * "last visible column" and derive the split from the LTR scroll state. Let
 * the stock `_freezeDown` do its permission/cursor setup, then swap its
 * move/up subscriptions for mirrored ones: the bar snaps to the hovered
 * column's mirrored END edge (the frozen band sits to its right) and the
 * split anchors at the lowest visible column. Row-divider drags are untouched.
 */
export function patchFreezeDrag(): void {
  const proto = HeaderFreezeRenderController.prototype as unknown as FreezeControllerLike
  const origDown = proto._freezeDown
  proto._freezeDown = function (
    evt: unknown,
    headerRect: Rect,
    mainRect: Rect,
    freezeDirectionType = 0,
  ) {
    const skeleton = this._sheetSkeletonManagerService?.getCurrentParam?.()?.skeleton
    const scene = this._getSheetObject?.()?.scene
    const rtl =
      freezeDirectionType === 1 && !!scene && rtlScenes.has(scene) && isRtlSkeleton(skeleton)
    const before = this._scenePointerMoveSub
    const result = origDown.call(this, evt, headerRect, mainRect, freezeDirectionType)
    // Stock bailed out (permission / no skeleton) without subscribing.
    if (!rtl || !this._scenePointerMoveSub || this._scenePointerMoveSub === before) return result
    this._clearObserverEvent()
    const barSize = FREEZE_BAR_SIZE / Math.max(scene.scaleX, scene.scaleY)
    const columnCount = skeleton!.columnWidthAccumulation.length
    this._scenePointerMoveSub = scene.onPointerMove$.subscribeEvent((moveEvt) => {
      if (!this.interceptor.fetchThroughInterceptors(FREEZE_PERMISSION_KEY)(true, null))
        return false
      const activeViewport = this._getActiveViewport(moveEvt)
      const { row, column: hovered } = getCoordByOffset(
        moveEvt.offsetX,
        moveEvt.offsetY,
        scene,
        skeleton!,
        activeViewport || undefined,
        true,
      )
      scene.setCursor(CURSOR_TYPE.GRABBING)
      const column = Math.max(0, Math.min(hovered, columnCount - 1))
      // Mirrored coords: the divider between column-1 (right) and column
      // (left) is the hovered column's mirrored end edge.
      const boundary = this._getPositionByIndex(Math.max(0, row), column)?.endX
      if (typeof boundary === 'number' && Number.isFinite(boundary)) {
        headerRect
          .transformByState({ left: boundary - barSize / 2 })
          ?.setProps({ fill: this._freezeActiveColor })
        mainRect
          .transformByState({ left: boundary - barSize / 2 })
          ?.setProps({ fill: this._freezeNormalHeaderColor })
        this._changeToOffsetX = boundary
      }
      this._changeToColumn = column
      this._activeViewport = activeViewport
    })
    this._scenePointerUpSub = scene.onPointerUp$.subscribeEvent(() => {
      scene.resetCursor()
      scene.enableObjectsEvent()
      this._clearObserverEvent()
      const cancelled = this._changeToColumn === 0 || this._changeToColumn === -1
      headerRect?.setProps({ fill: this._freezeNormalHeaderColor })
      mainRect?.setProps({
        fill: cancelled ? this._freezeNormalMainColor : this._freezeNormalHeaderColor,
      })
      if (cancelled) {
        // Stock ghost-bar spot (kept out of sight on RTL sheets, see patchFreezeBars).
        const ghostLeft = skeleton!.rowHeaderWidthAndMarginLeft - barSize
        headerRect?.transformByState({ left: ghostLeft })
        mainRect?.transformByState({ left: ghostLeft })
      }
      const workbook = this._context.unit
      const worksheet = workbook.getActiveSheet()
      const oldFreeze = worksheet?.getConfig?.()?.freeze
      if (!worksheet || !oldFreeze) return
      const viewportKey = this._activeViewport?.viewportKey
      const visible = skeleton!.getRangeByViewBound(
        scene.getViewport(SHEET_VIEWPORT_KEY.VIEW_MAIN)?.calcViewportInfo?.().viewBound,
      )
      const xSplit = rtlFreezeXSplit({
        column: this._changeToColumn,
        lowestVisibleColumn: visible?.startColumn ?? 0,
        oldFreeze,
        droppedInFrozenBand: !viewportKey || FROZEN_SIDE_VIEWPORTS.includes(viewportKey),
      })
      const ySplit = oldFreeze.ySplit || 0
      this._commandService.executeCommand(SetFrozenCommand.id, {
        startRow: ySplit === 0 ? -1 : this._changeToRow,
        startColumn: xSplit === 0 ? -1 : this._changeToColumn,
        ySplit,
        xSplit,
        unitId: workbook.getUnitId(),
        subUnitId: worksheet.getSheetId(),
      })
    })
    return result
  }
}
