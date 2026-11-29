// SPDX-License-Identifier: Apache-2.0
/**
 * GladOffice's own models for the model library (docs/spec/scene3d.md, Model library, Our own
 * models): made by code here, no outside file, dedicated to the public domain with CC0 1.0
 * like the rest of the library. Pure: each model is a function that returns its GLB bytes,
 * the same bytes on every run.
 *
 * The stoneware bowl: a thrown bowl turned about Y (a lathe of its profile), 0.36 m across and
 * 0.16 m tall, on a ring foot. Two primitives: the unglazed clay of the foot, and the glaze
 * (a deep blue, after the namako glazes) over the rest, its colour per vertex: thinner where it
 * breaks at the rim (the iron of the body shows), deeper where it pools in the well, beaded in a
 * darker roll at its lower edge, with pale opal runs (seeded) down the outer wall. Faint throwing rings
 * ripple the outer wall.
 */
import { packGlb } from '../lib/glb.mjs'

export const PACK = {
  id: 'gladoffice-originals',
  name: 'GladOffice originals',
  source: 'gladoffice',
  url: 'https://github.com/gladoffice/gladoffice/tree/main/tools/model-library/sources',
  licenceText: `GladOffice originals

The models of this pack are made by GladOffice's own code
(tools/model-library/sources/gladoffice.mjs), from no outside model, picture or scan.

To the extent possible under law, the GladOffice authors have waived all copyright and
related or neighbouring rights to these models, dedicating them to the public domain under
Creative Commons Zero (CC0 1.0 Universal):
https://creativecommons.org/publicdomain/zero/1.0/
`,
}

/** a seeded random number generator (mulberry32) */
function random(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const lerp = (a, b, t) => a + (b - a) * t
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t))

/** a cubic Bézier in the profile plane, n + 1 points */
function bezier(p0, p1, p2, p3, n) {
  const out = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const u = 1 - t
    out.push(
      [0, 1].map(
        (k) =>
          u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k],
      ),
    )
  }
  return out
}

/**
 * The bowl's profile, [radius, y] in metres, from the foot's centre underneath round the rim to
 * the well's centre, as runs: smooth inside a run, a crease between two; each run is `clay` or
 * `glaze`.
 */
export function bowlProfile() {
  const WALL = 0.009
  // the outer wall, from the foot's top to the rim, with faint throwing rings
  const outer = bezier([0.082, 0.016], [0.13, 0.02], [0.183, 0.07], [0.18, 0.152], 44).map(
    ([r, y], i, all) => {
      const t = i / (all.length - 1)
      return [
        r + 0.0007 * Math.sin(t * Math.PI * 18) * smooth(0.05, 0.25, t) * smooth(1, 0.85, t),
        y,
      ]
    },
  )
  // the inner wall: the outer one offset by the wall's thickness, down to the well
  const plain = bezier([0.082, 0.016], [0.13, 0.02], [0.183, 0.07], [0.18, 0.152], 44)
  const inner = plain
    .map(([r, y], i) => {
      const a = plain[Math.max(0, i - 1)]
      const b = plain[Math.min(plain.length - 1, i + 1)]
      const tr = b[0] - a[0]
      const ty = b[1] - a[1]
      const len = Math.hypot(tr, ty) || 1
      // the inward normal of a curve going up and out
      return [r - (ty / len) * WALL, y + (tr / len) * WALL]
    })
    .filter(([r]) => r > 0.06)
    .reverse()
  // the rim: a rounded lip from the outer wall's top over to the inner wall's
  const [or, oy] = outer[outer.length - 1]
  const [ir, iy] = inner[0]
  const cr = (or + ir) / 2
  const cy = (oy + iy) / 2
  const rad = Math.hypot(or - ir, oy - iy) / 2
  const a0 = Math.atan2(oy - cy, or - cr)
  const lip = []
  for (let i = 1; i < 8; i++) {
    const a = a0 + (Math.PI * i) / 8
    lip.push([
      cr + rad * Math.cos(a),
      cy + rad * Math.sin(a) + 0.0012 * Math.sin((Math.PI * i) / 8),
    ])
  }
  // the well: from the inner wall's foot to the centre, slightly domed
  const [wr, wy] = inner[inner.length - 1]
  const well = []
  for (let i = 1; i <= 12; i++) {
    const t = i / 12
    well.push([wr * (1 - t), lerp(wy, 0.024, Math.sin((t * Math.PI) / 2))])
  }
  // the foot: a ring under the outer wall, its underside recessed
  const foot = [
    [0, 0.005],
    [0.058, 0.005],
    [0.062, 0.001],
    [0.066, 0],
    [0.078, 0],
    [0.082, 0.004],
    [0.083, 0.012],
    [0.082, 0.016],
  ]
  // where the glaze stops on the outer wall, just above the foot
  const GLAZE_FROM = 6
  const runs = [
    { part: 'clay', points: foot.slice(0, 3) },
    { part: 'clay', points: foot.slice(2, 4) },
    { part: 'clay', points: foot.slice(3, 5) },
    { part: 'clay', points: foot.slice(4).concat(outer.slice(1, GLAZE_FROM + 1)) },
    {
      part: 'glaze',
      points: outer.slice(GLAZE_FROM).concat(lip, inner, well),
    },
  ]
  return { runs, glazeEdge: outer[GLAZE_FROM][1], rim: oy }
}

const toLinear = (c) => c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))

/** The stoneware bowl's GLB bytes. */
export function stonewareBowl({ segments = 72 } = {}) {
  const { runs, glazeEdge, rim } = bowlProfile()
  const rand = random(35383)
  // seeded runs of glaze down the outer wall: an angle, a width and a length each
  const drips = Array.from({ length: 26 }, () => ({
    at: rand() * Math.PI * 2,
    width: 0.03 + rand() * 0.07,
    length: 0.2 + rand() * 0.6,
    depth: 0.4 + rand() * 0.6,
  }))
  const dripAt = (angle) => {
    let v = 0
    for (const d of drips) {
      let da = Math.abs(angle - d.at)
      da = Math.min(da, Math.PI * 2 - da)
      v = Math.max(v, d.depth * Math.exp(-((da / d.width) ** 2)) * d.length)
    }
    return v
  }
  const INSIDE = hex('#3a5a70')
  const POOL = hex('#1d3243')
  const BREAK = hex('#a8754e')
  const ROLL = hex('#203748')
  const OUTSIDE = hex('#36556b')
  const OPAL = hex('#9dbccb')
  const colourOf = (part, [r, y], inside, angle) => {
    if (part === 'clay') return [1, 1, 1]
    // the rim: the glaze thins and breaks to the body's iron
    const nearRim = smooth(rim - 0.012, rim + 0.002, y) * (inside ? smooth(0.15, 0.172, r) : 1)
    let c = inside ? INSIDE : OUTSIDE
    if (inside) c = mix(c, POOL, smooth(0.1, 0.0, r) * 0.85)
    else {
      // a darker roll where the glaze beads at its lower edge, and runs below the rim
      const h = (y - glazeEdge) / (rim - glazeEdge)
      c = mix(c, ROLL, smooth(0.12, 0.0, h) * 0.8)
      const drip = dripAt(angle)
      c = mix(c, OPAL, 0.5 * smooth(1 - drip, 1 - drip + 0.25, 1 - h) * smooth(0.05, 0.25, h))
    }
    return mix(c, BREAK, nearRim * 0.75)
  }

  const primitives = {
    clay: { pos: [], nrm: [], col: [], idx: [] },
    glaze: { pos: [], nrm: [], col: [], idx: [] },
  }
  for (const run of runs) {
    const prim = primitives[run.part]
    const pts = run.points
    const n = pts.length
    // smooth normals in the profile plane: the run's tangent turned outward
    const normals = pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)]
      const b = pts[Math.min(n - 1, i + 1)]
      const tr = b[0] - a[0]
      const ty = b[1] - a[1]
      const len = Math.hypot(tr, ty) || 1
      // the profile runs foot → outer wall → rim → inner wall → well: its right-hand normal
      // points out of the clay
      return [ty / len, -tr / len]
    })
    const base = prim.pos.length / 3
    for (let j = 0; j <= segments; j++) {
      const angle = (j / segments) * Math.PI * 2
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      for (let i = 0; i < n; i++) {
        const [r, y] = pts[i]
        const [nr, ny] = normals[i]
        prim.pos.push(r * cos, y, r * sin)
        prim.nrm.push(nr * cos, ny, nr * sin)
        // the inner wall and the well face the axis
        const inside = run.part === 'glaze' && nr < 0
        prim.col.push(...toLinear(colourOf(run.part, pts[i], inside, angle)))
      }
    }
    for (let j = 0; j < segments; j++)
      for (let i = 0; i < n - 1; i++) {
        const a = base + j * n + i
        const b = base + (j + 1) * n + i
        // wound so the front faces the profile's normal side
        prim.idx.push(a, a + 1, b, b, a + 1, b + 1)
      }
  }

  // one buffer: per primitive positions, normals, colours, indices
  const chunks = []
  let length = 0
  const bufferViews = []
  const accessors = []
  const view = (bytes, target) => {
    bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, target })
    chunks.push(bytes)
    length += bytes.length
    const gap = ((length + 3) & ~3) - length
    if (gap) {
      chunks.push(Buffer.alloc(gap))
      length += gap
    }
    return bufferViews.length - 1
  }
  const floats = (list) => Buffer.from(new Float32Array(list).buffer)
  const meshPrimitives = []
  const materials = [
    {
      name: 'Clay',
      pbrMetallicRoughness: {
        baseColorFactor: [...toLinear(hex('#b98a64')), 1],
        metallicFactor: 0,
        roughnessFactor: 0.92,
      },
    },
    {
      name: 'Blue glaze',
      pbrMetallicRoughness: {
        baseColorFactor: [1, 1, 1, 1],
        metallicFactor: 0,
        roughnessFactor: 0.32,
      },
    },
  ]
  for (const [m, key] of ['clay', 'glaze'].entries()) {
    const p = primitives[key]
    const count = p.pos.length / 3
    const min = [0, 1, 2].map((k) => Math.min(...p.pos.filter((_, i) => i % 3 === k)))
    const max = [0, 1, 2].map((k) => Math.max(...p.pos.filter((_, i) => i % 3 === k)))
    const round = (v) => Math.round(v * 1e6) / 1e6
    accessors.push({
      bufferView: view(floats(p.pos), 34962),
      componentType: 5126,
      count,
      type: 'VEC3',
      min: min.map(round),
      max: max.map(round),
    })
    accessors.push({
      bufferView: view(floats(p.nrm), 34962),
      componentType: 5126,
      count,
      type: 'VEC3',
    })
    const attributes = { POSITION: accessors.length - 2, NORMAL: accessors.length - 1 }
    if (key === 'glaze') {
      // RGB as unsigned shorts (dark linear colours band in bytes), each vertex padded to 8 bytes
      const padded = Buffer.alloc(count * 8)
      p.col.forEach((v, i) =>
        padded.writeUInt16LE(
          Math.round(Math.min(1, Math.max(0, v)) * 65535),
          Math.floor(i / 3) * 8 + (i % 3) * 2,
        ),
      )
      const v = view(padded, 34962)
      bufferViews[v].byteStride = 8
      accessors.push({ bufferView: v, componentType: 5123, normalized: true, count, type: 'VEC3' })
      attributes.COLOR_0 = accessors.length - 1
    }
    const index = count > 65535 ? new Uint32Array(p.idx) : new Uint16Array(p.idx)
    accessors.push({
      bufferView: view(Buffer.from(index.buffer), 34963),
      componentType: count > 65535 ? 5125 : 5123,
      count: p.idx.length,
      type: 'SCALAR',
    })
    meshPrimitives.push({ attributes, indices: accessors.length - 1, material: m })
  }
  const json = {
    asset: { version: '2.0', generator: 'GladOffice tools/model-library/sources/gladoffice.mjs' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Stoneware bowl', mesh: 0 }],
    meshes: [{ name: 'Stoneware bowl', primitives: meshPrimitives }],
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: length }],
  }
  return packGlb({ json, bin: Buffer.concat(chunks, length), resolve: () => null })
}

/** The pack's models, as the import tool puts them in the catalogue. */
export const MODELS = [
  {
    stem: 'stoneware-bowl',
    name: 'Stoneware bowl',
    tags: ['bowl', 'ceramics', 'pottery', 'kitchen', 'stoneware'],
    category: 'kitchen',
    make: () => stonewareBowl(),
  },
]
