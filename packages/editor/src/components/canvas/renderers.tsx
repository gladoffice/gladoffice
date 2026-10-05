import type React from 'react'
import { createContext, useContext, useEffect, useRef } from 'react'
import type {
  CanvasElement,
  GroupElement,
  ImageElement,
  LineElement,
  Page,
  ShapeElement,
  Shadow,
  TextElement,
} from '../../types'
import { fillToCss, isGradient, gradientSvgCoords, gradientSvgStops } from '../../utils/fills'
import { shapeById } from '../../data/shapes'
import { ensureFont } from '../../fonts/loader'
import { fontAvailability } from '../../fonts/catalog'

/**
 * Pure document renderers. Used identically by the live canvas, page
 * thumbnails, the template gallery, and PNG/PDF export — one source of truth
 * for how a document looks.
 */

export interface RenderBridge {
  /** live canvas syncs measured text height back into the model */
  onTextHeight?: (id: string, height: number) => void
  /** live canvas records an image's natural aspect after load */
  onImageAspect?: (id: string, aspect: number) => void
  /** id of text element currently being edited in place */
  editingTextId?: string | null
  /** registers the contenteditable node for the edit session */
  editableRef?: (node: HTMLDivElement | null) => void
  onTextInput?: (id: string, text: string) => void
}

export const RenderBridgeContext = createContext<RenderBridge>({})

function shadowFilter(shadow?: Shadow): string | undefined {
  if (!shadow) return undefined
  return `drop-shadow(${shadow.x}px ${shadow.y}px ${shadow.blur}px ${shadow.color})`
}

// ───────────────────────────────────────────── text

function textStyles(el: TextElement): React.CSSProperties {
  return {
    fontFamily: `'${el.fontFamily}', sans-serif`,
    fontSize: el.fontSize,
    fontWeight: el.fontWeight,
    fontStyle: el.italic ? 'italic' : 'normal',
    textDecoration:
      [el.underline ? 'underline' : '', el.strike ? 'line-through' : ''].join(' ').trim() || 'none',
    textAlign: el.align,
    lineHeight: el.lineHeight,
    letterSpacing: `${el.letterSpacing}em`,
    color: el.color,
    textTransform: el.textTransform ?? 'none',
    backgroundColor: el.backgroundColor || undefined,
    textShadow: el.shadow
      ? `${el.shadow.x}px ${el.shadow.y}px ${el.shadow.blur}px ${el.shadow.color}`
      : undefined,
    WebkitTextStroke:
      el.strokeWidth && el.strokeColor ? `${el.strokeWidth}px ${el.strokeColor}` : undefined,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    width: '100%',
  }
}

function TextBody({ el }: { el: TextElement }) {
  const bridge = useContext(RenderBridgeContext)
  const ref = useRef<HTMLDivElement>(null)
  const editing = bridge.editingTextId === el.id

  useEffect(() => {
    ensureFont(el.fontFamily, fontAvailability(el.fontFamily))
  }, [el.fontFamily])

  // Keep the model height in sync with rendered content (auto-height boxes).
  useEffect(() => {
    if (!bridge.onTextHeight || editing) return
    const node = ref.current
    if (!node || el.autoHeight === false) return
    const sync = () => {
      const h = node.getBoundingClientRect().height / zoomCompensation(node)
      if (Math.abs(h - el.height) > 0.5) bridge.onTextHeight!(el.id, h)
    }
    sync()
    // re-measure when webfont arrives
    document.fonts?.ready.then(sync).catch(() => undefined)
    const ro = new ResizeObserver(sync)
    ro.observe(node)
    return () => ro.disconnect()
  })

  if (editing) {
    return <EditableText el={el} />
  }

  const list = el.listStyle && el.listStyle !== 'none' ? el.listStyle : null
  if (list) {
    let n = 0
    return (
      <div ref={ref} style={textStyles(el)}>
        {el.text.split('\n').map((line, i) => {
          // blank lines separate items without consuming a number
          const blank = !line.trim()
          if (!blank) n++
          return (
            <div key={i} style={{ display: 'flex' }}>
              <span style={{ width: LIST_INDENT, flexShrink: 0, textAlign: 'left' }}>
                {blank ? '' : list === 'bullet' ? '•' : `${n}.`}
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>{line || ' '}</span>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div ref={ref} style={textStyles(el)}>
      {el.text || ' '}
    </div>
  )
}

/** marker column width for bulleted / numbered text */
const LIST_INDENT = '1.4em'

/**
 * Uncontrolled while editing: we set the text once on mount and let the DOM
 * own it afterwards (React children would reset the caret on every input).
 */
function EditableText({ el }: { el: TextElement }) {
  const bridge = useContext(RenderBridgeContext)
  const nodeRef = useRef<HTMLDivElement | null>(null)
  const initialText = useRef(el.text)

  return (
    <div
      ref={(node) => {
        if (node && node !== nodeRef.current) {
          nodeRef.current = node
          node.innerText = initialText.current
          bridge.editableRef?.(node)
          // enter like Canva: everything selected, ready to retype
          requestAnimationFrame(() => {
            node.focus()
            const range = document.createRange()
            range.selectNodeContents(node)
            const sel = window.getSelection()
            sel?.removeAllRanges()
            sel?.addRange(range)
          })
        }
      }}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      style={{
        ...textStyles(el),
        outline: 'none',
        cursor: 'text',
        minHeight: '1em',
        // keep list text where it sits once the markers come back
        paddingLeft: el.listStyle && el.listStyle !== 'none' ? LIST_INDENT : undefined,
      }}
      onInput={(e) => bridge.onTextInput?.(el.id, (e.target as HTMLDivElement).innerText)}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        // keep canvas shortcuts (delete, ctrl+d…) out of the edit session —
        // except Escape, which must reach the editor to end the session
        if (e.key !== 'Escape') e.stopPropagation()
      }}
    />
  )
}

/** measured rect is in screen px; divide out the page zoom (CSS transform scale) */
function zoomCompensation(node: HTMLElement): number {
  const page = node.closest('[data-oab-page]') as HTMLElement | null
  if (!page) return 1
  const scale = page.getBoundingClientRect().width / page.offsetWidth
  return scale || 1
}

// ───────────────────────────────────────────── image

function filterCss(el: ImageElement): string | undefined {
  const f = el.filters
  const parts: string[] = []
  if (f.brightness !== 100) parts.push(`brightness(${f.brightness}%)`)
  if (f.contrast !== 100) parts.push(`contrast(${f.contrast}%)`)
  if (f.saturate !== 100) parts.push(`saturate(${f.saturate}%)`)
  if (f.blur > 0) parts.push(`blur(${f.blur}px)`)
  if (f.grayscale > 0) parts.push(`grayscale(${f.grayscale}%)`)
  if (f.sepia > 0) parts.push(`sepia(${f.sepia}%)`)
  if (f.hueRotate !== 0) parts.push(`hue-rotate(${f.hueRotate}deg)`)
  return parts.length ? parts.join(' ') : undefined
}

/** cover-fit geometry for the crop model */
export function cropGeometry(el: ImageElement) {
  const aspect = el.naturalAspect || el.width / el.height || 1
  const boxAspect = el.width / el.height
  let imgW: number
  let imgH: number
  if (aspect > boxAspect) {
    imgH = el.height * el.cropScale
    imgW = imgH * aspect
  } else {
    imgW = el.width * el.cropScale
    imgH = imgW / aspect
  }
  const left = -(imgW - el.width) * el.cropX
  const top = -(imgH - el.height) * el.cropY
  return { imgW, imgH, left, top }
}

function ImageBody({ el }: { el: ImageElement }) {
  const bridge = useContext(RenderBridgeContext)
  const radius = el.radius === 'circle' ? '50%' : el.radius
  const { imgW, imgH, left, top } = cropGeometry(el)

  const frame: React.CSSProperties = {
    width: '100%',
    height: '100%',
    borderRadius: radius,
    overflow: 'hidden',
    position: 'relative',
    border:
      el.borderWidth && el.borderColor ? `${el.borderWidth}px solid ${el.borderColor}` : undefined,
    background: el.src
      ? undefined
      : 'repeating-conic-gradient(#e8eaf0 0% 25%, #f6f7fa 0% 50%) 0 0 / 24px 24px',
  }

  return (
    <div style={{ width: '100%', height: '100%', filter: shadowFilter(el.shadow) }}>
      <div style={frame}>
        {el.src ? (
          <img
            src={el.src}
            alt=""
            draggable={false}
            crossOrigin="anonymous"
            onLoad={(e) => {
              const img = e.target as HTMLImageElement
              const aspect = img.naturalWidth / img.naturalHeight
              if (aspect && Math.abs((el.naturalAspect ?? 0) - aspect) > 0.001) {
                bridge.onImageAspect?.(el.id, aspect)
              }
            }}
            style={{
              position: 'absolute',
              width: imgW,
              height: imgH,
              left,
              top,
              maxWidth: 'none',
              filter: filterCss(el),
              transform: `scale(${el.flipH ? -1 : 1}, ${el.flipV ? -1 : 1})`,
            }}
          />
        ) : (
          <PlaceholderArt />
        )}
      </div>
    </div>
  )
}

function PlaceholderArt() {
  return (
    <svg
      viewBox="0 0 24 24"
      style={{
        position: 'absolute',
        inset: '30%',
        width: '40%',
        height: '40%',
        color: '#aab2c5',
      }}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.2}
    >
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21" />
    </svg>
  )
}

// ───────────────────────────────────────────── shape

let gradientCounter = 0

function ShapeBody({ el }: { el: ShapeElement }) {
  const def = shapeById(el.shapeId)
  const gradientId = useRef(`oabg-${++gradientCounter}`).current
  const gradient = isGradient(el.fill) ? el.fill : null

  const dash = el.strokeStyle === 'dashed' ? '8 6' : el.strokeStyle === 'dotted' ? '2 4' : undefined

  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        overflow: 'visible',
        filter: shadowFilter(el.shadow),
        transform: `scale(${el.flipH ? -1 : 1}, ${el.flipV ? -1 : 1})`,
      }}
    >
      {gradient && (
        <defs>
          {gradient.type === 'radial' ? (
            <radialGradient id={gradientId}>
              {gradientSvgStops(gradient).map((s, i) => (
                <stop key={i} offset={s.offset} stopColor={s.color} />
              ))}
            </radialGradient>
          ) : (
            <linearGradient id={gradientId} {...gradientSvgCoords(gradient.angle)}>
              {gradientSvgStops(gradient).map((s, i) => (
                <stop key={i} offset={s.offset} stopColor={s.color} />
              ))}
            </linearGradient>
          )}
        </defs>
      )}
      <path
        d={def.pathFor ? def.pathFor(el.width, el.height) : def.path}
        fill={gradient ? `url(#${gradientId})` : (el.fill as string)}
        fillRule={def.fillRule}
        stroke={el.strokeWidth > 0 ? (el.stroke ?? '#000') : 'none'}
        strokeWidth={el.strokeWidth}
        strokeDasharray={dash}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
    </svg>
  )
}

// ───────────────────────────────────────────── line

function LineBody({ el }: { el: LineElement }) {
  const w = Math.max(el.width, 1)
  const h = Math.max(el.height, el.strokeWidth + 2)
  const y = h / 2
  const sw = el.strokeWidth
  const capSize = Math.max(sw * 3, 10)

  const dash =
    el.strokeStyle === 'dashed'
      ? `${sw * 3} ${sw * 2.2}`
      : el.strokeStyle === 'dotted'
        ? `${sw * 0.1} ${sw * 2}`
        : undefined

  const capPath = (cap: string, atStart: boolean): React.ReactNode => {
    if (cap === 'none') return null
    const dir = atStart ? -1 : 1
    const cx = atStart ? capSize / 2 : w - capSize / 2
    const s = capSize
    switch (cap) {
      case 'arrow':
        return (
          <path
            d={`M${cx - dir * s * 0.5},${y - s * 0.5} L${cx + dir * s * 0.5},${y} L${cx - dir * s * 0.5},${y + s * 0.5}`}
            fill="none"
            stroke={el.stroke}
            strokeWidth={sw}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )
      case 'triangle':
        return (
          <path
            d={`M${cx - dir * s * 0.5},${y - s * 0.45} L${cx + dir * s * 0.5},${y} L${cx - dir * s * 0.5},${y + s * 0.45}Z`}
            fill={el.stroke}
          />
        )
      case 'circle':
        return <circle cx={cx} cy={y} r={s * 0.4} fill={el.stroke} />
      case 'square':
        return (
          <rect
            x={cx - s * 0.4}
            y={y - s * 0.4}
            width={s * 0.8}
            height={s * 0.8}
            fill={el.stroke}
          />
        )
      case 'bar':
        return (
          <line
            x1={cx}
            y1={y - s * 0.5}
            x2={cx}
            y2={y + s * 0.5}
            stroke={el.stroke}
            strokeWidth={sw}
            strokeLinecap="round"
          />
        )
      default:
        return null
    }
  }

  const inset = (cap: string) => (cap === 'none' ? 0 : capSize * 0.55)

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      style={{ width: '100%', height: '100%', display: 'block', overflow: 'visible' }}
    >
      <line
        x1={inset(el.startCap)}
        y1={y}
        x2={w - inset(el.endCap)}
        y2={y}
        stroke={el.stroke}
        strokeWidth={sw}
        strokeDasharray={dash}
        strokeLinecap={el.strokeStyle === 'dotted' ? 'round' : 'butt'}
      />
      {capPath(el.startCap, true)}
      {capPath(el.endCap, false)}
    </svg>
  )
}

// ───────────────────────────────────────────── group + dispatch

function GroupBody({ el }: { el: GroupElement }) {
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {el.children.map((child) => (
        <ElementNode key={child.id} el={child} />
      ))}
    </div>
  )
}

export function ElementNode({ el }: { el: CanvasElement }) {
  if (el.hidden) return null
  const style: React.CSSProperties = {
    position: 'absolute',
    left: el.x,
    top: el.y,
    width: el.width,
    height: el.height,
    transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
    opacity: el.opacity,
  }
  return (
    <div
      data-el-id={el.id}
      data-el-type={el.type}
      data-locked={el.locked || undefined}
      data-link-page={el.link && 'page' in el.link ? el.link.page : undefined}
      data-link-url={el.link && 'url' in el.link ? el.link.url : undefined}
      style={style}
    >
      {el.type === 'text' && <TextBody el={el} />}
      {el.type === 'image' && <ImageBody el={el} />}
      {el.type === 'shape' && <ShapeBody el={el} />}
      {el.type === 'line' && <LineBody el={el} />}
      {el.type === 'group' && <GroupBody el={el} />}
    </div>
  )
}

// ───────────────────────────────────────────── page

export function PageRenderer({
  page,
  width,
  height,
  className,
}: {
  page: Page
  width: number
  height: number
  className?: string
}) {
  return (
    <div
      data-oab-page
      className={className}
      style={{
        position: 'relative',
        width,
        height,
        background: fillToCss(page.background),
        overflow: 'hidden',
      }}
    >
      {page.elements.map((el) => (
        <ElementNode key={el.id} el={el} />
      ))}
    </div>
  )
}

/** Scaled-down, read-only page preview (pages bar, gallery, export preview) */
export function PageThumbnail({
  page,
  width,
  height,
  targetWidth,
  className,
}: {
  page: Page
  width: number
  height: number
  targetWidth: number
  className?: string
}) {
  const scale = targetWidth / width
  return (
    <div
      className={className}
      style={{
        width: targetWidth,
        height: height * scale,
        overflow: 'hidden',
        position: 'relative',
        pointerEvents: 'none',
        userSelect: 'none',
      }}
      aria-hidden
    >
      <div style={{ transform: `scale(${scale})`, transformOrigin: '0 0' }}>
        <PageRenderer page={page} width={width} height={height} />
      </div>
    </div>
  )
}
