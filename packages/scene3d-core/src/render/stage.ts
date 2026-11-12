// SPDX-License-Identifier: Apache-2.0
/**
 * The off-screen stage a picture and a frame sequence share (docs/spec/scene3d.md,
 * Rendering a picture; Phase 2: video export): a WebGLRenderer of its own with
 * multisampling, soft shadows, Neutral tone mapping and sRGB output, opened once; and one
 * draw of a scene on it, which sets what the render changes (shadow flags, helpers'
 * visibility, the background, the rig and the ground) and gives back how to restore it.
 * The caller reads the canvas in the same task as the draw, then restores.
 */
import {
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  NeutralToneMapping,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  SRGBColorSpace,
  ShadowMaterial,
  Sphere,
  Vector3,
  WebGLRenderer,
  type Camera,
  type Light,
  type Object3D,
  type Scene,
} from 'three'
import { RenderError, checkSize } from './options'
import { RIG } from './rig'
import { shadowFit } from '../view/rig'

/** what a render needs of a scene; the editor's SceneDoc has these fields */
export interface RenderSource {
  root: Scene | Object3D
  /** the active scene camera or the current view camera; without one the scene is framed */
  camera?: Camera | null
  /** `#rrggbb`; else the root scene's colour background; else white */
  background?: string
  /** the scene's ambient light intensity (0 or missing: none) */
  ambient?: number
  ambientColor?: string
}

/** an editor helper (grid, axes, light and camera helpers, gizmo, selection box): never drawn */
export const isHelper = (object: Object3D): boolean => {
  const o = object as Object3D & Record<string, unknown>
  return (
    !!object.userData?.gdHelper ||
    object.type.endsWith('Helper') ||
    !!o.isTransformControlsRoot ||
    !!o.isTransformControlsGizmo ||
    !!o.isTransformControlsPlane
  )
}

export interface StageOptions {
  width: number
  height: number
  /** 0 turns multisampling off */
  samples: number
  transparent: boolean
  /** a shadow catcher at the scene's floor */
  ground: boolean
}

export interface Stage {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas
  readonly options: StageOptions
  /**
   * Draws `source` and returns the restore: the canvas holds the picture until the task
   * ends. `framing` keeps the camera of a scene without one on a fixed sphere (a frame
   * sequence frames the scene once, so the view does not follow the motion).
   */
  draw(source: RenderSource, framing?: Sphere): () => void
  dispose(): void
}

type Undo = () => void

/** sets `object[key]` and records how to put it back */
function set<T extends object, K extends keyof T>(undo: Undo[], object: T, key: K, value: T[K]) {
  const old = object[key]
  object[key] = value
  undo.push(() => {
    object[key] = old
  })
}

/** the scene's visible bounds, helpers left out */
function bounds(root: Object3D): Box3 {
  const box = new Box3()
  root.updateWorldMatrix(true, true)
  const visit = (node: Object3D) => {
    if (!node.visible || isHelper(node)) return
    if ((node as Mesh).isMesh) box.union(new Box3().setFromObject(node, true))
    for (const child of node.children) visit(child)
  }
  visit(root)
  return box
}

/** the sphere around the scene's visible bounds (radius 1 at the origin for an empty one) */
export function sceneSphere(root: Object3D, box = bounds(root)): Sphere {
  const sphere = box.isEmpty() ? new Sphere(new Vector3(), 1) : box.getBoundingSphere(new Sphere())
  if (!sphere.radius) sphere.radius = 1
  return sphere
}

/** a copy of `camera` in world space with the picture's aspect, or a framing of the scene */
export function renderCamera(
  camera: Camera | null | undefined,
  sphere: Sphere,
  aspect: number,
): Camera {
  if (!camera) {
    const r = sphere.radius
    // the sphere fits the narrower field of view with a tenth to spare, as the 3D model
    // element frames its model (embed's fitCamera)
    const vertical = (45 * Math.PI) / 180
    const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * (aspect > 0 ? aspect : 1))
    const distance = (r / Math.sin(Math.min(vertical, horizontal) / 2)) * 1.1
    const view = new PerspectiveCamera(45, aspect, r / 100, r * 100)
    view.position.copy(sphere.center).add(RIG.view.clone().normalize().multiplyScalar(distance))
    view.lookAt(sphere.center)
    view.updateMatrixWorld(true)
    return view
  }
  camera.updateWorldMatrix(true, false)
  const copy = camera.clone().clear()
  camera.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale)
  if ((copy as PerspectiveCamera).isPerspectiveCamera) {
    ;(copy as PerspectiveCamera).aspect = aspect
    ;(copy as PerspectiveCamera).updateProjectionMatrix()
  } else if ((copy as OrthographicCamera).isOrthographicCamera) {
    // keep the height, widen or narrow to the picture
    const o = copy as OrthographicCamera
    const cx = (o.left + o.right) / 2
    const half = ((o.top - o.bottom) / 2) * aspect
    o.left = cx - half
    o.right = cx + half
    o.updateProjectionMatrix()
  }
  copy.updateMatrixWorld(true)
  return copy
}

/** fits a directional light's shadow camera around the scene, as the view's Rendered shading does */
function fitShadow(undo: Undo[], light: DirectionalLight, sphere: Sphere) {
  const c = light.shadow.camera
  const fit = shadowFit(light, sphere)
  for (const key of Object.keys(fit.camera) as (keyof typeof fit.camera)[])
    set(undo, c, key, fit.camera[key])
  for (const key of Object.keys(fit.shadow) as (keyof typeof fit.shadow)[])
    set(undo, light.shadow, key, fit.shadow[key])
  c.updateProjectionMatrix()
  undo.push(() => c.updateProjectionMatrix())
}

function newCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    return canvas
  }
  return new OffscreenCanvas(width, height)
}

/**
 * Opens a stage of `width` × `height` (checked by the caller against the fixed limits).
 * Throws a RenderError: `'webgl'` without WebGL, `'size'` past the device's limit.
 */
export function openStage(options: StageOptions): Stage {
  const { width, height, transparent } = options
  const canvas = newCanvas(width, height)
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({
      canvas,
      antialias: options.samples > 0,
      alpha: transparent,
      powerPreference: 'high-performance',
    })
  } catch {
    throw new RenderError('webgl', 'This browser cannot render 3D (no WebGL)')
  }
  const dispose = () => {
    renderer.dispose()
    renderer.forceContextLoss()
  }
  try {
    const gl = renderer.getContext()
    const dims = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | null
    const deviceMax = Math.min(
      (gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number) || Infinity,
      dims?.[0] ?? Infinity,
      dims?.[1] ?? Infinity,
    )
    checkSize(width, height, Number.isFinite(deviceMax) ? deviceMax : undefined)
    renderer.setPixelRatio(1)
    renderer.setSize(width, height, false)
    if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height)
      throw new RenderError(
        'size',
        `This device can render at most ${Math.min(gl.drawingBufferWidth, gl.drawingBufferHeight)} pixels`,
        Math.min(gl.drawingBufferWidth, gl.drawingBufferHeight),
      )
  } catch (error) {
    dispose()
    throw error
  }
  renderer.toneMapping = NeutralToneMapping
  renderer.outputColorSpace = SRGBColorSpace
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap

  return {
    canvas,
    options,
    draw: (source, framing) => draw(renderer, options, source, framing),
    dispose,
  }
}

function draw(
  renderer: WebGLRenderer,
  options: StageOptions,
  source: RenderSource,
  framing: Sphere | undefined,
): () => void {
  const undo: Undo[] = []
  const temporary: (Mesh | Light)[] = []
  const restore = () => {
    while (undo.length) undo.pop()!()
    for (const object of temporary.splice(0)) {
      if ((object as Mesh).isMesh) {
        ;(object as Mesh).geometry.dispose()
        ;((object as Mesh).material as ShadowMaterial).dispose()
      } else (object as Light).dispose()
    }
  }
  try {
    const root = source.root
    const box = bounds(root)
    const sphere = sceneSphere(root, box)
    const camera = renderCamera(source.camera, framing ?? sphere, options.width / options.height)

    // what the scene shows: helpers hidden, meshes cast and receive shadows, its lights
    let lit = false
    const visit = (node: Object3D) => {
      if (!node.visible) return
      if (isHelper(node)) {
        set(undo, node, 'visible', false)
        return
      }
      if ((node as Mesh).isMesh) {
        set(undo, node, 'castShadow', true)
        set(undo, node, 'receiveShadow', true)
      }
      const light = node as Light
      if (light.isLight) {
        lit = true
        if ((light as DirectionalLight).isDirectionalLight && light.castShadow)
          fitShadow(undo, light as DirectionalLight, sphere)
      }
      for (const child of node.children) visit(child)
    }
    visit(root)

    // the background: none, the asked colour, the scene's own, or white
    const scene = root as Scene
    if (options.transparent) {
      renderer.setClearColor(0x000000, 0)
      if (scene.isScene) set(undo, scene, 'background', null)
    } else if (source.background || !scene.isScene || !scene.background) {
      const colour = new Color(source.background ?? RIG.background)
      renderer.setClearColor(colour, 1)
      if (scene.isScene) set(undo, scene, 'background', colour)
    }

    if (source.ambient && source.ambient > 0)
      temporary.push(new AmbientLight(new Color(source.ambientColor ?? '#ffffff'), source.ambient))
    if (!lit) temporary.push(...rig(camera, sphere))
    if (options.ground) temporary.push(ground(box, sphere))
    for (const object of temporary) root.add(object)
    const added = [...temporary]
    undo.push(() => {
      for (const object of added) root.remove(object)
    })
    root.updateMatrixWorld(true)

    renderer.render(root, camera)
    return restore
  } catch (error) {
    restore()
    throw error
  }
}

/** the neutral rig: sky and ground light, and a key light from over the camera's shoulder */
function rig(camera: Camera, sphere: Sphere): Light[] {
  const sky = new HemisphereLight(RIG.sky, RIG.groundColor, RIG.hemisphere)
  const key = new DirectionalLight(0xffffff, RIG.key)
  const offset = RIG.keyOffset.clone().applyQuaternion(camera.quaternion).normalize()
  key.position.copy(sphere.center).addScaledVector(offset, sphere.radius * 3)
  key.target.position.copy(sphere.center)
  key.castShadow = true
  key.shadow.mapSize.set(RIG.shadowMap, RIG.shadowMap)
  key.updateMatrixWorld(true)
  key.target.updateMatrixWorld(true)
  fitShadow([], key, sphere)
  return [sky, key]
}

/** a shadow catcher at the scene's floor, far wider than the scene */
function ground(box: Box3, sphere: Sphere): Mesh {
  const size = sphere.radius * 20
  const plane = new Mesh(
    new PlaneGeometry(size, size),
    new ShadowMaterial({ opacity: RIG.groundShadow }),
  )
  plane.rotation.x = -Math.PI / 2
  plane.position.set(sphere.center.x, box.isEmpty() ? 0 : box.min.y, sphere.center.z)
  plane.receiveShadow = true
  return plane
}
