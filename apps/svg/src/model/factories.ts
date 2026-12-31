// SPDX-License-Identifier: Apache-2.0
import type {
  BaseNode,
  EllipseNode,
  ForeignNode,
  GroupNode,
  ImageNode,
  LineNode,
  Paint,
  PathNode,
  PolygonNode,
  Project,
  RectNode,
  ShapeNode,
  Stroke,
  TextNode,
  Transform,
} from './types'
import { NEW_BACKGROUND } from './background'
import { arcFields } from './arc'

type FactoryPartial<T extends BaseNode> = Omit<Partial<T>, 'transform'> & {
  transform?: Partial<Transform>
}

export const DEFAULT_FILL: Paint = { kind: 'solid', color: '#4f8cff' }

/** What Add stroke gives: a dark neutral, so it shows on the default blue fill. */
export const DEFAULT_STROKE: Stroke = {
  paint: { kind: 'solid', color: '#171a21' },
  width: 2,
  cap: 'round',
  join: 'round',
  dash: [],
  dashOffset: 0,
}

function createTransform(partial: Partial<Transform> | undefined): Transform {
  return {
    x: 0,
    y: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    anchorX: 0,
    anchorY: 0,
    ...partial,
  }
}

function createBase(
  typeName: string,
  partial: FactoryPartial<BaseNode>,
  transformDefaults?: Partial<Transform>,
): BaseNode {
  return {
    id: partial.id ?? crypto.randomUUID(),
    name: partial.name ?? typeName,
    visible: partial.visible ?? true,
    locked: partial.locked ?? false,
    opacity: partial.opacity ?? 1,
    transform: createTransform({ ...transformDefaults, ...partial.transform }),
    fill: partial.fill ?? DEFAULT_FILL,
    stroke: partial.stroke ?? null,
    ...(partial.attrs === undefined ? {} : { attrs: partial.attrs }),
    ...(partial.preservedChildren === undefined
      ? {}
      : { preservedChildren: partial.preservedChildren }),
  }
}

/**
 * A group's fill is not painted on the canvas, but the saved `<g>` writes it and kept
 * markup inside inherits it, so a new group carries SVG's initial fill: what the importer
 * gives a bare `<g>`, and what its contents showed before they were grouped.
 */
const GROUP_FILL: Paint = { kind: 'solid', color: '#000000' }

export function createGroup(partial: FactoryPartial<GroupNode> = {}): GroupNode {
  return {
    ...createBase('Group', { ...partial, fill: partial.fill ?? GROUP_FILL }),
    type: 'group',
    children: partial.children ?? [],
  }
}

export function createRect(partial: FactoryPartial<RectNode> = {}): RectNode {
  const width = partial.width ?? 120
  const height = partial.height ?? 80
  return {
    ...createBase('Rectangle', partial, {
      anchorX: width / 2,
      anchorY: height / 2,
    }),
    type: 'rect',
    width,
    height,
    rx: partial.rx ?? 0,
    // an ry equal to rx is left out, as the file leaves it out (an absent ry is rx)
    ...(partial.ry !== undefined && partial.ry !== (partial.rx ?? 0) ? { ry: partial.ry } : {}),
  }
}

export function createEllipse(partial: FactoryPartial<EllipseNode> = {}): EllipseNode {
  const { startAngle, endAngle, arcType } = partial
  const arc =
    startAngle !== undefined && endAngle !== undefined
      ? arcFields(startAngle, endAngle, arcType)
      : {}
  return {
    ...createBase('Ellipse', partial),
    type: 'ellipse',
    rx: partial.rx ?? 60,
    ry: partial.ry ?? 40,
    // a whole ellipse has none of the arc fields, not even as undefined
    ...(arc.startAngle !== undefined ? arc : {}),
  }
}

export function createLine(partial: FactoryPartial<LineNode> = {}): LineNode {
  return {
    ...createBase('Line', {
      fill: { kind: 'none' },
      stroke: {
        paint: DEFAULT_FILL,
        width: 2,
        cap: 'round',
        join: 'round',
        dash: [],
        dashOffset: 0,
      },
      ...partial,
    }),
    type: 'line',
    x2: partial.x2 ?? 120,
    y2: partial.y2 ?? 0,
  }
}

export function createPolygon(partial: FactoryPartial<PolygonNode> = {}): PolygonNode {
  return {
    ...createBase('Polygon', partial),
    type: 'polygon',
    points: partial.points ?? [
      { x: 0, y: 80 },
      { x: 50, y: 0 },
      { x: 100, y: 80 },
    ],
    closed: partial.closed ?? true,
  }
}

export function createPath(partial: FactoryPartial<PathNode> = {}): PathNode {
  return {
    ...createBase('Path', partial),
    type: 'path',
    d: partial.d ?? '',
  }
}

/**
 * The largest width or height of a gallery shape, in px (docs/spec/svg-editor.md, Basic
 * shapes): the agent and the file readers refuse more, a resize stops there.
 */
export const MAX_SHAPE_SIZE = 1e7

/**
 * A gallery shape with its outline already drawn (`shapes/shape-path.ts` draws it); its
 * pivot is the centre, as a rectangle's (docs/spec/svg-editor.md, Basic shapes).
 */
export function createShape(
  partial: FactoryPartial<ShapeNode> & Pick<ShapeNode, 'shapeId' | 'width' | 'height' | 'd'>,
): ShapeNode {
  const { shapeId, width, height, d, adjust } = partial
  return {
    ...createBase('Shape', partial, { anchorX: width / 2, anchorY: height / 2 }),
    type: 'shape',
    shapeId,
    width,
    height,
    ...(adjust ? { adjust } : {}),
    d,
  }
}

export function createText(partial: FactoryPartial<TextNode> = {}): TextNode {
  return {
    ...createBase('Text', partial),
    type: 'text',
    text: partial.text ?? 'Text',
    fontFamily: partial.fontFamily ?? 'Arial, sans-serif',
    fontSize: partial.fontSize ?? 32,
    fontWeight: partial.fontWeight ?? 400,
    textAnchor: partial.textAnchor ?? 'start',
  }
}

export function createImage(partial: FactoryPartial<ImageNode> = {}): ImageNode {
  const width = partial.width ?? 160
  const height = partial.height ?? 120
  return {
    ...createBase('Image', partial, {
      anchorX: width / 2,
      anchorY: height / 2,
    }),
    type: 'image',
    href: partial.href ?? '',
    width,
    height,
  }
}

export function createForeign(partial: FactoryPartial<ForeignNode> = {}): ForeignNode {
  return {
    ...createBase('Foreign', { fill: { kind: 'none' }, ...partial }),
    type: 'foreign',
    tag: partial.tag ?? 'g',
    markup: partial.markup ?? '<g/>',
    bbox: partial.bbox ?? null,
  }
}

export function createDefaultProject(): Project {
  const backdrop = createRect({
    name: 'Backdrop',
    width: 560,
    height: 360,
    rx: 28,
    transform: { x: 120, y: 120 },
    fill: { kind: 'solid', color: '#172033' },
  })
  const card = createRect({
    name: 'Sample card',
    width: 300,
    height: 190,
    rx: 22,
    transform: { x: 205, y: 205, rotation: -6 },
  })
  const orb = createEllipse({
    name: 'Orb',
    rx: 68,
    ry: 68,
    transform: { x: 540, y: 205 },
    fill: { kind: 'solid', color: '#a9d0ff' },
  })
  const group = createGroup({
    name: 'Foreground',
    children: [card.id, orb.id],
  })

  return {
    schema: 1,
    id: crypto.randomUUID(),
    name: 'Untitled document',
    width: 800,
    height: 600,
    background: '#f2f4f8',
    fps: 30,
    duration: 3000,
    nodes: {
      [backdrop.id]: backdrop,
      [group.id]: group,
      [card.id]: card,
      [orb.id]: orb,
    },
    rootIds: [backdrop.id, group.id],
    tracks: [],
  }
}

export function createBlankProject(): Project {
  const project = createDefaultProject()
  return {
    ...project,
    name: 'Untitled document',
    background: NEW_BACKGROUND,
    nodes: {},
    rootIds: [],
    tracks: [],
  }
}
