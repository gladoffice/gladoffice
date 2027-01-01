// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Types describing the Univer members the RTL grid mirror patches (moved out of rtl-grid-mirror.ts).
import type { BooleanNumber, Nullable, WrapStrategy } from '@univerjs/core'
import type {
  DocumentSkeleton,
  Scene,
  SpreadsheetSkeleton,
  UniverRenderingContext,
  Viewport,
} from '@univerjs/engine-render'

export type ScrollPos = { viewportScrollX?: number; viewportScrollY?: number }

export interface ScrollStateLike {
  sheetViewStartRow?: number
  sheetViewStartColumn?: number
  offsetX?: number
  offsetY?: number
  viewportScrollX?: number
  viewportScrollY?: number
  scrollX?: number
  scrollY?: number
}

/** The ScrollManagerService members used here (some private in Univer's types). */
export interface ScrollManagerLike {
  getCurrentScrollState(): ScrollStateLike | null | undefined
  setValidScrollStateToCurrSheet(state: ScrollStateLike): void
  validViewportScrollInfo$?: { next?(state: ScrollStateLike): void }
  calcViewportScrollFromRowColOffset(state: ScrollStateLike | null | undefined): Nullable<ScrollPos>
  _sheetSkeletonManagerService?: { getCurrentSkeleton(): Nullable<SpreadsheetSkeleton> }
}

/** Viewport members Univer declares private. */
export interface ViewportPrivateLike {
  _scene: Scene
  _paddingStartX: number
  _paddingEndX: number
  _paddingStartY: number
  _paddingEndY: number
}

/** A Viewport as the prototype patches see it (`this`). */
export interface ViewportProtoLike extends ViewportPrivateLike {
  viewportKey: string
  width: Nullable<number>
  height: Nullable<number>
  viewportScrollX: number
  viewportScrollY: number
  scrollX: number
  scrollY: number
  setMargin(marginLeft: number, marginTop: number): void
  scrollToViewportPos(pos: ScrollPos, isTrigger?: boolean): unknown
  updateScrollVal(pos: ScrollPos): unknown
  _updateScrollByViewportScrollValue(): unknown
}

export interface SkeletonLike {
  worksheet?: { getConfig?(): { rightToLeft?: BooleanNumber } } | null
  columnTotalWidth: number
  columnWidthAccumulation: number[]
  rowHeaderWidthAndMarginLeft: number
  columnHeaderHeightAndMarginTop: number
}

export interface CellCoordLike {
  startX: number
  endX: number
  startY: number
  endY: number
  mergeInfo?: { startX: number; endX: number; startY: number; endY: number }
}

export interface ViewBoundLike {
  left: number
  right: number
  top: number
  bottom: number
}

export interface RenderCtxLike {
  save(): void
  restore(): void
  translate(x: number, y: number): void
  scale(x: number, y: number): void
  fillText?: ((this: RenderCtxLike, text: string, x: number, y: number) => void) | undefined
  rectByPrecision(x: number, y: number, w: number, h: number): void
  clip(): void
}

export interface FreezeLike {
  startRow: number
  startColumn: number
}

export interface CornerPlaceholderLike {
  __rtlViewportFiltered?: boolean
  render(ctx: unknown, vpInfo?: { viewportKey?: string }): unknown
}

export interface RtlMainViewport {
  scene: Scene
  skeleton: SpreadsheetSkeleton
  viewMain: Viewport
  scaleX: number
  /** Scene-unit width of the scrollable pane. */
  paneWidth: number
  /** viewportScrollX range: [minScrollX, maxScrollX] (max = RTL home). */
  minScrollX: number
  maxScrollX: number
}

export interface BorderCacheValue {
  type: string
  style: number
  color?: string
}

/** The Font render context _renderDocuments reads. */
export interface DocsRenderFontCtxLike {
  startX: number
  startY: number
  endX: number
  endY: number
  fontCache?: Nullable<{
    documentSkeleton?: Nullable<DocumentSkeleton>
    vertexAngle?: number
    wrapStrategy?: WrapStrategy
  }>
  spreadsheetSkeleton: SpreadsheetSkeleton
}

/** The private parts of Univer's ScrollBar that place the vertical bar. */
export interface VerticalBarLike {
  _viewport: { scene: object }
  _vThumbMargin: number
  verticalScrollTrack?: Nullable<{ transformByState(state: { left: number }): unknown }>
  verticalThumbRect?: Nullable<{ transformByState(state: { left: number }): unknown }>
  _resizeVertical(): void
}

/** Univer types Font.getDocuments() as any; the members used here. */
export interface DocumentsLike {
  resize(width: number, height: number): unknown
  changeSkeleton(skeleton: DocumentSkeleton): {
    render(ctx: UniverRenderingContext, bounds: { viewBound: ViewBoundLike }): unknown
  }
}
