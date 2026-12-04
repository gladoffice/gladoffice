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
import { serializeEditablePath, type EditablePath, type PathAnchor } from './path-edit'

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
  const radius = Math.max(0, Math.min(node.rx, width / 2, height / 2))
  if (radius === 0) {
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

  const pull = radius * KAPPA
  return {
    subpaths: [
      {
        closed: true,
        anchors: [
          anchor({ x: radius, y: 0 }, { x: radius - pull, y: 0 }),
          anchor({ x: width - radius, y: 0 }, null, { x: width - radius + pull, y: 0 }),
          anchor({ x: width, y: radius }, { x: width, y: radius - pull }),
          anchor({ x: width, y: height - radius }, null, { x: width, y: height - radius + pull }),
          anchor({ x: width - radius, y: height }, { x: width - radius + pull, y: height }),
          anchor({ x: radius, y: height }, null, { x: radius - pull, y: height }),
          anchor({ x: 0, y: height - radius }, { x: 0, y: height - radius + pull }),
          anchor({ x: 0, y: radius }, null, { x: 0, y: radius - pull }),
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
    case 'ellipse':
      return serializeEditablePath(ellipsePath(node))
    case 'line':
      return serializeEditablePath(linePath(node))
    case 'polygon':
      return serializeEditablePath(polygonPath(node))
  }
}
