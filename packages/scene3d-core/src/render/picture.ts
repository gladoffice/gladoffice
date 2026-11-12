// SPDX-License-Identifier: Apache-2.0
/**
 * Rendering a picture of a scene (docs/spec/scene3d.md, Rendering a picture): an off-screen
 * WebGLRenderer of its own, multisampling, soft shadows, the neutral light rig when the scene
 * has no light, Neutral tone mapping and sRGB output. The document is left as it was: what
 * the render changes (shadow flags, helpers' visibility, the background, the rig and the
 * ground) is set and restored around one synchronous draw.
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
import {
  PICTURE_TYPES,
  RenderError,
  checkRenderOptions,
  checkSize,
  type RenderOptions,
} from './options'
import { RIG } from './rig'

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

export interface Picture {
  bytes: Uint8Array
  mimeType: string
  extension: string
  width: number
  height: number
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

/** a copy of `camera` in world space with the picture's aspect, or a framing of the scene */
function renderCamera(camera: Camera | null | undefined, sphere: Sphere, aspect: number): Camera {
  if (!camera) {
    const r = sphere.radius
    const view = new PerspectiveCamera(45, aspect, r / 100, r * 100)
    view.position.copy(sphere.center).add(
      RIG.view
        .clone()
        .normalize()
        .multiplyScalar(r * 2.6),
    )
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

/** fits a directional light's shadow camera around the scene */
function fitShadow(undo: Undo[], light: DirectionalLight, sphere: Sphere) {
  const c = light.shadow.camera
  const r = sphere.radius
  const distance = light.getWorldPosition(new Vector3()).distanceTo(sphere.center)
  for (const [key, value] of [
    ['left', -r],
    ['right', r],
    ['top', r],
    ['bottom', -r],
    ['near', Math.max(0.001, distance - r * 1.5)],
    ['far', distance + r * 1.5],
  ] as const)
    set(undo, c, key, value)
  set(undo, light.shadow, 'radius', RIG.shadowRadius)
  set(undo, light.shadow, 'bias', -0.0005)
  set(undo, light.shadow, 'normalBias', r / 400)
  c.updateProjectionMatrix()
  undo.push(() => c.updateProjectionMatrix())
}

function encode(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  type: string,
  quality: number,
): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type, quality })
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new RenderError('webgl', 'Encoding failed'))),
      type,
      quality,
    ),
  )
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
 * Draws `source` into a picture of `options.width` × `options.height`. Rejects with a
 * RenderError: `'size'` (with the device's `limit`), `'transparent-jpeg'`, `'format'`,
 * `'samples'` or `'webgl'`.
 */
export async function renderPicture(
  source: RenderSource,
  options: RenderOptions,
): Promise<Picture> {
  const opts = checkRenderOptions(options)
  const { width, height, format } = opts
  const transparent = opts.background === 'transparent'
  const canvas = newCanvas(width, height)
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({
      canvas,
      antialias: opts.samples > 0,
      alpha: transparent,
      powerPreference: 'high-performance',
    })
  } catch {
    throw new RenderError('webgl', 'This browser cannot render 3D (no WebGL)')
  }
  const undo: Undo[] = []
  const temporary: (Mesh | Light)[] = []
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
    renderer.toneMapping = NeutralToneMapping
    renderer.outputColorSpace = SRGBColorSpace
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFShadowMap

    const root = source.root
    const box = bounds(root)
    const sphere = box.isEmpty()
      ? new Sphere(new Vector3(), 1)
      : box.getBoundingSphere(new Sphere())
    if (!sphere.radius) sphere.radius = 1
    const camera = renderCamera(source.camera, sphere, width / height)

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
    if (transparent) {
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
    if (opts.ground) temporary.push(ground(box, sphere))
    for (const object of temporary) root.add(object)
    undo.push(() => {
      for (const object of temporary) root.remove(object)
    })
    root.updateMatrixWorld(true)

    renderer.render(root, camera)
    // the snapshot is taken now, in the same task as the draw (no preserveDrawingBuffer)
    const blob = encode(canvas, PICTURE_TYPES[format].mimeType, 0.92)
    restore(undo)
    const picture = await blob
    if (picture.type !== PICTURE_TYPES[format].mimeType)
      throw new RenderError('format', `This browser cannot write ${format.toUpperCase()}`)
    return {
      bytes: new Uint8Array(await picture.arrayBuffer()),
      mimeType: PICTURE_TYPES[format].mimeType,
      extension: PICTURE_TYPES[format].extension,
      width,
      height,
    }
  } finally {
    restore(undo)
    for (const object of temporary) {
      if ((object as Mesh).isMesh) {
        ;(object as Mesh).geometry.dispose()
        ;((object as Mesh).material as ShadowMaterial).dispose()
      } else (object as Light).dispose()
    }
    renderer.dispose()
    renderer.forceContextLoss()
  }
}

function restore(undo: Undo[]) {
  while (undo.length) undo.pop()!()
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
