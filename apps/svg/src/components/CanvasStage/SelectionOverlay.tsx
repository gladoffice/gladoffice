import type { BBox } from '../../model/geometry'

export type ScaleHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
export type TransformHandle = ScaleHandle | 'rotate'

const HANDLES: Array<{ name: ScaleHandle; x: number; y: number; cursor: string }> = [
  { name: 'nw', x: 0, y: 0, cursor: 'nwse-resize' },
  { name: 'n', x: 0.5, y: 0, cursor: 'ns-resize' },
  { name: 'ne', x: 1, y: 0, cursor: 'nesw-resize' },
  { name: 'e', x: 1, y: 0.5, cursor: 'ew-resize' },
  { name: 'se', x: 1, y: 1, cursor: 'nwse-resize' },
  { name: 's', x: 0.5, y: 1, cursor: 'ns-resize' },
  { name: 'sw', x: 0, y: 1, cursor: 'nesw-resize' },
  { name: 'w', x: 0, y: 0.5, cursor: 'ew-resize' },
]

export function SelectionOverlay({ bbox, zoom }: { bbox: BBox | null; zoom: number }) {
  if (!bbox) return null

  const handleSize = 11 / zoom
  const rotateOffset = 30 / zoom
  const centerX = bbox.x + bbox.width / 2
  const centerY = bbox.y + bbox.height / 2
  const rotateY = bbox.y - rotateOffset
  const anchorRadius = 5 / zoom
  const anchorArm = 6.5 / zoom

  return (
    <g className="selection-overlay">
      <rect
        className="selection-outline"
        x={bbox.x}
        y={bbox.y}
        width={bbox.width}
        height={bbox.height}
        fill="none"
        pointerEvents="none"
        vectorEffect="non-scaling-stroke"
      />
      <line
        className="selection-rotate-line"
        x1={centerX}
        y1={bbox.y}
        x2={centerX}
        y2={rotateY}
        pointerEvents="none"
        vectorEffect="non-scaling-stroke"
      />
      <circle
        className="selection-handle selection-rotate-handle"
        cx={centerX}
        cy={rotateY}
        r={handleSize / 2}
        data-transform-handle="rotate"
        vectorEffect="non-scaling-stroke"
      />
      {HANDLES.map((handle) => {
        const x = bbox.x + bbox.width * handle.x
        const y = bbox.y + bbox.height * handle.y
        return (
          <rect
            className="selection-handle"
            key={handle.name}
            x={x - handleSize / 2}
            y={y - handleSize / 2}
            width={handleSize}
            height={handleSize}
            data-transform-handle={handle.name}
            style={{ cursor: handle.cursor }}
            vectorEffect="non-scaling-stroke"
          />
        )
      })}
      <g className="selection-anchor" pointerEvents="none">
        <circle cx={centerX} cy={centerY} r={anchorRadius} vectorEffect="non-scaling-stroke" />
        <path
          d={`M${centerX - anchorArm} ${centerY}H${centerX + anchorArm}M${centerX} ${centerY - anchorArm}V${centerY + anchorArm}`}
          vectorEffect="non-scaling-stroke"
        />
      </g>
    </g>
  )
}
