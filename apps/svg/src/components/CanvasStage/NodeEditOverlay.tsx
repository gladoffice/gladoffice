import type { ReactElement } from 'react'
import type { EditablePath, EditableSubpath, PathAnchor } from '../../engine/path-edit'
import { segmentCount } from '../../engine/path-edit'
import { applyMatrix } from '../../model/geometry'
import type { Matrix } from '../../model/geometry'
import type { NodeId, Vec2 } from '../../model/types'
import type { AnchorSelection } from '../../store/node-edit'

/** One path the Node tool is editing, with the matrix that puts it on screen. */
export interface EditedPath {
  nodeId: NodeId;
  path: EditablePath;
  /** World matrix of the node: anchors and handles are drawn through it. */
  matrix: Matrix;
}

interface NodeEditOverlayProps {
  paths: EditedPath[];
  selected: AnchorSelection[];
  zoom: number;
}

function number(value: number): string {
  return String(Number(value.toFixed(3)))
}

function segmentData(subpath: EditableSubpath, index: number, matrix: Matrix): string {
  const from = subpath.anchors[index]
  const to = subpath.anchors[(index + 1) % subpath.anchors.length]
  const start = applyMatrix(matrix, from.point)
  const end = applyMatrix(matrix, to.point)
  const move = `M${number(start.x)} ${number(start.y)}`
  if (from.handleOut === null && to.handleIn === null) {
    return `${move} L${number(end.x)} ${number(end.y)}`
  }
  const control1 = applyMatrix(matrix, from.handleOut ?? from.point)
  const control2 = applyMatrix(matrix, to.handleIn ?? to.point)
  return `${move} C${number(control1.x)} ${number(control1.y)}`
    + ` ${number(control2.x)} ${number(control2.y)} ${number(end.x)} ${number(end.y)}`
}

/** Selected anchors plus their immediate neighbours: the ones that show handles. */
function handleIndices(subpath: EditableSubpath, selectedIndices: Set<number>): Set<number> {
  const result = new Set<number>()
  const total = subpath.anchors.length
  for (const index of selectedIndices) {
    result.add(index)
    const previous = index - 1
    const next = index + 1
    if (previous >= 0) result.add(previous)
    else if (subpath.closed) result.add(total - 1)
    if (next < total) result.add(next)
    else if (subpath.closed) result.add(0)
  }
  return result
}

function anchorShape(anchor: PathAnchor, point: Vec2, zoom: number): ReactElement {
  const size = 7 / zoom
  if (anchor.kind === 'corner') {
    return (
      <rect
        x={point.x - size / 2}
        y={point.y - size / 2}
        width={size}
        height={size}
        strokeWidth={1 / zoom}
      />
    )
  }
  return <circle cx={point.x} cy={point.y} r={size / 2} strokeWidth={1 / zoom} />
}

/**
 * Anchors, handles and the path outline of every edited path, drawn in world
 * space with screen-constant sizes. Interaction lives in `useNodeEditing`; the
 * `data-anchor`, `data-handle` and `data-segment` attributes are what it and
 * the structural edits hit-test against.
 */
export function NodeEditOverlay({ paths, selected, zoom }: NodeEditOverlayProps) {
  if (paths.length === 0) return null

  return (
    <g className="node-edit-overlay">
      {paths.map(({ nodeId, path, matrix }) => {
        const selectedHere = selected.filter((anchor) => anchor.nodeId === nodeId)
        return (
          <g key={nodeId}>
            {path.subpaths.map((subpath, subpathIndex) => {
              const selectedIndices = new Set(
                selectedHere.filter((anchor) => anchor.subpath === subpathIndex)
                  .map((anchor) => anchor.index),
              )
              const withHandles = handleIndices(subpath, selectedIndices)
              const points = subpath.anchors.map((anchor) => applyMatrix(matrix, anchor.point))

              return (
                <g key={subpathIndex}>
                  {Array.from({ length: segmentCount(subpath) }, (_, index) => {
                    const d = segmentData(subpath, index, matrix)
                    return (
                      <g key={index} data-segment={`${nodeId}:${subpathIndex}:${index}`}>
                        <path className="node-edit-hit" d={d} strokeWidth={8 / zoom} />
                        <path className="node-edit-outline" d={d} strokeWidth={1 / zoom} />
                      </g>
                    )
                  })}
                  {subpath.anchors.map((anchor, index) => {
                    if (!withHandles.has(index)) return null
                    return (['in', 'out'] as const).map((side) => {
                      const handle = side === 'in' ? anchor.handleIn : anchor.handleOut
                      if (!handle) return null
                      const end = applyMatrix(matrix, handle)
                      return (
                        <g key={`${index}-${side}`}>
                          <line
                            className="node-edit-handle-line"
                            x1={points[index].x}
                            y1={points[index].y}
                            x2={end.x}
                            y2={end.y}
                            strokeWidth={1 / zoom}
                          />
                          <circle
                            className="node-edit-handle"
                            cx={end.x}
                            cy={end.y}
                            r={2.5 / zoom}
                            strokeWidth={1 / zoom}
                            data-handle={`${nodeId}:${subpathIndex}:${index}:${side}`}
                          />
                        </g>
                      )
                    })
                  })}
                  {subpath.anchors.map((anchor, index) => (
                    <g
                      className={`node-edit-anchor${selectedIndices.has(index) ? ' is-selected' : ''}`}
                      key={index}
                      data-anchor={`${nodeId}:${subpathIndex}:${index}`}
                    >
                      {anchorShape(anchor, points[index], zoom)}
                      {anchor.kind === 'symmetric' && (
                        <circle
                          className="node-edit-anchor-dot"
                          cx={points[index].x}
                          cy={points[index].y}
                          r={1 / zoom}
                        />
                      )}
                    </g>
                  ))}
                </g>
              )
            })}
          </g>
        )
      })}
    </g>
  )
}
