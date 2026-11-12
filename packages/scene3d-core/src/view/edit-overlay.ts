// SPDX-License-Identifier: Apache-2.0
/**
 * Edit mode's overlay on the view (docs/spec/scene3d.md, Phase 2: modelling, Edit mode):
 * the edited mesh's vertices, edges and selected faces drawn over the document, picking of
 * the element under a canvas point, the projected vertices for box select, and the gizmo
 * on the selection's centre. `SceneView.editOverlay()` loads this module the first time
 * edit mode opens; the viewer never does. The picking parts are pure functions on
 * projected coordinates, tested without WebGL.
 *
 * What the camera cannot see is left out: a face turned away from the camera, and the
 * vertices and edges only such faces use (the overlay draws without the depth test, so
 * that lines and points never fight with the surface they lie on).
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  LineBasicMaterial,
  LineSegments,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Points,
  PointsMaterial,
  Quaternion,
  Euler,
  Vector3,
  type Camera,
  type Scene,
} from 'three'
import {
  edgeLoop,
  faceNormal,
  faceCentre,
  selectedEdges,
  selectedFaces,
  selectedVerts,
  triangulate,
  vertexCount,
  type EditMesh,
  type MeshSelection,
  type SelectMode,
} from '../mesh/index'
import type { OnTransform, Transform } from './gizmo'

type Vec3 = [number, number, number]

/** what the view lends the overlay */
export interface OverlayHost {
  readonly scene: Scene
  readonly canvas: HTMLCanvasElement
  /** the camera the frame is drawn from */
  camera(): Camera
  render(): void
  /** a colour token read with the theme */
  color(token: string): Color
  /** the view's gizmo on `object` (null: back on the selected node); drags go to `onTransform` */
  setEditGizmo(target: { object: Object3D; onTransform: OnTransform } | null): void
  /** a hook run before every frame, or null */
  onFrame(hook: ((camera: Camera) => void) | null): void
}

/** the element under a point */
export type EditPick =
  | { kind: 'vertex'; vertex: number }
  | { kind: 'edge'; edge: [number, number] }
  | { kind: 'face'; face: number }

/** a gizmo drag: the matrix to apply to the selected vertices (in the mesh's space, column-major), done at its end */
export type OnEditDrag = (matrix: number[], done: boolean) => void

/* ---------- pure parts ---------- */

/**
 * Each vertex's canvas point (CSS pixels from the corner) and depth (-1 near to 1 far):
 * three numbers per vertex. `matrix` takes the mesh's space to clip space (projection ×
 * view × world). A vertex behind the camera, or not in `visible`, is NaN.
 */
export function projectVertices(
  positions: ArrayLike<number>,
  matrix: Matrix4,
  width: number,
  height: number,
  visible?: ArrayLike<number>,
): Float32Array {
  const n = positions.length / 3
  const out = new Float32Array(3 * n).fill(NaN)
  const e = matrix.elements
  for (let i = 0; i < n; i++) {
    if (visible && !visible[i]) continue
    const x = positions[3 * i]!
    const y = positions[3 * i + 1]!
    const z = positions[3 * i + 2]!
    const w = e[3]! * x + e[7]! * y + e[11]! * z + e[15]!
    if (w <= 1e-9) continue
    const cx = (e[0]! * x + e[4]! * y + e[8]! * z + e[12]!) / w
    const cy = (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!) / w
    const cz = (e[2]! * x + e[6]! * y + e[10]! * z + e[14]!) / w
    out[3 * i] = ((cx + 1) / 2) * width
    out[3 * i + 1] = ((1 - cy) / 2) * height
    out[3 * i + 2] = cz
  }
  return out
}

/**
 * Which faces turn towards the camera (1) or away (0). `eye` is the camera's position in
 * the mesh's space, or null for an orthographic camera looking along `forward`.
 */
export function frontFaces(
  mesh: EditMesh,
  eye: Vec3 | null,
  forward: Vec3 = [0, 0, -1],
): Uint8Array {
  const out = new Uint8Array(mesh.faces.length)
  mesh.faces.forEach((f, i) => {
    const n = faceNormal(mesh, f)
    let d: Vec3 = forward
    if (eye) {
      const c = faceCentre(mesh, f)
      d = [c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]]
    }
    out[i] = n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < 0 ? 1 : 0
  })
  return out
}

/** the vertices the faces in `front` use (1) */
export function frontVertices(mesh: EditMesh, front: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(vertexCount(mesh))
  mesh.faces.forEach((f, i) => {
    if (front[i]) for (const v of f.v) out[v] = 1
  })
  return out
}

/** the edges of the faces in `front`, each once, smaller vertex first */
export function frontEdges(mesh: EditMesh, front: ArrayLike<number>): [number, number][] {
  const seen = new Set<string>()
  const out: [number, number][] = []
  mesh.faces.forEach((f, i) => {
    if (!front[i]) return
    for (let k = 0; k < f.v.length; k++) {
      const a = f.v[k]!
      const b = f.v[(k + 1) % f.v.length]!
      const e: [number, number] = a < b ? [a, b] : [b, a]
      const key = `${e[0]},${e[1]}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(e)
    }
  })
  return out
}

/** the vertex nearest to (x, y) within `threshold` pixels (the nearer one to the camera on a tie), or -1 */
export function nearestVertex(
  points: ArrayLike<number>,
  x: number,
  y: number,
  threshold: number,
): number {
  let best = -1
  let bestD = threshold
  let bestZ = Infinity
  for (let i = 0; i < points.length / 3; i++) {
    const px = points[3 * i]!
    if (Number.isNaN(px)) continue
    const d = Math.hypot(px - x, points[3 * i + 1]! - y)
    const z = points[3 * i + 2]!
    if (d < bestD - 1e-6 || (Math.abs(d - bestD) <= 1e-6 && z < bestZ)) {
      best = i
      bestD = d
      bestZ = z
    }
  }
  return best
}

/** the edge of `edges` nearest to (x, y) within `threshold` pixels, or null */
export function nearestEdge(
  points: ArrayLike<number>,
  edges: readonly [number, number][],
  x: number,
  y: number,
  threshold: number,
): [number, number] | null {
  let best: [number, number] | null = null
  let bestD = threshold
  for (const e of edges) {
    const ax = points[3 * e[0]]!
    const ay = points[3 * e[0] + 1]!
    const bx = points[3 * e[1]]!
    const by = points[3 * e[1] + 1]!
    if ([ax, ay, bx, by].some(Number.isNaN)) continue
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    const s = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0
    const d = Math.hypot(ax + dx * s - x, ay + dy * s - y)
    if (d <= bestD) {
      best = e
      bestD = d
    }
  }
  return best
}

/** the face in `front` whose projected outline holds (x, y), the nearest one by depth; or -1 */
export function faceAt(
  mesh: EditMesh,
  points: ArrayLike<number>,
  front: ArrayLike<number>,
  x: number,
  y: number,
): number {
  let best = -1
  let bestZ = Infinity
  mesh.faces.forEach((f, fi) => {
    if (!front[fi]) return
    let inside = false
    let z = 0
    for (let i = 0, j = f.v.length - 1; i < f.v.length; j = i++) {
      const xi = points[3 * f.v[i]!]!
      const yi = points[3 * f.v[i]! + 1]!
      const xj = points[3 * f.v[j]!]!
      const yj = points[3 * f.v[j]! + 1]!
      if (Number.isNaN(xi) || Number.isNaN(xj)) return
      z += points[3 * f.v[i]! + 2]!
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
    }
    z /= f.v.length
    if (inside && z < bestZ) {
      best = fi
      bestZ = z
    }
  })
  return best
}

/** the element of `mode` under (x, y): a vertex or an edge within `threshold` pixels, a face under the point */
export function pickElement(
  mesh: EditMesh,
  points: ArrayLike<number>,
  front: ArrayLike<number>,
  mode: SelectMode,
  x: number,
  y: number,
  threshold = 8,
): EditPick | null {
  if (mode === 'vertex') {
    const vertex = nearestVertex(points, x, y, threshold)
    return vertex < 0 ? null : { kind: 'vertex', vertex }
  }
  if (mode === 'edge') {
    const edge = nearestEdge(points, frontEdges(mesh, front), x, y, threshold)
    return edge ? { kind: 'edge', edge } : null
  }
  const face = faceAt(mesh, points, front, x, y)
  return face < 0 ? null : { kind: 'face', face }
}

/** a pick as a selection of its mode; Alt on an edge gives its loop */
export function pickSelection(mesh: EditMesh, pick: EditPick, loop = false): MeshSelection {
  if (pick.kind === 'vertex') return { mode: 'vertex', verts: [pick.vertex] }
  if (pick.kind === 'face') return { mode: 'face', faces: [pick.face] }
  return { mode: 'edge', edges: loop ? edgeLoop(mesh, ...pick.edge) : [pick.edge] }
}

/** the transform matrix's 16 numbers (column-major) of a gizmo drag, in the mesh's space */
export function dragMatrix(centre: Vec3, transform: Transform, meshToWorld: Matrix4): number[] {
  const start = new Matrix4().makeTranslation(...centre)
  const now = new Matrix4().compose(
    new Vector3(...transform.position),
    new Quaternion().setFromEuler(
      new Euler(...(transform.rotation.map((d) => MathUtils.degToRad(d)) as Vec3), 'XYZ'),
    ),
    new Vector3(...transform.scale),
  )
  const world = now.multiply(start.invert())
  return meshToWorld
    .clone()
    .invert()
    .multiply(world)
    .multiply(meshToWorld)
    .elements.map((v) => (Math.abs(v) < 1e-12 ? 0 : v))
}

/* ---------- the overlay ---------- */

export class EditOverlay {
  private readonly group = new Object3D()
  private readonly points: Points
  private readonly lines: LineSegments
  private readonly faces: Mesh
  /** the gizmo's handle, at the selection's centre */
  private readonly proxy = new Object3D()
  private target: Object3D | null = null
  private mesh: EditMesh | null = null
  private selection: MeshSelection | null = null
  private front: Uint8Array = new Uint8Array(0)
  private projected: Float32Array = new Float32Array(0)
  private seen = ''
  private centre: Vec3 = [0, 0, 0]
  private dragging = false
  private drag: OnEditDrag | null = null
  private accent = new Color()
  private neutral = new Color()

  constructor(
    private readonly host: OverlayHost,
    private readonly accentToken = '--accent',
  ) {
    const noPick = () => {}
    this.points = new Points(
      new BufferGeometry(),
      new PointsMaterial({ size: 7, sizeAttenuation: false, vertexColors: true, depthTest: false }),
    )
    this.lines = new LineSegments(
      new BufferGeometry(),
      new LineBasicMaterial({ vertexColors: true, depthTest: false }),
    )
    this.faces = new Mesh(
      new BufferGeometry(),
      new MeshBasicMaterial({
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    )
    for (const o of [this.points, this.lines, this.faces]) {
      o.raycast = noPick
      o.renderOrder = 10
      o.frustumCulled = false
      this.group.add(o)
    }
    this.group.matrixAutoUpdate = false
    this.group.raycast = noPick
    host.scene.add(this.group, this.proxy)
    host.onFrame((camera) => this.frame(camera))
  }

  /** shows `mesh` (the geometry of `target`, a mesh in the document) with `selection`; null hides it */
  show(target: Object3D | null, mesh: EditMesh | null, selection: MeshSelection | null) {
    this.target = target
    this.mesh = target ? mesh : null
    this.selection = selection
    this.accent = this.host.color(this.accentToken)
    this.neutral = this.host.color('--text-muted')
    this.seen = ''
    if (!this.dragging) this.placeGizmo()
    this.host.render()
  }

  /** the element of `mode` under a canvas point (CSS pixels), or null */
  pick(x: number, y: number, mode: SelectMode, threshold = 8): EditPick | null {
    if (!this.mesh) return null
    this.update(this.host.camera())
    return pickElement(this.mesh, this.projected, this.front, mode, x, y, threshold)
  }

  /** a pick as a selection of its mode; with `loop` an edge gives its edge loop (Alt+click) */
  selectionOf(pick: EditPick, loop = false): MeshSelection | null {
    return this.mesh ? pickSelection(this.mesh, pick, loop) : null
  }

  /** each vertex's canvas point, two numbers per vertex (NaN for one the camera cannot see), for box select */
  projectedPoints(): Float32Array {
    if (!this.mesh) return new Float32Array(0)
    this.update(this.host.camera())
    const n = this.projected.length / 3
    const out = new Float32Array(2 * n)
    for (let i = 0; i < n; i++) {
      out[2 * i] = this.projected[3 * i]!
      out[2 * i + 1] = this.projected[3 * i + 1]!
    }
    return out
  }

  /** gizmo drags on the selection go to `listener` (null: no gizmo) */
  onDrag(listener: OnEditDrag | null) {
    this.drag = listener
    this.placeGizmo()
  }

  /** the gizmo on the selection's centre while there is a selection and a listener */
  private placeGizmo() {
    const mesh = this.mesh
    const verts = mesh && this.selection ? selectedVerts(mesh, this.selection) : []
    if (!mesh || !this.target || !this.drag || !verts.length) {
      this.host.setEditGizmo(null)
      return
    }
    const c = new Vector3()
    for (const v of verts) c.add(new Vector3().fromArray(mesh.positions, 3 * v))
    c.divideScalar(verts.length)
    this.target.updateWorldMatrix(true, false)
    c.applyMatrix4(this.target.matrixWorld)
    this.centre = c.toArray() as Vec3
    this.proxy.position.copy(c)
    this.proxy.quaternion.identity()
    this.proxy.scale.set(1, 1, 1)
    this.proxy.updateMatrixWorld()
    this.host.setEditGizmo({
      object: this.proxy,
      onTransform: (_id, transform, done) => {
        this.dragging = !done
        if (!this.target) return
        this.drag?.(dragMatrix(this.centre, transform, this.target.matrixWorld), done)
        if (done) this.placeGizmo()
      },
    })
  }

  /** before a frame: follow the target and redraw what the camera sees */
  private frame(camera: Camera) {
    this.group.visible = Boolean(this.mesh && this.target)
    if (!this.mesh || !this.target) return
    this.update(camera)
  }

  /** visibility and projection for `camera`, rebuilt when the camera, the target or the mesh moved */
  private update(camera: Camera) {
    const mesh = this.mesh
    const target = this.target
    if (!mesh || !target) return
    target.updateWorldMatrix(true, false)
    camera.updateMatrixWorld()
    const w = Math.max(1, this.host.canvas.clientWidth)
    const h = Math.max(1, this.host.canvas.clientHeight)
    const key = [
      ...camera.matrixWorld.elements,
      ...camera.projectionMatrix.elements,
      ...target.matrixWorld.elements,
      w,
      h,
    ].join()
    if (key === this.seen) return
    this.seen = key
    this.group.matrix.copy(target.matrixWorld)
    this.group.matrixWorldNeedsUpdate = true
    const toLocal = target.matrixWorld.clone().invert()
    const ortho = (camera as Camera & { isOrthographicCamera?: boolean }).isOrthographicCamera
    const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld).applyMatrix4(toLocal)
    const forward = new Vector3(0, 0, -1)
      .transformDirection(camera.matrixWorld)
      .transformDirection(toLocal)
    this.front = frontFaces(mesh, ortho ? null : (eye.toArray() as Vec3), forward.toArray() as Vec3)
    const clip = new Matrix4()
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(target.matrixWorld)
    this.projected = projectVertices(mesh.positions, clip, w, h, frontVertices(mesh, this.front))
    this.draw(mesh)
  }

  /** the points, lines and tinted faces for the faces that turn to the camera */
  private draw(mesh: EditMesh) {
    const sel = this.selection ?? { mode: 'vertex' as const }
    const on = new Set(selectedVerts(mesh, sel))
    const onEdges = new Set(selectedEdges(mesh, sel).map(([a, b]) => `${a},${b}`))
    const visible = frontVertices(mesh, this.front)
    const colour = (selected: boolean) => (selected ? this.accent : this.neutral)
    const p = mesh.positions

    const pp: number[] = []
    const pc: number[] = []
    if (sel.mode === 'vertex')
      for (let v = 0; v < visible.length; v++) {
        if (!visible[v]) continue
        pp.push(p[3 * v]!, p[3 * v + 1]!, p[3 * v + 2]!)
        colour(on.has(v)).toArray(pc, pc.length)
      }
    setPoints(this.points.geometry, pp, pc)

    const lp: number[] = []
    const lc: number[] = []
    for (const [a, b] of frontEdges(mesh, this.front)) {
      const c = colour(onEdges.has(`${a},${b}`))
      lp.push(p[3 * a]!, p[3 * a + 1]!, p[3 * a + 2]!, p[3 * b]!, p[3 * b + 1]!, p[3 * b + 2]!)
      c.toArray(lc, lc.length)
      c.toArray(lc, lc.length)
    }
    setPoints(this.lines.geometry, lp, lc)

    const fp: number[] = []
    for (const fi of selectedFaces(mesh, sel)) {
      const f = mesh.faces[fi]
      if (!f || !this.front[fi]) continue
      for (const k of triangulate(mesh, f.v)) {
        const v = f.v[k]!
        fp.push(p[3 * v]!, p[3 * v + 1]!, p[3 * v + 2]!)
      }
    }
    setPoints(this.faces.geometry, fp, null)
    ;(this.faces.material as MeshBasicMaterial).color.copy(this.accent)
  }

  dispose() {
    this.host.onFrame(null)
    this.host.setEditGizmo(null)
    this.host.scene.remove(this.group, this.proxy)
    for (const o of [this.points, this.lines, this.faces]) {
      o.geometry.dispose()
      ;(o.material as PointsMaterial).dispose()
    }
    this.host.render()
  }
}

function setPoints(g: BufferGeometry, positions: number[], colors: number[] | null) {
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  if (colors) g.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
  g.computeBoundingSphere()
}
