import type React from 'react'
import { useMemo, useRef } from 'react'
import { useEditor, findElement } from '../../store/editorStore'
import { useT } from '../../i18n'
import { cropGeometry } from './renderers'
import { pagePlacement } from '../../utils/transform'
import { startDrag } from '../../hooks/usePointerDrag'
import { clamp } from '../../utils/geometry'
import type { ImageElement } from '../../types'

/** In-place crop: drag to reposition, slider to zoom, ghost shows the overflow. */
export function CropOverlay({
  toPagePoint,
}: {
  toPagePoint: (x: number, y: number) => { x: number; y: number }
}) {
  const t = useT()
  const croppingId = useEditor((s) => s.croppingId)
  const zoom = useEditor((s) => s.zoom)
  const pan = useEditor((s) => s.pan)
  const page = useEditor((s) => s.doc.pages[s.pageIndex])
  const el = croppingId ? (findElement(page, croppingId) as ImageElement | undefined) : undefined
  const initial = useRef<ImageElement | null>(null)

  const place = useMemo(
    () => (croppingId ? pagePlacement(page, croppingId) : null),
    [croppingId, page],
  )

  if (!el || el.type !== 'image' || !place) return null
  if (!initial.current || initial.current.id !== el.id) {
    initial.current = JSON.parse(JSON.stringify(el))
  }

  const store = useEditor.getState
  const screen = {
    left: pan.x + place.x * zoom,
    top: pan.y + place.y * zoom,
    width: place.width * zoom,
    height: place.height * zoom,
  }
  const { imgW, imgH, left, top } = cropGeometry(el)
  const overflowX = imgW - el.width
  const overflowY = imgH - el.height

  const beginPanCrop = (e: React.PointerEvent) => {
    e.stopPropagation()
    const startX = el.cropX
    const startY = el.cropY
    startDrag(e.nativeEvent, {
      onMove: (dx, dy) => {
        const s = useEditor.getState()
        const pdx = dx / s.zoom
        const pdy = dy / s.zoom
        s.updateElements(
          [el.id],
          {
            cropX: overflowX > 0 ? clamp(startX - pdx / overflowX, 0, 1) : 0.5,
            cropY: overflowY > 0 ? clamp(startY - pdy / overflowY, 0, 1) : 0.5,
          } as Partial<ImageElement>,
          { transient: true },
        )
      },
    })
  }

  const setScale = (v: number) => {
    store().updateElements([el.id], { cropScale: v } as Partial<ImageElement>, {
      transient: true,
    })
  }

  const cancel = () => {
    const init = initial.current!
    store().updateElements(
      [el.id],
      { cropX: init.cropX, cropY: init.cropY, cropScale: init.cropScale } as Partial<ImageElement>,
      { transient: true },
    )
    initial.current = null
    store().stopCrop()
  }

  const done = () => {
    initial.current = null
    store().stopCrop()
  }

  return (
    <>
      {/* ghost of the full image (the part cropped away) */}
      <div
        style={{
          position: 'absolute',
          left: screen.left,
          top: screen.top,
          width: screen.width,
          height: screen.height,
          transform: place.rotation ? `rotate(${place.rotation}deg)` : undefined,
          pointerEvents: 'none',
          zIndex: 5,
        }}
      >
        <img
          src={el.src}
          alt=""
          style={{
            position: 'absolute',
            left: left * zoom,
            top: top * zoom,
            width: imgW * zoom,
            height: imgH * zoom,
            maxWidth: 'none',
            opacity: 0.35,
            transform: `scale(${el.flipH ? -1 : 1}, ${el.flipV ? -1 : 1})`,
          }}
        />
      </div>

      {/* interactive crop frame */}
      <div
        className="oab-crop-frame"
        style={{
          position: 'absolute',
          left: screen.left,
          top: screen.top,
          width: screen.width,
          height: screen.height,
          transform: place.rotation ? `rotate(${place.rotation}deg)` : undefined,
          cursor: 'move',
          zIndex: 6,
        }}
        onPointerDown={beginPanCrop}
        onDoubleClick={done}
      />

      {/* controls */}
      <div
        className="oab-crop-controls"
        style={{
          position: 'absolute',
          left: screen.left + screen.width / 2,
          top: screen.top - 52,
          transform: 'translateX(-50%)',
          zIndex: 7,
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <input
          type="range"
          min={1}
          max={3}
          step={0.01}
          value={el.cropScale}
          onChange={(e) => setScale(parseFloat(e.target.value))}
          title={t('Zoom')}
        />
        <button className="oab-btn-ghost" onClick={cancel}>
          {t('Cancel')}
        </button>
        <button className="oab-btn-primary" onClick={done}>
          {t('Done')}
        </button>
      </div>
    </>
  )
}
