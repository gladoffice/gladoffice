// SPDX-License-Identifier: Apache-2.0
/**
 * The view the 3D viewer and the 3D editor share (docs/spec/scene3d.md, The view;
 * docs/spec/viewers.md, 3D model): three.js's WebGL renderer drawing on demand, orbit, pan
 * and zoom (mouse, touch and keys), a neutral light rig, the grid and axes, wireframe and
 * Reset view. Its background and grid colours are the theme's tokens. It shows a root it
 * never owns: whoever made the root disposes it (`disposeObject` of `./io`).
 *
 * The editor's additions come through options and methods: looking through a scene camera,
 * picking, the selection outline, the gizmo (its module loads on first use), the scene's
 * own lights in place of the rig, and helpers for lights and cameras. Those parts that need
 * no renderer are in `./pick` and tested there.
 */
import {
  AxesHelper,
  Box3,
  BoxHelper,
  CameraHelper,
  Color,
  DirectionalLight,
  DirectionalLightHelper,
  GridHelper,
  Group,
  HemisphereLight,
  Mesh,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PointLightHelper,
  Scene,
  ShadowMaterial,
  Sphere,
  SpotLightHelper,
  Vector3,
  WebGLRenderer,
  type Camera,
  type Light,
  type Material,
  type Object3D,
  type PointLight,
  type SpotLight,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { materialsOf } from '../io/dispose'
import type { EditOverlay } from './edit-overlay'
import type { Gizmo, GizmoMode, OnTransform } from './gizmo'
import {
  besideOthers,
  findNode,
  frameBox,
  frameDistance,
  groundCenterOf,
  lightAndCameraNodes,
  pickAt,
  selectionChange,
  shown,
} from './pick'
import { castsMeshShadow, castsShadow, fitShadow, RIG, type ShadowLight } from './rig'

export interface SceneViewOptions {
  /** the neutral rig (default), or only the scene's own lights */
  lights?: 'rig' | 'scene'
  /** draw helpers for the scene's lights and cameras (the editor) */
  helpers?: boolean
  /** a fixed ground grid at y = 0 and framing of the whole scene (the editor) */
  ground?: boolean
  /** a gizmo drag: the node's local transform, `done` at its end */
  onTransform?: OnTransform
  /** the CSS colour token of the selection outline, read with the theme (default `--accent`) */
  accent?: string
  /** the orbit's arrow keys on the canvas (default on; the editor turns them off) */
  keys?: boolean
}

/** Solid, Wireframe, or Rendered: solid with soft shadows (scene3d.md, Toolbar) */
export type Shading = 'solid' | 'wireframe' | 'rendered'

export type ViewDirection = 'front' | 'right' | 'top'

const DIRECTIONS: Record<ViewDirection, Vector3> = {
  front: new Vector3(0, 0, 1),
  right: new Vector3(1, 0, 0),
  // a hair off the pole, where the orbit's up vector is undefined
  top: new Vector3(0, 1, 1e-4).normalize(),
}

type Helper = Object3D & { update?: () => void; dispose(): void }

/** the gizmo's id while it holds edit mode's selection */
const EDIT_GIZMO = '\u0000edit'

/**
 * A renderer of its own for a model's KTX2 textures where no view exists yet (the editor
 * opens its file before its view): `./io` picks the GPU format with it. The textures it
 * transcodes suit every renderer of this device; `dispose` gives its context back. Throws
 * without WebGL.
 */
export function transcoder(): { renderer: WebGLRenderer; dispose(): void } {
  const renderer = new WebGLRenderer()
  return {
    renderer,
    dispose() {
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}

export class SceneView {
  readonly canvas: HTMLCanvasElement
  /** the view's renderer, read-only: `./io` transcodes KTX2 textures for it */
  readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(45, 1, 0.01, 1000)
  private readonly controls: OrbitControls
  private readonly axes: AxesHelper
  private readonly rig: Object3D[]
  private grid: GridHelper | null = null
  private readonly center = new Vector3()
  private radius = 1
  private floor = 0
  private showGrid = true
  private pending = 0
  private readonly cleanups: (() => void)[] = []
  private looking: Camera | null = null
  private selected: string[] = []
  private readonly boxes = new Map<string, BoxHelper>()
  private readonly helpers = new Map<string, { object: Object3D; helper: Helper }>()
  /** read from the theme's token when attached */
  private accent = new Color()
  /** the theme's canvas colour, and the scene's own background over it when set */
  private canvasColor = new Color()
  private sceneBackground: string | null = null
  private snapSteps: [number | null, number | null] = [null, null]
  private shading: Shading = 'solid'
  private shadowCatcher: Mesh | null = null
  private gizmoMode: GizmoMode | null = null
  private gizmoTool: Gizmo | null = null
  private gizmoLoad: Promise<Gizmo> | null = null
  /** edit mode (Phase 2: modelling): the gizmo's handle and the overlay's frame hook */
  private editGizmo: { object: Object3D; onTransform: OnTransform } | null = null
  private frameHook: ((camera: Camera) => void) | null = null

  /**
   * Throws when the browser has no WebGL. Without a root the view shows an empty group of
   * its own (`root`), which a model can join once it is read with the view's renderer.
   */
  constructor(
    private readonly model: Object3D = new Group(),
    private readonly options: SceneViewOptions = {},
  ) {
    this.renderer = new WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1))
    this.canvas = this.renderer.domElement
    this.canvas.tabIndex = 0
    this.scene.add(model)
    // neutral lights: sky and ground, and a key light from the camera
    const sky = new HemisphereLight(RIG.sky, RIG.groundColor, RIG.hemisphere)
    const key = new DirectionalLight(0xffffff, RIG.key)
    key.position.copy(RIG.keyOffset)
    key.shadow.mapSize.set(RIG.shadowMap, RIG.shadowMap)
    this.rig = [sky, key]
    this.scene.add(sky)
    this.camera.add(key)
    this.scene.add(this.camera)
    this.setLights(options.lights ?? 'rig')

    this.axes = new AxesHelper(1)
    this.axes.visible = false
    this.scene.add(this.axes)

    this.controls = new OrbitControls(this.camera, this.canvas)
    this.controls.addEventListener('change', () => this.render())
    // arrows pan (with Shift, Ctrl or ⌘ they orbit), unless the editor uses them; + and - zoom
    if (options.keys !== false) this.controls.listenToKeyEvents(this.canvas)
    const zoomKeys = (e: KeyboardEvent) => {
      if (this.looking) return
      const scale = e.key === '+' || e.key === '=' ? 0.9 : e.key === '-' || e.key === '_' ? 1.1 : 0
      if (!scale) return
      e.preventDefault()
      const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(scale)
      this.camera.position.copy(this.controls.target).add(offset)
      this.controls.update()
    }
    this.canvas.addEventListener('keydown', zoomKeys)
    this.cleanups.push(() => this.canvas.removeEventListener('keydown', zoomKeys))
    if (options.helpers) this.syncHelpers()
    this.resetView()
  }

  /** the centre, size and floor of the shown objects (or of `objects`; a light or camera by its place) */
  private measure(objects: Object3D[] = [this.model]) {
    const box = frameBox(objects, this.model)
    if (box.isEmpty()) {
      this.center.set(0, 0, 0)
      this.radius = this.options.ground ? 3 : 1
      this.floor = 0
      return
    }
    const sphere = box.getBoundingSphere(new Sphere())
    this.center.copy(sphere.center)
    this.radius = sphere.radius || 1
    this.floor = box.min.y
  }

  /** the canvas fills `host`, which also gives the theme's colours */
  attach(host: HTMLElement) {
    host.append(this.canvas)
    const resize = () => {
      const w = Math.max(1, host.clientWidth)
      const h = Math.max(1, host.clientHeight)
      this.renderer.setSize(w, h, false)
      this.camera.aspect = w / h
      this.camera.updateProjectionMatrix()
      this.render()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    const theme = () => this.setColors(host)
    const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)')
    media?.addEventListener('change', theme)
    const attributes = new MutationObserver(theme)
    attributes.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    })
    this.cleanups.push(() => {
      observer.disconnect()
      media?.removeEventListener('change', theme)
      attributes.disconnect()
      this.canvas.remove()
    })
    theme()
    resize()
  }

  /** the background, grid and selection in the theme's colours, read from its tokens */
  private setColors(host: HTMLElement) {
    const probe = document.createElement('span')
    host.append(probe)
    const read = (token: string, fallback = '--text') => {
      probe.style.color = `var(${token}, var(${fallback}))`
      return new Color().setStyle(getComputedStyle(probe).color)
    }
    this.canvasColor = read('--canvas')
    this.showBackground()
    const line = read('--border-strong')
    const center = read('--text-muted')
    this.accent = read(this.options.accent ?? '--accent')
    probe.remove()
    for (const box of this.boxes.values())
      (box.material as Material & { color: Color }).color.copy(this.accent)
    if (this.grid) {
      this.scene.remove(this.grid)
      this.grid.dispose()
    }
    if (this.options.ground) {
      this.grid = new GridHelper(20, 20, center, line)
    } else {
      this.grid = new GridHelper(this.radius * 4, 20, center, line)
      this.grid.position.set(this.center.x, this.floor, this.center.z)
    }
    this.grid.visible = this.showGrid
    this.scene.add(this.grid)
    this.render()
  }

  /**
   * The scene's background colour (`#rrggbb`) behind the view, or null for the theme's
   * canvas colour (the editor: Scene › Background)
   */
  setBackground(color: string | null) {
    this.sceneBackground = color
    this.showBackground()
    this.render()
  }

  private showBackground() {
    this.scene.background = this.sceneBackground
      ? new Color(this.sceneBackground)
      : this.canvasColor
  }

  /** the camera the view draws from now: the orbit camera, or the scene camera looked through */
  currentCamera(): Camera {
    return this.viewCamera()
  }

  /** what the view shows */
  get root(): Object3D {
    return this.model
  }

  /**
   * The whole scene in view. It measures the scene again, so a model added to the root
   * after the view was made (the viewer loads it with the view's renderer) is framed and
   * gets axes of its size.
   */
  resetView() {
    this.measure()
    if (!this.options.ground) {
      this.axes.scale.setScalar(this.radius * 1.2)
      this.axes.position.set(this.center.x, this.floor, this.center.z)
    }
    this.place(new Vector3(1, 0.7, 1.2).normalize())
  }

  /** the orbit camera looking at the measured centre from `direction` */
  private place(direction: Vector3) {
    const r = this.radius
    this.camera.near = r / 100
    this.camera.far = Math.max(r * 100, this.options.ground ? 1000 : 0)
    // the editor fits the shorter side with room around; the viewer keeps its close view
    const distance = this.options.ground
      ? frameDistance(r, this.camera.fov, this.camera.aspect)
      : r * 2.6
    this.camera.position.copy(this.center).add(direction.clone().multiplyScalar(distance))
    this.camera.updateProjectionMatrix()
    this.controls.target.copy(this.center)
    this.controls.update()
    this.render()
  }

  /** the free camera looking from the front, the right or the top */
  setView(direction: ViewDirection) {
    this.setCamera(null)
    this.place(DIRECTIONS[direction])
  }

  /** the free camera framing the nodes `ids` (all of the scene when empty), from where it looks */
  frame(ids: readonly string[] = this.selected) {
    const objects = ids.map((id) => findNode(this.model, id)).filter((o): o is Object3D => !!o)
    this.measure(objects.length ? objects : [this.model])
    const direction = this.camera.position.clone().sub(this.controls.target).normalize()
    this.setCamera(null)
    this.place(direction.lengthSq() ? direction : new Vector3(0, 0, 1))
  }

  /** Solid, Wireframe, or Rendered: soft shadows from the key light and the scene's lights */
  /** the view draws the model's materials as lines (setWireframe) */
  private wireframe = false

  setShading(shading: Shading) {
    this.shading = shading
    this.setWireframe(shading === 'wireframe')
    const shadows = shading === 'rendered'
    this.renderer.shadowMap.enabled = shadows
    this.renderer.shadowMap.type = PCFShadowMap
    const key = this.rig.find((o) => (o as DirectionalLight).isDirectionalLight)
    if (key) key.castShadow = shadows
    if (shadows && this.options.ground && !this.shadowCatcher) {
      this.shadowCatcher = new Mesh(
        new PlaneGeometry(200, 200),
        new ShadowMaterial({ opacity: RIG.groundShadow }),
      )
      this.shadowCatcher.rotation.x = -Math.PI / 2
      this.shadowCatcher.receiveShadow = true
      this.shadowCatcher.raycast = () => {}
      this.scene.add(this.shadowCatcher)
    }
    if (this.shadowCatcher) this.shadowCatcher.visible = shadows
    if (!shadows)
      this.model.traverse((o) => {
        if ((o as Mesh).isMesh) o.castShadow = o.receiveShadow = false
      })
    // the materials compile again with or without shadow maps
    for (const m of materialsOf(this.model)) m.needsUpdate = true
    this.render()
  }

  /** before a Rendered frame: meshes cast and receive, shadow cameras fit the scene */
  private prepareShadows() {
    const box = new Box3().expandByObject(this.model)
    const sphere = box.isEmpty()
      ? new Sphere(new Vector3(), 1)
      : box.getBoundingSphere(new Sphere())
    if (!sphere.radius) sphere.radius = 1
    const lights: ShadowLight[] = []
    this.model.traverse((o) => {
      if ((o as Mesh).isMesh) {
        o.castShadow = castsMeshShadow(o as Mesh)
        o.receiveShadow = true
      }
      if (castsShadow(o)) lights.push(o)
    })
    const key = this.rig.find((o) => (o as DirectionalLight).isDirectionalLight) as
      DirectionalLight | undefined
    if (key?.visible) {
      // the camera's key light, aimed at the scene's centre
      key.target.position.copy(sphere.center)
      key.target.updateMatrixWorld()
      lights.push(key)
    }
    for (const light of lights) {
      light.updateMatrixWorld()
      fitShadow(light, sphere)
    }
    if (this.shadowCatcher) this.shadowCatcher.position.y = box.isEmpty() ? 0 : box.min.y
  }

  /**
   * Wireframe is the view's: the materials show it only while this view draws, so a save,
   * a render, an export or a snapshot made meanwhile sees them as they are (the GLB
   * exporter would write lines)
   */
  setWireframe(on: boolean) {
    this.wireframe = on
    this.render()
  }

  setGrid(on: boolean) {
    this.showGrid = on
    if (this.grid) this.grid.visible = on
    this.render()
  }

  setAxes(on: boolean) {
    this.axes.visible = on
    this.render()
  }

  /** the neutral rig, or only the scene's own lights */
  setLights(mode: 'rig' | 'scene') {
    for (const light of this.rig) light.visible = mode === 'rig'
    this.render()
  }

  /** look through a scene camera, or (null) the free orbit camera */
  setCamera(camera: Camera | null) {
    this.looking = camera
    this.controls.enabled = !camera
    this.gizmoTool?.setCamera(this.viewCamera())
    this.render()
  }

  /** the id of the nearest node under a canvas point (CSS pixels from its corner), or null */
  pick(x: number, y: number): string | null {
    const targets = [this.model, ...[...this.helpers.values()].map((h) => h.helper)]
    this.scene.updateMatrixWorld()
    return pickAt(
      this.viewCamera(),
      targets,
      x,
      y,
      this.canvas.clientWidth,
      this.canvas.clientHeight,
    )
  }

  /** outlines the nodes `ids` and puts the gizmo on the first */
  select(ids: readonly string[]) {
    const { add, remove, ids: next } = selectionChange(this.selected, ids)
    for (const id of remove) {
      const box = this.boxes.get(id)
      if (!box) continue
      this.scene.remove(box)
      box.dispose()
      this.boxes.delete(id)
    }
    for (const id of add) {
      const object = findNode(this.model, id)
      if (!object) continue
      const box = new BoxHelper(object, this.accent)
      box.userData.gdHelperFor = id
      box.raycast = () => {}
      this.boxes.set(id, box)
      this.scene.add(box)
    }
    this.selected = next
    this.updateGizmo()
    this.render()
  }

  /** the gizmo on the selection: move, rotate or scale, or none */
  async gizmo(mode: GizmoMode | null): Promise<void> {
    this.gizmoMode = mode
    if (mode && !this.gizmoTool) {
      this.gizmoLoad ??= import('./gizmo').then(
        ({ Gizmo }) =>
          new Gizmo(
            this.viewCamera(),
            this.canvas,
            this.scene,
            (id, transform, done) =>
              id === EDIT_GIZMO
                ? this.editGizmo?.onTransform(id, transform, done)
                : this.options.onTransform?.(id, transform, done),
            (dragging) => (this.controls.enabled = !dragging && !this.looking),
            () => this.render(),
          ),
      )
      this.gizmoTool = await this.gizmoLoad
      this.gizmoTool.snap(...this.snapSteps)
    }
    this.updateGizmo()
    this.render()
  }

  /** snapping for the gizmo: metres and degrees, or null for none */
  snap(move: number | null, rotate: number | null) {
    this.snapSteps = [move, rotate]
    this.gizmoTool?.snap(move, rotate)
  }

  private updateGizmo() {
    if (!this.gizmoTool) return
    if (this.editGizmo) {
      const target = { id: EDIT_GIZMO, object: this.editGizmo.object }
      return this.gizmoTool.set(this.gizmoMode ?? 'move', this.gizmoMode ? target : null)
    }
    const id = this.selected[0]
    const object = id ? findNode(this.model, id) : undefined
    this.gizmoTool.set(
      this.gizmoMode ?? 'move',
      this.gizmoMode && id && object ? { id, object } : null,
    )
  }

  /** after the document changed: outlines, helpers and the gizmo follow it; then a frame */
  refresh() {
    if (this.options.helpers) this.syncHelpers()
    for (const [id, box] of this.boxes) {
      const object = findNode(this.model, id)
      if (object) box.setFromObject(object)
      else {
        this.scene.remove(box)
        box.dispose()
        this.boxes.delete(id)
      }
    }
    this.selected = this.selected.filter((id) => this.boxes.has(id))
    this.updateGizmo()
    this.render()
  }

  /** a helper for each light and camera node of the scene, drawn in the editor only */
  private syncHelpers() {
    const nodes = new Map(
      lightAndCameraNodes(this.model).map((o) => [o.userData.gd.id as string, o]),
    )
    for (const [id, { object, helper }] of this.helpers)
      if (nodes.get(id) !== object) {
        this.scene.remove(helper)
        helper.dispose()
        this.helpers.delete(id)
      }
    for (const [id, object] of nodes) {
      if (this.helpers.has(id)) continue
      const helper = makeHelper(object)
      if (!helper) continue
      helper.userData.gdHelperFor = id
      this.helpers.set(id, { object, helper })
      this.scene.add(helper)
    }
  }

  focus() {
    this.canvas.focus()
  }

  /** where on x a new object goes to stand beside what it would stand in, or null */
  beside(id: string): number | null {
    const added = findNode(this.model, id)
    return added ? besideOthers(added, this.model) : null
  }

  /** the view's centre on the ground (y = 0): where a library model is added */
  groundCenter(): [number, number, number] {
    return groundCenterOf(this.viewCamera(), this.looking ? undefined : this.controls.target)
  }

  /** the camera the frame is drawn from: the scene camera looked through, fitted to the canvas */
  private viewCamera(): Camera {
    const source = this.looking
    if (!source) return this.camera
    source.updateWorldMatrix(true, false)
    const view = source.clone()
    source.matrixWorld.decompose(view.position, view.quaternion, view.scale)
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight) || 1
    if ((view as PerspectiveCamera).isPerspectiveCamera) (view as PerspectiveCamera).aspect = aspect
    else {
      const o = view as OrthographicCamera
      const half = (o.top - o.bottom) / 2
      o.left = -half * aspect
      o.right = half * aspect
    }
    ;(view as PerspectiveCamera).updateProjectionMatrix()
    view.updateMatrixWorld(true)
    return view
  }

  /** one frame, drawn at the next animation frame */
  render() {
    if (this.pending) return
    this.pending = requestAnimationFrame(() => {
      this.pending = 0
      this.scene.updateMatrixWorld()
      if (this.shading === 'rendered') this.prepareShadows()
      for (const { object, helper } of this.helpers.values()) {
        helper.visible = shown(object, this.model.parent)
        helper.update?.()
      }
      for (const [id, box] of this.boxes) {
        const object = findNode(this.model, id)
        if (object) box.setFromObject(object)
      }
      const camera = this.viewCamera()
      this.frameHook?.(camera)
      const wire = this.wireframe
        ? [...materialsOf(this.model)].filter(
            (m): m is Material & { wireframe: boolean } => 'wireframe' in m && !m.wireframe,
          )
        : []
      for (const m of wire) m.wireframe = true
      try {
        this.renderer.render(this.scene, camera)
      } finally {
        for (const m of wire) m.wireframe = false
      }
    })
  }

  /** edit mode's overlay (scene3d.md, Phase 2: modelling): its module loads on first use */
  async editOverlay(): Promise<EditOverlay> {
    const { EditOverlay } = await import('./edit-overlay')
    return new EditOverlay(
      {
        scene: this.scene,
        canvas: this.canvas,
        camera: () => this.viewCamera(),
        render: () => this.render(),
        color: (token) => this.color(token),
        setEditGizmo: (target) => {
          this.editGizmo = target
          this.updateGizmo()
          this.render()
        },
        onFrame: (hook) => (this.frameHook = hook),
      },
      this.options.accent ?? '--accent',
    )
  }

  /** a colour token as the canvas's host shows it */
  private color(token: string): Color {
    const host = this.canvas.parentElement
    if (!host) return new Color(0x888888)
    const probe = document.createElement('span')
    probe.style.color = `var(${token}, var(--text))`
    host.append(probe)
    const color = new Color().setStyle(getComputedStyle(probe).color)
    probe.remove()
    return color
  }

  dispose() {
    cancelAnimationFrame(this.pending)
    for (const cleanup of this.cleanups) cleanup()
    this.gizmoTool?.dispose()
    this.controls.dispose()
    this.grid?.dispose()
    this.axes.dispose()
    if (this.shadowCatcher) {
      this.shadowCatcher.geometry.dispose()
      ;(this.shadowCatcher.material as Material).dispose()
    }
    for (const box of this.boxes.values()) box.dispose()
    for (const { helper } of this.helpers.values()) helper.dispose()
    this.scene.remove(this.model)
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}

/** the three.js helper drawing a light or a camera */
function makeHelper(object: Object3D): Helper | null {
  const light = object as Light & {
    isSpotLight?: boolean
    isPointLight?: boolean
    isDirectionalLight?: boolean
  }
  let helper: Helper | null = null
  if (light.isSpotLight) helper = new SpotLightHelper(object as SpotLight)
  else if (light.isPointLight) helper = new PointLightHelper(object as PointLight, 0.15)
  else if (light.isDirectionalLight)
    helper = new DirectionalLightHelper(object as DirectionalLight, 0.4)
  else if ((object as Camera).isCamera) helper = new CameraHelper(object as Camera)
  return helper
}
