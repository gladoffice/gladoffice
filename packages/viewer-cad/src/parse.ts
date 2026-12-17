// SPDX-License-Identifier: Apache-2.0
/**
 * A DXF drawing read into what the view draws (docs/spec/viewers.md, CAD drawing): the
 * header's version, units and extent, the layers, and the model space's entities with every
 * block expanded, as paths and text labels in drawing units with their layer and colour.
 * DOM-free: the viewer runs it in a worker, the CLI calls it directly.
 */
import { aci } from './colors'
import {
  CLOSE,
  CURVE,
  IDENTITY,
  PathBuilder,
  multiply,
  rotate,
  sampleSpline,
  scale,
  translate,
  type Matrix,
} from './geometry'
import { readGroups, type Groups, type Value } from './groups'
import { mtextLines, plainText } from './mtext'

export const LIMITS = {
  /** bytes of a file */
  maxBytes: 64 * 1024 * 1024,
  /** paths, labels and block instances after block expansion */
  maxEntities: 2_000_000,
  /** blocks inside blocks */
  maxDepth: 16,
} as const

export interface Layer {
  name: string
  /** 0xRRGGBB */
  color: number
  /** neither frozen nor off */
  visible: boolean
  /** the paths and labels drawn on it */
  entities: number
}

/** lines and curves (`geometry.ts` commands) in drawing units, Y up */
export interface Shape {
  /** index in `Drawing.layers` */
  layer: number
  /** 0xRRGGBB */
  color: number
  /** a filled area (SOLID, TRACE, a solid HATCH), else an outline */
  fill: boolean
  path: number[]
}

/** a TEXT, MTEXT or ATTRIB, its lines anchored at the first line's baseline */
export interface Label {
  layer: number
  color: number
  /** the first line's anchor on its baseline */
  x: number
  y: number
  /** the capital height */
  height: number
  /** radians, counterclockwise */
  rotation: number
  /** start, middle or end of each line at the anchor */
  align: 0 | 1 | 2
  lines: string[]
  /** between baselines */
  spacing: number
  /**
   * a TEXT fitted between two points (Aligned, Fit): the line's length from the anchor along
   * its baseline; it is drawn squeezed or stretched to it
   */
  length?: number
  source: 'TEXT' | 'MTEXT' | 'ATTRIB'
}

export interface Drawing {
  /** `$ACADVER`, such as `AC1027` */
  version: string
  /** the AutoCAD release the version is from, such as `2013` */
  release: string
  /** `$INSUNITS` by name */
  units: string
  /** [minX, minY, maxX, maxY] of what is drawn, or null for an empty drawing */
  extent: [number, number, number, number] | null
  layers: Layer[]
  shapes: Shape[]
  labels: Label[]
  /** the entities drawn, by type (each block instance's own) */
  counts: Record<string, number>
  /** the entities not drawn, by type */
  skipped: Record<string, number>
}

export type CadErrorCode = 'too-large' | 'unreadable'

export class CadError extends Error {
  constructor(
    readonly code: CadErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'CadError'
  }
}

const RELEASES: Record<string, string> = {
  AC1006: 'R10',
  AC1009: 'R12',
  AC1012: 'R13',
  AC1014: 'R14',
  AC1015: '2000',
  AC1018: '2004',
  AC1021: '2007',
  AC1024: '2010',
  AC1027: '2013',
  AC1032: '2018',
}

const UNITS = [
  'unitless',
  'inches',
  'feet',
  'miles',
  'millimeters',
  'centimeters',
  'meters',
  'kilometers',
  'microinches',
  'mils',
  'yards',
  'angstroms',
  'nanometers',
  'microns',
  'decimeters',
  'decameters',
  'hectometers',
  'gigameters',
  'astronomical units',
  'light years',
  'parsecs',
]

const DEG = Math.PI / 180

/** an entity's groups: [from, to) in the file's groups, `from` being its `0 TYPE` */
interface Entity {
  type: string
  from: number
  to: number
  /** a POLYLINE's vertices, an INSERT's attributes */
  children?: Entity[]
  /** each code's first value, built on first use (a block's entities are read per instance) */
  first?: Map<number, Value>
}

interface Block {
  base: [number, number]
  entities: Entity[]
}

/** where a block's entities are drawn: its transform, and what ByLayer/ByBlock mean there */
interface Context {
  matrix: Matrix
  /** the layer an entity on layer 0 takes (the INSERT's), or -1 at the top */
  layer: number
  /** the colour ByBlock takes */
  color: number
  depth: number
}

/** a drawing from a DXF file's bytes; throws CadError */
export async function parseDxf(bytes: Uint8Array): Promise<Drawing> {
  if (bytes.length > LIMITS.maxBytes)
    throw new CadError('too-large', `The file is over ${LIMITS.maxBytes / 1024 / 1024} MB.`)
  let groups: Groups
  try {
    groups = await readGroups(bytes)
  } catch (error) {
    throw new CadError('unreadable', error instanceof Error ? error.message : String(error))
  }
  return new Reader(groups).read()
}

class Reader {
  private readonly codes: number[]
  private readonly values: Value[]
  private readonly header = new Map<string, Map<number, Value>>()
  private readonly layers: Layer[] = []
  private readonly layerIndex = new Map<string, number>()
  private readonly blocks = new Map<string, Block>()
  private readonly shapes: Shape[] = []
  private readonly labels: Label[] = []
  private readonly counts: Record<string, number> = {}
  private readonly skipped: Record<string, number> = {}
  private total = 0

  constructor(groups: Groups) {
    this.codes = groups.codes
    this.values = groups.values
  }

  read(): Drawing {
    const sections = this.sections()
    if (!sections.size) throw new CadError('unreadable', 'The file has no DXF sections.')
    const range = (name: string) => sections.get(name)
    const header = range('HEADER')
    if (header) this.readHeader(...header)
    const tables = range('TABLES')
    if (tables) this.readLayers(...tables)
    const blocks = range('BLOCKS')
    if (blocks) this.readBlocks(...blocks)
    const entities = range('ENTITIES')
    if (entities) {
      const top: Context = { matrix: IDENTITY, layer: -1, color: 0xffffff, depth: 0 }
      for (const entity of this.structure(this.records(...entities))) {
        // model space only: paper-space entities carry 67 = 1
        if (this.get(entity, 67, 0) === 1) continue
        this.draw(entity, top)
      }
    }
    const version = String(this.headerValue('$ACADVER', 1) ?? '')
    const units = Number(this.headerValue('$INSUNITS', 70) ?? 0)
    return {
      version,
      release: RELEASES[version] ?? '',
      units: UNITS[units] ?? 'unitless',
      extent: this.extent(),
      layers: this.layers,
      shapes: this.shapes,
      labels: this.labels,
      counts: this.counts,
      skipped: this.skipped,
    }
  }

  // ---- structure ----

  private sections(): Map<string, [number, number]> {
    const found = new Map<string, [number, number]>()
    const { codes, values } = this
    for (let i = 0; i < codes.length; i++) {
      if (codes[i] !== 0 || values[i] !== 'SECTION') continue
      const name = codes[i + 1] === 2 ? String(values[i + 1]) : ''
      let end = i + 2
      while (end < codes.length && !(codes[end] === 0 && values[end] === 'ENDSEC')) end++
      found.set(name, [i + 2, end])
      i = end
    }
    return found
  }

  /** the records `0 TYPE … ` in [from, to) */
  private records(from: number, to: number): Entity[] {
    const out: Entity[] = []
    let start = -1
    for (let i = from; i < to; i++) {
      if (this.codes[i] !== 0) continue
      if (start >= 0) out[out.length - 1]!.to = i
      start = i
      out.push({ type: String(this.values[i]), from: i, to })
    }
    return out
  }

  /** POLYLINEs with their VERTEXes, INSERTs with their ATTRIBs, each up to its SEQEND */
  private structure(records: Entity[]): Entity[] {
    const out: Entity[] = []
    for (let i = 0; i < records.length; i++) {
      const record = records[i]!
      if (record.type === 'POLYLINE' || record.type === 'INSERT') {
        const child = record.type === 'POLYLINE' ? 'VERTEX' : 'ATTRIB'
        const children: Entity[] = []
        let j = i + 1
        while (j < records.length && records[j]!.type === child) children.push(records[j++]!)
        if (j < records.length && records[j]!.type === 'SEQEND') j++
        record.children = children
        i = j - 1
      }
      out.push(record)
    }
    return out
  }

  private readHeader(from: number, to: number) {
    let current: Map<number, Value> | undefined
    for (let i = from; i < to; i++) {
      const code = this.codes[i]!
      if (code === 9) {
        current = new Map()
        this.header.set(String(this.values[i]), current)
      } else if (current && !current.has(code)) current.set(code, this.values[i]!)
    }
  }

  private headerValue(name: string, code: number): Value | undefined {
    return this.header.get(name)?.get(code)
  }

  private readLayers(from: number, to: number) {
    for (const record of this.records(from, to)) {
      if (record.type !== 'LAYER') continue
      const name = String(this.get(record, 2, ''))
      if (!name) continue
      const index = this.layerOf(name)
      const layer = this.layers[index]!
      const color = Number(this.get(record, 62, 7))
      const flags = Number(this.get(record, 70, 0))
      const rgb = this.get(record, 420, undefined)
      layer.color = rgb === undefined ? aci(Math.abs(color) || 7) : Number(rgb) & 0xffffff
      // a negative colour is off; flag 1 is frozen
      layer.visible = color >= 0 && !(flags & 1)
    }
  }

  private layerOf(name: string): number {
    let index = this.layerIndex.get(name)
    if (index === undefined) {
      index = this.layers.length
      this.layers.push({ name, color: 0xffffff, visible: true, entities: 0 })
      this.layerIndex.set(name, index)
    }
    return index
  }

  private readBlocks(from: number, to: number) {
    const records = this.records(from, to)
    for (let i = 0; i < records.length; i++) {
      const record = records[i]!
      if (record.type !== 'BLOCK') continue
      const name = String(this.get(record, 2, ''))
      const base: [number, number] = [this.num(record, 10), this.num(record, 20)]
      let j = i + 1
      while (j < records.length && records[j]!.type !== 'ENDBLK') j++
      this.blocks.set(name, { base, entities: this.structure(records.slice(i + 1, j)) })
      i = j
    }
  }

  // ---- groups of one entity ----

  private get<T extends Value | undefined>(entity: Entity, code: number, fallback: T): Value | T {
    let first = entity.first
    if (!first) {
      first = entity.first = new Map()
      for (let i = entity.to - 1; i > entity.from; i--) first.set(this.codes[i]!, this.values[i]!)
    }
    const value = first.get(code)
    return value === undefined ? fallback : value
  }

  private num(entity: Entity, code: number, fallback = 0): number {
    const value = Number(this.get(entity, code, fallback))
    return Number.isFinite(value) ? value : fallback
  }

  private has(entity: Entity, code: number): boolean {
    return this.get(entity, code, undefined) !== undefined
  }

  /** every value of `code`, in order */
  private all(entity: Entity, code: number): number[] {
    const out: number[] = []
    for (let i = entity.from + 1; i < entity.to; i++)
      if (this.codes[i] === code) out.push(Number(this.values[i]))
    return out
  }

  // ---- drawing ----

  private count() {
    if (++this.total > LIMITS.maxEntities)
      throw new CadError(
        'too-large',
        `The drawing has over ${LIMITS.maxEntities} entities after its blocks are expanded.`,
      )
  }

  private layerFor(entity: Entity, context: Context): number {
    const name = String(this.get(entity, 8, '0'))
    if (name === '0' && context.layer >= 0) return context.layer
    return this.layerOf(name)
  }

  private colorFor(entity: Entity, context: Context, layer: number): number {
    const rgb = this.get(entity, 420, undefined)
    if (rgb !== undefined) return Number(rgb) & 0xffffff
    const index = Number(this.get(entity, 62, 256))
    if (index === 0) return context.color
    if (index === 256 || !Number.isFinite(index)) return this.layers[layer]!.color
    return aci(Math.abs(index))
  }

  /** the entity's object coordinate system: an extrusion along −Z mirrors X */
  private ocs(entity: Entity, context: Context): Matrix {
    return this.num(entity, 230, 1) < 0 ? multiply(context.matrix, scale(-1, 1)) : context.matrix
  }

  private addShape(entity: Entity, context: Context, path: PathBuilder, fill = false) {
    // browsers stop reading a path's `d` at NaN or Infinity, and shapes of one colour share
    // a path, so one bad coordinate would blank the rest of them
    if (!path.data.length || !path.data.every(Number.isFinite)) return
    this.count()
    const layer = this.layerFor(entity, context)
    this.layers[layer]!.entities++
    this.shapes.push({ layer, color: this.colorFor(entity, context, layer), fill, path: path.data })
  }

  private draw(entity: Entity, context: Context): void {
    // invisible
    if (this.get(entity, 60, 0) === 1) return
    const drawn = this.drawEntity(entity, context)
    const tally = drawn ? this.counts : this.skipped
    if (drawn !== null) tally[entity.type] = (tally[entity.type] ?? 0) + 1
  }

  /** true when drawn, false when skipped, null for what is never drawn nor counted */
  private drawEntity(e: Entity, context: Context): boolean | null {
    switch (e.type) {
      case 'LINE': {
        const path = new PathBuilder(context.matrix)
        path.moveTo(this.num(e, 10), this.num(e, 20))
        path.lineTo(this.num(e, 11), this.num(e, 21))
        this.addShape(e, context, path)
        return true
      }
      case 'POINT': {
        const path = new PathBuilder(context.matrix)
        path.moveTo(this.num(e, 10), this.num(e, 20))
        path.lineTo(this.num(e, 10), this.num(e, 20))
        this.addShape(e, context, path)
        return true
      }
      case 'CIRCLE': {
        const path = new PathBuilder(this.ocs(e, context))
        path.arc(this.num(e, 10), this.num(e, 20), this.num(e, 40), 0, 2 * Math.PI)
        path.close()
        this.addShape(e, context, path)
        return true
      }
      case 'ARC': {
        const path = new PathBuilder(this.ocs(e, context))
        const start = this.num(e, 50)
        path.arc(
          this.num(e, 10),
          this.num(e, 20),
          this.num(e, 40),
          start * DEG,
          ccwSweep(start, this.num(e, 51)) * DEG,
        )
        this.addShape(e, context, path)
        return true
      }
      case 'ELLIPSE': {
        const path = new PathBuilder(context.matrix)
        const mx = this.num(e, 11)
        const my = this.num(e, 21)
        const ratio = this.num(e, 40, 1)
        // the minor axis is the extrusion × the major axis
        const flip = this.num(e, 230, 1) < 0 ? -1 : 1
        const start = this.num(e, 41, 0)
        const end = this.num(e, 42, 2 * Math.PI)
        const sweep = ccwSweep(start / DEG, end / DEG) * DEG
        path.ellipse(
          this.num(e, 10),
          this.num(e, 20),
          mx,
          my,
          -my * ratio * flip,
          mx * ratio * flip,
          start,
          sweep,
        )
        if (Math.abs(sweep - 2 * Math.PI) < 1e-9) path.close()
        this.addShape(e, context, path)
        return true
      }
      case 'LWPOLYLINE': {
        const vertices: [number, number, number][] = []
        for (let i = e.from + 1; i < e.to; i++) {
          const code = this.codes[i]
          const value = Number(this.values[i])
          if (code === 10) vertices.push([value, 0, 0])
          else if (code === 20 && vertices.length) vertices[vertices.length - 1]![1] = value
          else if (code === 42 && vertices.length) vertices[vertices.length - 1]![2] = value
        }
        const path = new PathBuilder(this.ocs(e, context))
        polyline(path, vertices, (this.num(e, 70) & 1) === 1)
        this.addShape(e, context, path)
        return true
      }
      case 'POLYLINE': {
        const flags = this.num(e, 70)
        // polygon and polyface meshes
        if (flags & (16 | 64)) return false
        const vertices: [number, number, number][] = []
        for (const vertex of e.children ?? []) {
          // a spline frame's control points are not on the curve
          if (this.num(vertex, 70) & 16) continue
          vertices.push([this.num(vertex, 10), this.num(vertex, 20), this.num(vertex, 42)])
        }
        // a 3D polyline is in world coordinates, projected on XY
        const path = new PathBuilder(flags & 8 ? context.matrix : this.ocs(e, context))
        polyline(path, vertices, (flags & 1) === 1)
        this.addShape(e, context, path)
        return true
      }
      case 'SPLINE': {
        const path = new PathBuilder(context.matrix)
        const controls = interleave(this.all(e, 10), this.all(e, 20))
        const points =
          controls.length >= 4
            ? sampleSpline(
                this.num(e, 71, 3),
                controls,
                this.all(e, 40),
                this.all(e, 41),
                Math.min(512, Math.max(16, controls.length * 4)),
              )
            : interleave(this.all(e, 11), this.all(e, 21))
        for (let i = 0; i + 1 < points.length; i += 2)
          if (i) path.lineTo(points[i]!, points[i + 1]!)
          else path.moveTo(points[i]!, points[i + 1]!)
        if (this.num(e, 70) & 1) path.close()
        this.addShape(e, context, path)
        return true
      }
      case 'SOLID':
      case 'TRACE':
      case '3DFACE': {
        const face = e.type === '3DFACE'
        const path = new PathBuilder(face ? context.matrix : this.ocs(e, context))
        const p = [10, 11, 12, 13].map((code) => [this.num(e, code), this.num(e, code + 10)])
        if (!this.has(e, 13)) p[3] = p[2]!
        // a SOLID's third and fourth points are swapped: 1, 2, 4, 3 go round its outline
        const order = face ? [0, 1, 2, 3] : [0, 1, 3, 2]
        order.forEach((index, i) =>
          i ? path.lineTo(p[index]![0]!, p[index]![1]!) : path.moveTo(p[index]![0]!, p[index]![1]!),
        )
        path.close()
        this.addShape(e, context, path, !face)
        return true
      }
      case 'HATCH': {
        const path = new PathBuilder(this.ocs(e, context))
        this.hatch(e, path)
        this.addShape(e, context, path, this.num(e, 70) === 1)
        return true
      }
      case 'LEADER': {
        const path = new PathBuilder(context.matrix)
        const points = interleave(this.all(e, 10), this.all(e, 20))
        for (let i = 0; i + 1 < points.length; i += 2)
          if (i) path.lineTo(points[i]!, points[i + 1]!)
          else path.moveTo(points[i]!, points[i + 1]!)
        this.addShape(e, context, path)
        return true
      }
      case 'TEXT':
      case 'ATTRIB':
        // an attribute flagged invisible
        if (e.type === 'ATTRIB' && this.num(e, 70) & 1) return null
        this.text(e, context)
        return true
      case 'MTEXT':
        this.mtext(e, context)
        return true
      case 'INSERT':
        this.insert(e, context)
        for (const attribute of e.children ?? []) this.draw(attribute, context)
        return true
      case 'DIMENSION': {
        const block = this.blocks.get(String(this.get(e, 2, '')))
        if (!block || context.depth >= LIMITS.maxDepth) return false
        this.expand(block, this.child(e, context, context.matrix))
        return true
      }
      // attribute definitions show only in the block editor; the rest end sequences
      case 'ATTDEF':
      case 'SEQEND':
      case 'VERTEX':
        return null
      default:
        return false
    }
  }

  private child(e: Entity, context: Context, matrix: Matrix): Context {
    const layer = this.layerFor(e, context)
    return { matrix, layer, color: this.colorFor(e, context, layer), depth: context.depth + 1 }
  }

  private expand(block: Block, context: Context) {
    this.count()
    for (const entity of block.entities) this.draw(entity, context)
  }

  private insert(e: Entity, context: Context) {
    const block = this.blocks.get(String(this.get(e, 2, '')))
    if (!block || context.depth >= LIMITS.maxDepth) return
    const columns = Math.max(1, Math.floor(this.num(e, 70, 1)))
    const rows = Math.max(1, Math.floor(this.num(e, 71, 1)))
    const place = multiply(
      multiply(this.ocs(e, context), translate(this.num(e, 10), this.num(e, 20))),
      rotate(this.num(e, 50) * DEG),
    )
    const size = multiply(
      scale(this.num(e, 41, 1) || 1, this.num(e, 42, 1) || 1),
      translate(-block.base[0], -block.base[1]),
    )
    const { layer, color, depth } = this.child(e, context, IDENTITY)
    const across = this.num(e, 44)
    const down = this.num(e, 45)
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        const matrix = multiply(multiply(place, translate(column * across, row * down)), size)
        this.expand(block, { matrix, layer, color, depth })
      }
  }

  private hatch(e: Entity, path: PathBuilder) {
    let i = e.from + 1
    const seek = (code: number): number => {
      while (i < e.to && this.codes[i] !== code) i++
      return i < e.to ? Number(this.values[i++]) : Number.NaN
    }
    const loops = seek(91)
    for (let loop = 0; loop < loops && i < e.to; loop++) {
      const flags = seek(92)
      if (flags & 2) {
        const bulges = seek(72)
        seek(73)
        const n = seek(93)
        const vertices: [number, number, number][] = []
        for (let k = 0; k < n && i < e.to; k++) {
          const x = seek(10)
          const y = seek(20)
          const bulge = bulges && this.codes[i] === 42 ? Number(this.values[i++]) : 0
          vertices.push([x, y, bulge])
        }
        polyline(path, vertices, true)
        continue
      }
      const edges = seek(93)
      let started = false
      const join = (): 'line' | 'move' => {
        const how = started ? 'line' : 'move'
        started = true
        return how
      }
      for (let k = 0; k < edges && i < e.to; k++) {
        const type = seek(72)
        if (type === 1) {
          const x0 = seek(10)
          const y0 = seek(20)
          const x1 = seek(11)
          const y1 = seek(21)
          if (join() === 'move') path.moveTo(x0, y0)
          else path.lineTo(x0, y0)
          path.lineTo(x1, y1)
        } else if (type === 2 || type === 3) {
          const cx = seek(10)
          const cy = seek(20)
          const mx = type === 3 ? seek(11) : 0
          const my = type === 3 ? seek(21) : 0
          const r = seek(40)
          const a0 = seek(50)
          const a1 = seek(51)
          const ccw = seek(73)
          // a clockwise edge stores its angles as on the mirrored arc
          const sweep = ccwSweep(a0, a1) * DEG * (ccw ? 1 : -1)
          const start = (ccw ? a0 : -a0) * DEG
          if (type === 2) path.arc(cx, cy, r, start, sweep, join())
          else path.ellipse(cx, cy, mx, my, -my * r, mx * r, start, sweep, join())
        } else if (type === 4) {
          const degree = seek(94)
          const rational = seek(73)
          seek(74)
          const knotCount = seek(95)
          const controlCount = seek(96)
          const knots: number[] = []
          for (let n = 0; n < knotCount && i < e.to; n++) knots.push(seek(40))
          const controls: number[] = []
          const weights: number[] = []
          for (let n = 0; n < controlCount && i < e.to; n++) {
            controls.push(seek(10), seek(20))
            if (rational && this.codes[i] === 42) weights.push(Number(this.values[i++]))
          }
          const points = sampleSpline(degree, controls, knots, weights, 32)
          for (let n = 0; n + 1 < points.length; n += 2)
            if (n === 0 && join() === 'move') path.moveTo(points[n]!, points[n + 1]!)
            else path.lineTo(points[n]!, points[n + 1]!)
        }
      }
      if (started) path.close()
    }
  }

  private label(
    e: Entity,
    context: Context,
    matrix: Matrix,
    at: [number, number],
    rotation: number,
    height: number,
    lines: string[],
    align: 0 | 1 | 2,
    spacing: number,
    /** the first baseline's offset from `at`, up along the text's own Y */
    rise: number,
    /** a fitted line's length along its baseline (Aligned, Fit) */
    length?: number,
  ) {
    this.count()
    const layer = this.layerFor(e, context)
    this.layers[layer]!.entities++
    const [a, b, c, d, ex, f] = matrix
    const cos = Math.cos(rotation)
    const sin = Math.sin(rotation)
    const lx = at[0] - sin * rise
    const ly = at[1] + cos * rise
    // the text's own X and Y axes through the matrix
    const ux = a * cos + c * sin
    const uy = b * cos + d * sin
    const vx = -a * sin + c * cos
    const vy = -b * sin + d * cos
    const up = Math.hypot(vx, vy) || 1
    const along = Math.hypot(ux, uy) || 1
    this.labels.push({
      layer,
      color: this.colorFor(e, context, layer),
      x: a * lx + c * ly + ex,
      y: b * lx + d * ly + f,
      height: height * up,
      rotation: Math.atan2(uy, ux),
      align,
      lines,
      spacing: spacing * up,
      ...(length === undefined ? {} : { length: length * along }),
      source: e.type as Label['source'],
    })
  }

  private text(e: Entity, context: Context) {
    const height = this.num(e, 40, 1)
    let horizontal = this.num(e, 72)
    let vertical = this.num(e, e.type === 'ATTRIB' ? 74 : 73)
    const text = plainText(String(this.get(e, 1, '')))
    if (!text.trim()) return
    // a caret line break (^J) starts a new line, a line and two thirds of a height down
    const lines = text.split('\n')
    const spacing = lines.length > 1 ? 5 / 3 : 1
    // Aligned (3) and Fit (5) run from the first point to the second, on the baseline:
    // Aligned scales the height to that length, Fit keeps it; either is drawn to the length
    if ((horizontal === 3 || horizontal === 5) && this.has(e, 11)) {
      const x = this.num(e, 10)
      const y = this.num(e, 20)
      const dx = this.num(e, 11) - x
      const dy = this.num(e, 21) - y
      const length = Math.hypot(dx, dy)
      if (length > 0) {
        const fitted = horizontal === 3 ? length / (Math.max(...lines.map(advances)) || 1) : height
        this.label(
          e,
          context,
          this.ocs(e, context),
          [x, y],
          Math.atan2(dy, dx),
          fitted,
          lines,
          0,
          fitted * spacing,
          0,
          length,
        )
        return
      }
    }
    // without a second point they start at the first; middle centres on the second
    if (horizontal === 3 || horizontal === 5) horizontal = vertical = 0
    if (horizontal === 4) {
      horizontal = 1
      vertical = 2
    }
    const second = (horizontal || vertical) && this.has(e, 11)
    const at: [number, number] = second
      ? [this.num(e, 11), this.num(e, 21)]
      : [this.num(e, 10), this.num(e, 20)]
    const rise = [0, 0.3, -0.5, -1][vertical] ?? 0
    this.label(
      e,
      context,
      this.ocs(e, context),
      at,
      this.num(e, 50) * DEG,
      height,
      lines,
      Math.min(2, Math.max(0, horizontal)) as 0 | 1 | 2,
      height * spacing,
      rise * height,
    )
  }

  private mtext(e: Entity, context: Context) {
    const height = this.num(e, 40, 1)
    let raw = ''
    for (let i = e.from + 1; i < e.to; i++) if (this.codes[i] === 3) raw += this.values[i]
    raw += String(this.get(e, 1, ''))
    const lines = mtextLines(raw)
    if (!lines.some((line) => line.trim())) return
    const rotation = this.has(e, 11)
      ? Math.atan2(this.num(e, 21), this.num(e, 11))
      : this.num(e, 50) * DEG
    const attach = Math.min(9, Math.max(1, this.num(e, 71, 1)))
    const spacing = ((height * 5) / 3) * (this.num(e, 44, 1) || 1)
    const row = Math.floor((attach - 1) / 3)
    const block = height + (lines.length - 1) * spacing
    const rise = [-height, block / 2 - height, (lines.length - 1) * spacing][row]!
    this.label(
      e,
      context,
      context.matrix,
      [this.num(e, 10), this.num(e, 20)],
      rotation,
      height,
      lines,
      ((attach - 1) % 3) as 0 | 1 | 2,
      spacing,
      rise,
    )
  }

  private extent(): Drawing['extent'] {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    const add = (x: number, y: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
    for (const shape of this.shapes) forEachPoint(shape.path, add)
    for (const label of this.labels) {
      // a capital's advance in Helvetica is about 0.65 em, and the em is the height / 0.718;
      // a wide (CJK, full-width) character is about one em
      const width = label.length ?? Math.max(...label.lines.map(advances)) * label.height
      const cos = Math.cos(label.rotation)
      const sin = Math.sin(label.rotation)
      const start = -width * (label.align / 2)
      const down = (label.lines.length - 1) * label.spacing
      for (const [u, v] of [
        [start, label.height],
        [start + width, label.height],
        [start, -down - label.height * 0.3],
        [start + width, -down - label.height * 0.3],
      ] as const)
        add(label.x + u * cos - v * sin, label.y + u * sin + v * cos)
    }
    if (minX <= maxX) return [minX, minY, maxX, maxY]
    const min = this.header.get('$EXTMIN')
    const max = this.header.get('$EXTMAX')
    const box = [min?.get(10), min?.get(20), max?.get(10), max?.get(20)].map(Number)
    if (box.every((n) => Number.isFinite(n) && Math.abs(n) < 1e19) && box[0]! <= box[2]!)
      return box as [number, number, number, number]
    return null
  }
}

/** degrees from `start` counterclockwise to `end`, in (0, 360] */
function ccwSweep(start: number, end: number): number {
  const sweep = (((end - start) % 360) + 360) % 360
  return sweep < 1e-9 ? 360 : sweep
}

function interleave(xs: number[], ys: number[]): number[] {
  const out: number[] = []
  for (let i = 0; i < Math.min(xs.length, ys.length); i++) out.push(xs[i]!, ys[i]!)
  return out
}

/** vertices [x, y, bulge to the next] as a path */
function polyline(path: PathBuilder, vertices: [number, number, number][], closed: boolean) {
  if (!vertices.length) return
  const [x0, y0] = vertices[0]!
  path.moveTo(x0, y0)
  for (let i = 1; i < vertices.length; i++) {
    const [px, py, bulge] = vertices[i - 1]!
    const [x, y] = vertices[i]!
    path.bulgeTo(px, py, x, y, bulge)
  }
  if (closed && vertices.length > 1) {
    const [px, py, bulge] = vertices[vertices.length - 1]!
    path.bulgeTo(px, py, x0, y0, bulge)
    path.close()
  }
}

/** every point of a path, control points included */
/** a line's width in text heights: wide characters one em, others a capital's advance */
const advances = (line: string): number => {
  let width = 0
  for (const char of line) width += WIDE.test(char) ? 1 / 0.718 : 0.95
  return width
}
/** East Asian wide and full-width characters: CJK, kana, hangul, full-width forms */
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]/u

export function forEachPoint(path: number[], visit: (x: number, y: number) => void): void {
  for (let i = 0; i < path.length;) {
    const op = path[i++]!
    const n = op === CURVE ? 3 : op === CLOSE ? 0 : 1
    for (let k = 0; k < n; k++, i += 2) visit(path[i]!, path[i + 1]!)
  }
}
