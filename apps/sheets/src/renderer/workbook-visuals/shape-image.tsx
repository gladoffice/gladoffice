// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { useId, useState, useEffect } from 'react'
import { mediaDataUrl } from '../media-data-url'
import { remotePicturePlaceholder } from '../remote-image'
import { shapePreviewPath } from '@gladoffice/ui'
import { t } from '../i18n/locale'
import { oleCaption, oleFrameStyle, oleRenderKind } from '../ole-visual'
import type { WorkbookVisualObject } from '../../shared/desktop-api'
import { shapeTextOverflowClass, shapeTextScaleStyle } from '../shape-text-scale'
import {
  shapeParagraphMarkers,
  shapeParagraphIndentStyle,
  shapeBulletWidth,
} from '../shape-text-bullets'
import { EMU_PER_PIXEL } from '../visual-state'
import { type VisualHost, shapeRunStyle } from './install'
import type { ShapeFrame } from './editable-frame'
import { ChartContextMenu } from './chart-visual'

/// prstDash → dash/gap units in multiples of the line width (DrawingML's
/// preset patterns); "solid" and unknown values fall through to a solid
/// stroke.
const LINE_DASH_PATTERNS: Record<string, readonly number[]> = {
  dash: [4, 3],
  dashDot: [4, 3, 1, 3],
  dot: [1, 3],
  lgDash: [8, 3],
  lgDashDot: [8, 3, 1, 3],
  lgDashDotDot: [8, 3, 1, 3, 1, 3],
  sysDash: [3, 1],
  sysDashDot: [3, 1, 1, 1],
  sysDashDotDot: [3, 1, 1, 1, 1, 1],
  sysDot: [1, 1],
}

/// DrawingML gradient angle (degrees clockwise, 0 = left-to-right) to SVG
/// linearGradient endpoints in objectBoundingBox units. The bounding-box
/// stretch matches lin@scaled gradients closely enough for cell-anchored
/// shapes.
function gradientEndpoints(angle: number): { x1: number; y1: number; x2: number; y2: number } {
  const radians = (angle * Math.PI) / 180
  const dx = Math.cos(radians) / 2
  const dy = Math.sin(radians) / 2
  const round = (value: number): number => Math.round(value * 1000) / 1000
  return { x1: round(0.5 - dx), y1: round(0.5 - dy), x2: round(0.5 + dx), y2: round(0.5 + dy) }
}

export function ShapeVisual({
  file,
  visual,
  frame,
}: {
  readonly file?: VisualHost | undefined
  readonly visual: WorkbookVisualObject
  readonly frame?: ShapeFrame | undefined
}): React.JSX.Element {
  // useId's delimiters (":"/"«») are hostile to url(#…) parsing.
  const shapeId = useId().replace(/[^A-Za-z0-9]/g, '')
  const gradientId = `shape-fill-${shapeId}`
  const clipId = `shape-clip-${shapeId}`
  // a:blipFill: the image paints clipped to the geometry, under the stroke.
  const { url: fillImage } = useWorkbookMediaUrl(
    visual.fillMediaPath && file ? file.sessionId : undefined,
    visual.id,
  )
  const type = visual.shapeType ?? ''
  const gradient = visual.fillGradient
  const customPath = visual.customPath
  // "none" is an explicit <a:noFill/> — transparent, not the default tint.
  // Custom geometry never gets the default tint either: a custGeom without
  // an explicit fill is stroke-only artwork, not an inserted preset.
  const fill = gradient
    ? `url(#${gradientId})`
    : visual.fillColor === 'none'
      ? 'transparent'
      : (visual.fillColor ?? (customPath ? 'transparent' : '#DDEBF7'))
  // A rotated shape's anchor stores its rotated bounds (Excel writes the
  // quadrant-swapped snap rect, LibreOffice the AABB) while xfrm ext keeps
  // the true unrotated frame; both center the anchor on the shape center.
  // Restore the ext-sized box around that center, then rotate it. Without
  // ext, fall back to swapping the anchor box inside the swap quadrants.
  const rotation = (((visual.rotation ?? 0) % 360) + 360) % 360
  const trueFrame =
    rotation !== 0 && frame && visual.frameWidth && visual.frameHeight
      ? { width: visual.frameWidth / EMU_PER_PIXEL, height: visual.frameHeight / EMU_PER_PIXEL }
      : undefined
  const swapFallback =
    rotation !== 0 &&
    !trueFrame &&
    ((rotation >= 45 && rotation < 135) || (rotation >= 225 && rotation < 315))
  // Preset geometry is aspect-dependent (snips/rounds scale with the short
  // side); use the real frame proportions when the install-time layout is
  // known instead of a stretched 100×100 square.
  const boxWidth = trueFrame
    ? Math.max(1, trueFrame.width)
    : frame
      ? Math.max(1, swapFallback ? frame.height : frame.width)
      : 100
  const boxHeight = trueFrame
    ? Math.max(1, trueFrame.height)
    : frame
      ? Math.max(1, swapFallback ? frame.width : frame.height)
      : 100
  // An unflipped OOXML line runs top-left → bottom-right; flips mirror the
  // endpoints (the gallery preview draws ascending, which is the flipV form).
  const isStraightLine = type === 'line' || type === 'straightConnector1'
  const lineX0 = visual.flipH ? boxWidth : 0
  const lineY0 = visual.flipV ? boxHeight : 0
  // Same geometry source as the gallery previews (and the other apps'
  // renderers), so every insertable preset draws its real silhouette.
  // custGeom paths keep their own coordinate space and scale into the box.
  const d = customPath
    ? customPath.d
    : isStraightLine
      ? `M ${lineX0} ${lineY0} L ${boxWidth - lineX0} ${boxHeight - lineY0}`
      : shapePreviewPath(type, boxWidth, boxHeight)
  if (!d) {
    // Unsupported geometry: never leak the internal shape name (Excel shows
    // no frame at all) — an empty frame only when the shape carries text.
    if (!visual.text) return <div aria-hidden="true" />
    return (
      <div className="xlsx-shape">
        <span>{visual.text}</span>
      </div>
    )
  }
  const stroke = visual.lineColor === 'none' ? 'transparent' : (visual.lineColor ?? '#00000022')
  // Session text edits overwrite `text` but not `paragraphs`; a mismatch
  // means the flat text is the newer truth.
  const paragraphs =
    visual.paragraphs &&
    visual.paragraphs
      .map((paragraph) => paragraph.runs.map((run) => run.text).join(''))
      .join('\n') === (visual.text ?? '')
      ? visual.paragraphs
      : undefined
  const markers = paragraphs ? shapeParagraphMarkers(paragraphs) : []
  const overflowClass = shapeTextOverflowClass(visual.textVertOverflow, visual.textHorzOverflow)
  const transforms: string[] = []
  if (visual.rotation) transforms.push(`rotate(${visual.rotation}deg)`)
  if (!isStraightLine && (visual.flipH || visual.flipV)) {
    transforms.push(`scale(${visual.flipH ? -1 : 1}, ${visual.flipV ? -1 : 1})`)
  }
  const strokeWidth = visual.lineWidth ?? 1
  let dashPattern = visual.lineDash ? LINE_DASH_PATTERNS[visual.lineDash] : undefined
  // Round-capped dot patterns render as true circles via zero-length dashes:
  // the stretched viewBox distorts dash lengths but not the cap circle.
  if (dashPattern && visual.lineCap === 'rnd' && dashPattern[0] === 1 && dashPattern.length === 2) {
    dashPattern = [0, dashPattern[1]! + 1]
  }
  const content = (
    <>
      <svg viewBox={`0 0 ${boxWidth} ${boxHeight}`} preserveAspectRatio="none" aria-hidden="true">
        {gradient && !isStraightLine && (
          <defs>
            <linearGradient id={gradientId} {...gradientEndpoints(gradient.angle)}>
              {gradient.stops.map((stop, index) => (
                <stop key={index} offset={stop.position} stopColor={stop.color} />
              ))}
            </linearGradient>
          </defs>
        )}
        {customPath?.fillD && (
          // Mixed custGeom: fill only the fillable subpaths; the stroke pass
          // below covers every subpath with a transparent fill.
          <path
            d={customPath.fillD}
            fill={fill}
            stroke="none"
            transform={`scale(${boxWidth / customPath.width}, ${boxHeight / customPath.height})`}
          />
        )}
        {fillImage && !isStraightLine && (
          <>
            <clipPath id={clipId}>
              <path
                d={d}
                {...(customPath
                  ? {
                      transform: `scale(${boxWidth / customPath.width}, ${boxHeight / customPath.height})`,
                    }
                  : {})}
              />
            </clipPath>
            <image
              href={fillImage}
              x={0}
              y={0}
              width={boxWidth}
              height={boxHeight}
              preserveAspectRatio="none"
              clipPath={`url(#${clipId})`}
              {...(visual.opacity !== undefined && visual.opacity < 1
                ? { opacity: visual.opacity }
                : {})}
            />
          </>
        )}
        <path
          d={d}
          fill={
            isStraightLine || customPath?.strokeOnly || customPath?.fillD || fillImage
              ? 'transparent'
              : fill
          }
          {...(customPath
            ? {
                transform: `scale(${boxWidth / customPath.width}, ${boxHeight / customPath.height})`,
              }
            : {})}
          stroke={stroke}
          strokeWidth={strokeWidth}
          {...(dashPattern
            ? { strokeDasharray: dashPattern.map((unit) => unit * strokeWidth).join(' ') }
            : {})}
          {...(visual.lineCap === 'rnd'
            ? { strokeLinecap: 'round' as const }
            : visual.lineCap === 'sq'
              ? { strokeLinecap: 'square' as const }
              : {})}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {paragraphs ? (
        <span
          className={`shape-text shape-text-rich shape-anchor-${visual.textAnchor ?? 'ctr'}${overflowClass}`}
          style={visual.textColor ? { color: visual.textColor } : undefined}
        >
          {paragraphs.map((paragraph, index) => (
            <span
              key={index}
              className="shape-paragraph"
              style={{
                textAlign:
                  paragraph.align === 'ctr'
                    ? 'center'
                    : paragraph.align === 'r'
                      ? 'right'
                      : paragraph.align === 'just'
                        ? 'justify'
                        : 'left',
                ...shapeParagraphIndentStyle(paragraph),
              }}
            >
              {markers[index] !== undefined && (
                <span
                  className="shape-bullet"
                  style={{
                    ...shapeRunStyle(paragraph.runs[0], false),
                    ...(shapeBulletWidth(paragraph) ? { width: shapeBulletWidth(paragraph) } : {}),
                  }}
                >
                  {shapeBulletWidth(paragraph) ? markers[index] : `${markers[index]}\u00a0`}
                </span>
              )}
              {paragraph.runs.length === 0
                ? '\u00a0'
                : paragraph.runs.map((run, runIndex) => (
                    <span key={runIndex} style={shapeRunStyle(run, true)}>
                      {run.text}
                    </span>
                  ))}
            </span>
          ))}
        </span>
      ) : (
        visual.text && (
          <span
            className={`shape-text${overflowClass}`}
            style={visual.textColor ? { color: visual.textColor } : undefined}
          >
            {visual.text}
          </span>
        )
      )}
    </>
  )
  if (trueFrame || swapFallback) {
    // cq units keep the inner box proportional to the float container so it
    // tracks zoom and live resizes.
    const size =
      trueFrame && frame
        ? {
            width: `${(trueFrame.width / frame.width) * 100}cqw`,
            height: `${(trueFrame.height / frame.height) * 100}cqh`,
          }
        : { width: '100cqh', height: '100cqw' }
    return (
      <div
        className="xlsx-shape-drawn xlsx-shape-rotated"
        style={shapeTextScaleStyle(frame?.width)}
      >
        <div
          className="xlsx-shape-rotated-inner"
          style={{ ...size, transform: ['translate(-50%, -50%)', ...transforms].join(' ') }}
        >
          {content}
        </div>
      </div>
    )
  }
  return (
    <div
      className="xlsx-shape-drawn"
      style={{
        ...shapeTextScaleStyle(frame?.width),
        ...(transforms.length ? { transform: transforms.join(' ') } : {}),
      }}
    >
      {content}
    </div>
  )
}

/// Lazily fetches a visual's media bytes as a data URL (metafiles rasterize
/// to PNG first). Pass an undefined sessionId to skip fetching.
export function useWorkbookMediaUrl(
  sessionId: string | undefined,
  visualId: string,
): { url: string | null; unavailable: boolean } {
  const [url, setUrl] = useState<string | null>(null)
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    if (sessionId === undefined) return
    let isCurrent = true
    void window.desktopApi
      .readWorkbookMedia({ sessionId, visualId })
      .then(async (media) => {
        const next = await mediaDataUrl(media)
        if (!isCurrent) return
        if (next) setUrl(next)
        else setUnavailable(true)
      })
      .catch((reason: unknown) => {
        // Unsupported or unreadable media degrades to an empty frame; the
        // grid must never show the failure text.
        console.warn(`workbook media unavailable (${visualId})`, reason)
        if (isCurrent) setUnavailable(true)
      })
    return () => {
      isCurrent = false
    }
  }, [sessionId, visualId])

  return { url, unavailable }
}

export function ImageVisual({
  file,
  visual,
  onRemoveBackground,
  onEditPicture,
  onEditPictureInTab,
  onPlaceInCell,
}: {
  readonly file: VisualHost
  readonly visual: WorkbookVisualObject
  readonly onRemoveBackground?: (src: string) => void
  readonly onEditPicture?: (src: string) => void
  readonly onEditPictureInTab?: (src: string) => void
  readonly onPlaceInCell?: (src: string) => void
}): React.JSX.Element {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  // External drawing relationships have no package media. Keep their XML in the
  // file, and render the same local placeholder as IMAGE().
  const linked = !visual.mediaPath && !visual.mediaDataUrl
  const { url, unavailable } = useWorkbookMediaUrl(
    linked || visual.mediaDataUrl ? undefined : file.sessionId,
    visual.id,
  )
  const source = visual.mediaDataUrl ?? url
  const openMenu = (event: React.MouseEvent) => {
    if (!source || !onRemoveBackground) return
    event.preventDefault()
    event.stopPropagation()
    setMenu({ x: event.clientX, y: event.clientY })
  }
  const contextMenu =
    menu && source && onRemoveBackground ? (
      <ChartContextMenu
        x={menu.x}
        y={menu.y}
        onClose={() => setMenu(null)}
        items={[
          { label: t('appRemoveBackground'), action: () => onRemoveBackground(source) },
          ...(onEditPicture
            ? [{ label: t('appEditPicture'), action: () => onEditPicture(source) }]
            : []),
          ...(onEditPictureInTab
            ? [{ label: t('appEditPictureInTab'), action: () => onEditPictureInTab(source) }]
            : []),
          ...(onPlaceInCell
            ? [{ label: t('appPlaceInCell'), action: () => onPlaceInCell(source) }]
            : []),
        ]}
      />
    ) : null

  if (linked) {
    const note = t('appRemotePictureNotLoaded')
    return <img className="xlsx-image" src={remotePicturePlaceholder(note)} alt={note} />
  }
  if (unavailable) return <div className="xlsx-visual-unavailable" />
  if (!source) return <div className="xlsx-visual-loading">{t('appImageLoading')}</div>
  const opacity =
    visual.opacity !== undefined && visual.opacity < 1 ? { opacity: visual.opacity } : undefined
  const crop = visual.crop
  // a:srcRect: stretch the source so the cropped window fills the frame
  // (Excel fits the remaining region exactly, no letterboxing).
  const visibleWidth = crop ? 1 - crop.left - crop.right : 1
  const visibleHeight = crop ? 1 - crop.top - crop.bottom : 1
  if (crop && visibleWidth > 0 && visibleHeight > 0) {
    return (
      <>
        <span className="xlsx-image-crop">
          <img
            src={source}
            onContextMenu={openMenu}
            alt={visual.name ?? t('appWorkbookImageAlt')}
            style={{
              width: `${100 / visibleWidth}%`,
              height: `${100 / visibleHeight}%`,
              left: `${(-100 * crop.left) / visibleWidth}%`,
              top: `${(-100 * crop.top) / visibleHeight}%`,
              ...opacity,
            }}
          />
        </span>
        {contextMenu}
      </>
    )
  }
  return (
    <>
      <img
        className="xlsx-image"
        src={source}
        onContextMenu={openMenu}
        alt={visual.name ?? t('appWorkbookImageAlt')}
        // as Excel draws it, also one stretched by an edge
        style={{ objectFit: 'fill', ...opacity }}
      />
      {contextMenu}
    </>
  )
}

/// Embedded OLE object: Excel's cached preview picture (EMF/WMF rasterized
/// like any other metafile) at the object's anchor, or — with no preview or
/// an undecodable one — Excel's icon-and-caption box. Always read-only: the
/// object lives in <oleObjects>/xl/embeddings, outside the drawing edit
/// pipeline, so it is never moved, deleted or re-saved as a picture.
export function OleVisual({
  file,
  visual,
}: {
  readonly file: VisualHost
  readonly visual: WorkbookVisualObject
}): React.JSX.Element {
  const { url, unavailable } = useWorkbookMediaUrl(
    visual.mediaPath === undefined ? undefined : file.sessionId,
    visual.id,
  )
  const caption = oleCaption(visual.progId)
  // The legacy VML shape's stroke/fill are document colours (Excel's
  // window/windowText by default): the frame Excel draws around every
  // embedded object and the backdrop that hides the grid behind it.
  const frame = oleFrameStyle(visual)
  if (oleRenderKind(visual, unavailable) === 'preview') {
    if (!url) return <div className="xlsx-visual-loading">{t('appImageLoading')}</div>
    return (
      <div className="xlsx-ole-frame" style={frame}>
        <img className="xlsx-image xlsx-ole-preview" src={url} alt={caption} draggable={false} />
      </div>
    )
  }
  return (
    <div
      className="xlsx-ole-placeholder"
      style={frame}
      role="img"
      aria-label={caption}
      title={caption}
    >
      <svg className="xlsx-ole-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M6 2h8l5 5v15H6z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M14 2v5h5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M9 12h7M9 15h7M9 18h5" stroke="currentColor" strokeWidth="1.5" />
      </svg>
      <span className="xlsx-ole-caption">{caption}</span>
    </div>
  )
}

/// Slicer controls are not rendered; the frame and caption header keep
/// Excel's footprint so the surrounding layout reads the same.
export function SlicerVisual({
  visual,
}: {
  readonly visual: WorkbookVisualObject
}): React.JSX.Element {
  const caption = visual.text ?? visual.name ?? ''
  return (
    <div className="xlsx-slicer-placeholder" role="img" aria-label={caption} title={caption}>
      <div className="xlsx-slicer-caption">{caption}</div>
    </div>
  )
}
