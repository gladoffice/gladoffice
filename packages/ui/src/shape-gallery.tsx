// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding; shapeClipCss moved to shape-clip.ts
// so React-free code can import it without this JSX module; the gallery data and preview
// paths moved to shape-library.ts (re-exported here).
import { shapePreviewBox, shapePreviewPath } from './shape-library'

export {
  SHAPE_GALLERY_GROUPS,
  shapePreviewBox,
  shapePreviewPath,
  type ShapeGalleryGroup,
  type ShapeGalleryShape,
} from './shape-library'

/** Gallery cell: outline rendering of the preset geometry (matches the inserted shape). */
export function ShapePreview({ prst, size = 18 }: { prst: string; size?: number }) {
  const { w, h } = shapePreviewBox(prst, size)
  const d = shapePreviewPath(prst, w, h)
  return (
    <svg
      width={size}
      height={size}
      viewBox={`-1 ${-1 - (size - h) / 2} ${size + 2} ${size + 2}`}
      aria-hidden
    >
      {d ? (
        <path d={d} fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinejoin="round" />
      ) : null}
    </svg>
  )
}

export { shapeClipCss } from './shape-clip'
