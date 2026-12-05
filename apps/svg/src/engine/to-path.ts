// SPDX-License-Identifier: Apache-2.0
import type {
  EllipseNode,
  LineNode,
  PolygonNode,
  RectNode,
  SceneNode,
  ShapeNode,
  Vec2,
} from '../model/types'
import { arcPathData, isPartialEllipse, rectRadii } from '../model/arc'
import {
  parseEditablePath,
  serializeEditablePath,
  type EditablePath,
  type PathAnchor,
} from './path-edit'

/** Control point distance that turns a cubic into a quarter circle. */
const KAPPA = 0.5523

export function isConvertibleToPath(
  node: SceneNode,
): node is RectNode | EllipseNode | LineNode | PolygonNode | ShapeNode {
  return (
    node.type === 'rect' ||
    node.type === 'ellipse' ||
    node.type === 'line' ||
    node.type === 'polygon' ||
    node.type === 'shape'
  )
}

function anchor(
  point: Vec2,
  handleIn: Vec2 | null = null,
  handleOut: Vec2 | null = null,
): PathAnchor {
  return { point, handleIn, handleOut, kind: handleIn && handleOut ? 'symmetric' : 'corner' }
}

function rectPath(node: RectNode): EditablePath {
  const { width, height } = node
  const { rx, ry } = rectRadii(node)
  if (rx === 0) {
    return {
      subpaths: [
        {
          closed: true,
          anchors: [
            anchor({ x: 0, y: 0 }),
            anchor({ x: width, y: 0 }),
            anchor({ x: width, y: height }),
            anchor({ x: 0, y: height }),
          ],
        },
      ],
    }
  }

  const pullX = rx * KAPPA
  const pullY = ry * KAPPA
  return {
    subpaths: [
      {
        closed: true,
        anchors: [
          anchor({ x: rx, y: 0 }, { x: rx - pullX, y: 0 }),
          anchor({ x: width - rx, y: 0 }, null, { x: width - rx + pullX, y: 0 }),
          anchor({ x: width, y: ry }, { x: width, y: ry - pullY }),
          anchor({ x: width, y: height - ry }, null, { x: width, y: height - ry + pullY }),
          anchor({ x: width - rx, y: height }, { x: width - rx + pullX, y: height }),
          anchor({ x: rx, y: height }, null, { x: rx - pullX, y: height }),
          anchor({ x: 0, y: height - ry }, { x: 0, y: height - ry + pullY }),
          anchor({ x: 0, y: ry }, null, { x: 0, y: ry - pullY }),
        ],
      },
    ],
  }
}

function ellipsePath(node: EllipseNode): EditablePath {
  const { rx, ry } = node
  const pullX = rx * KAPPA
  const pullY = ry * KAPPA
  return {
    subpaths: [
      {
        closed: true,
        anchors: [
          anchor({ x: rx, y: 0 }, { x: rx, y: -pullY }, { x: rx, y: pullY }),
          anchor({ x: 0, y: ry }, { x: pullX, y: ry }, { x: -pullX, y: ry }),
          anchor({ x: -rx, y: 0 }, { x: -rx, y: pullY }, { x: -rx, y: -pullY }),
          anchor({ x: 0, y: -ry }, { x: -pullX, y: -ry }, { x: pullX, y: -ry }),
        ],
      },
    ],
  }
}

function linePath(node: LineNode): EditablePath {
  return {
    subpaths: [
      {
        closed: false,
        anchors: [anchor({ x: 0, y: 0 }), anchor({ x: node.x2, y: node.y2 })],
      },
    ],
  }
}

function polygonPath(node: PolygonNode): EditablePath {
  const points = node.points.length > 0 ? node.points : [{ x: 0, y: 0 }]
  return {
    subpaths: [
      {
        closed: points.length > 1 && node.closed,
        anchors: points.map((corner) => anchor({ x: corner.x, y: corner.y })),
      },
    ],
  }
}

/** Path data for a shape in its own local coordinates, already normalised. */
export function shapeToPathData(
  node: RectNode | EllipseNode | LineNode | PolygonNode | ShapeNode,
): string {
  switch (node.type) {
    // a gallery shape's outline is already path data (docs/spec/svg-editor.md, Basic shapes)
    case 'shape':
      return node.d
    case 'rect':
      return serializeEditablePath(rectPath(node))
    case 'ellipse': {
      // an arc, slice or chord: its own outline, the arc as cubics
      const arc = isPartialEllipse(node) ? parseEditablePath(arcPathData(node)) : null
      return serializeEditablePath(arc ?? ellipsePath(node))
    }
    case 'line':
      return serializeEditablePath(linePath(node))
    case 'polygon':
      return serializeEditablePath(polygonPath(node))
  }
}
