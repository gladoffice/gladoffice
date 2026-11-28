// SPDX-License-Identifier: Apache-2.0
/**
 * The space's WebGL layer (docs/spec/fly-through.md, 9.4): one canvas drawing the fly-through's 3D
 * objects (each posed per stop, `./motion`) with the space camera at t. three.js loads with
 * this module only: the layer imports it when the fly-through needs WebGL (`./needs`), the
 * `fly-through-space-3d.js` runtime bundles it, `fly-through-space.js` never does. The GLBs are read with
 * three's plain GLTFLoader, as the 3D object's live view reads them.
 */
import {
  BufferGeometry,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  PointLight,
  NeutralToneMapping,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { glbBytes } from '@gladoffice/scene3d-core/embed'
import { disposeObject } from '@gladoffice/scene3d-core/io/dispose'
import type { SpaceObject, SpaceFlyThrough, Vec3 } from '../../types-fly-through'
import type { Track } from '../track'
import { burstParts, partsOf, type Part } from './burst'
import { OBJECT_SIZE, objectMatrix, objectPoseAt, type MovingSpacePose } from './motion'
import { spaceNeedsGl } from './needs'
import { orbitPoints } from './orbit'
import { spaceShot } from './planes'
import { addScenery, bodyObject, type BodyMaps, type Scenery, type SunUniform } from './scenery'

export interface SpaceGl {
  canvas: HTMLCanvasElement
  /** draw the scene at t (`still`: reduced motion, the objects' own spin held) */
  draw(
    t: number,
    opts?: {
      still?: boolean
      /** a gizmo drag: this object at this matrix (its sphere at the origin, a board tall) */
      object?: { id: string; matrix: Matrix4 }
      /** these objects at these poses (the 3D object kind's poses on the frame, 9.8) */
      poses?: Record<string, MovingSpacePose>
      /** a direct jump's view of the track (11.1) */
      jump?: Track
    },
  ): void
  /** whether the object loaded */
  has(id: string): boolean
  /** the fly-through was edited: its objects are read again when their sources changed */
  update(flyThrough: SpaceFlyThrough, track: Track): Promise<void>
  dispose(): void
}

interface Loaded {
  object: SpaceObject
  root: Group
  parts: Part[]
  /** the model's own sphere: its centre and radius in model units */
  center: Vector3
  radius: number
}

async function loadObject(
  object: SpaceObject,
  seed: number,
  bodies: { maps: BodyMaps; light: boolean; doc: Document; sun: SunUniform },
): Promise<Loaded | null> {
  if (object.body) {
    // a unit sphere: centred, radius 1
    const body = await bodyObject(object.body, bodies.maps, { ...bodies, seed })
    if (!body) return null
    const root = new Group()
    root.matrixAutoUpdate = false
    root.add(body)
    return { object, root, parts: [], center: new Vector3(), radius: 1 }
  }
  if (!object.src) return null
  const glb = glbBytes(object.src)
  if (!glb) return null
  const model = (await new GLTFLoader().parseAsync(glb.slice().buffer, '')).scene
  const bounds = object.bounds ?? { center: [0, 0, 0] as [number, number, number], radius: 1 }
  const root = new Group()
  root.matrixAutoUpdate = false
  root.add(model)
  return {
    object,
    root,
    parts: partsOf(model, bounds, seed),
    center: new Vector3(...bounds.center),
    radius: Math.max(1e-6, bounds.radius),
  }
}

/** the orbits of the bodies that ask for one, about the first Sun, at the first stop (9.5) */
function orbitLines(flyThrough: SpaceFlyThrough, track: Track): LineSegments | null {
  const sun = flyThrough.objects?.find((o) => o.body === 'sun')
  const bodies = (flyThrough.objects ?? []).filter((o) => o.orbit && o !== sun)
  if (!sun || !bodies.length) return null
  const centre = objectPoseAt(sun, track, 0, { still: true }).at
  const positions: number[] = []
  for (const o of bodies) {
    const points = orbitPoints(centre, objectPoseAt(o, track, 0, { still: true }).at)
    points.forEach((p, i) => positions.push(...p, ...points[(i + 1) % points.length]!))
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  const lines = new LineSegments(
    geometry,
    new LineBasicMaterial({
      color: 0xc4d6ff,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      fog: false,
    }),
  )
  lines.frustumCulled = false
  return lines
}

const sources = (flyThrough: SpaceFlyThrough) =>
  (flyThrough.objects ?? []).map((o) => `${o.id}|${o.body ?? ''}|${o.src ?? ''}`)

/**
 * A WebGL view of the space's 3D scene filling `host` (appended to it); `maps` the built-in
 * bodies' pictures on our own origin
 */
export async function spaceGl(
  host: HTMLElement,
  first: SpaceFlyThrough,
  firstTrack: Track,
  frame: { width: number; height: number },
  opts: {
    pixelRatio: number
    light: boolean
    maps?: BodyMaps
    /** The editor adds boards and gizmos to the scene and orbits with its own camera. */
    view?: {
      scene: Scene
      camera: PerspectiveCamera
      target: Vector3
      objects: Group
      renderer: WebGLRenderer
      render: () => void
    }
  },
): Promise<SpaceGl> {
  const doc = host.ownerDocument
  const sunAt: SunUniform = { value: new Vector3() }
  const bodies = { maps: opts.maps ?? {}, light: opts.light, doc, sun: sunAt }
  let flyThrough = first
  let current = firstTrack
  const renderer = opts.view?.renderer ?? new WebGLRenderer({ alpha: true, antialias: !opts.light })
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = NeutralToneMapping
  renderer.outputColorSpace = SRGBColorSpace
  const canvas = renderer.domElement
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
  canvas.setAttribute('aria-hidden', 'true')
  const scene = opts.view?.scene ?? new Scene()
  const objects = opts.view?.objects ?? scene
  const fill = new HemisphereLight(0xffffff, 0x808080, 1.6)
  scene.add(fill)
  const key = new DirectionalLight(0xffffff, 1.4)
  // a Sun body's light: from its centre, with no fall-off (9.5)
  const sunLight = new PointLight(0xffffff, 0, 0, 0)
  scene.add(key, key.target, sunLight)
  let orbits: LineSegments | null = null
  const camera = opts.view?.camera ?? new PerspectiveCamera(42, 1, 10, 4_000_000)
  const target = opts.view?.target ?? new Vector3()
  let loaded: Loaded[] = []
  let loadedFrom = ''
  let scenery: Scenery | null = null
  let sceneryOf = ''

  const load = async () => {
    if (orbits) {
      scene.remove(orbits)
      disposeObject(orbits)
    }
    orbits = orbitLines(flyThrough, current)
    if (orbits) scene.add(orbits)
    const env = JSON.stringify([flyThrough.environment ?? {}, flyThrough.seed ?? 1])
    if (env !== sceneryOf) {
      scenery?.dispose()
      scenery = spaceNeedsGl({ kind: 'space', environment: flyThrough.environment })
        ? addScenery(scene, flyThrough, { light: opts.light, doc })
        : null
      sceneryOf = env
    }
    const wanted = sources(flyThrough).join('\n')
    if (wanted === loadedFrom) {
      // same models: only their poses and names changed
      const byId = new Map((flyThrough.objects ?? []).map((o) => [o.id, o]))
      for (const l of loaded) l.object = byId.get(l.object.id) ?? l.object
      return
    }
    const next = (
      await Promise.all(
        (flyThrough.objects ?? []).map((o) =>
          loadObject(o, flyThrough.seed ?? 1, bodies).catch(() => null),
        ),
      )
    ).filter((l): l is Loaded => l !== null)
    for (const l of loaded) {
      objects.remove(l.root)
      disposeObject(l.root)
    }
    loaded = next
    loadedFrom = wanted
    for (const l of loaded) {
      l.root.name = l.object.id
      objects.add(l.root)
    }
  }
  await load()
  host.append(canvas)

  const m = new Matrix4()
  const squash = new Matrix4()
  const s = new Vector3()

  return {
    canvas,
    has: (id) => loaded.some((l) => l.object.id === id),
    draw(t, drawOpts = {}) {
      const track = drawOpts.jump ?? current
      const w = Math.max(1, host.clientWidth || frame.width)
      const h = Math.max(1, host.clientHeight || frame.height)
      renderer.setPixelRatio(opts.pixelRatio)
      renderer.setSize(w, h, false)
      if (!opts.view) {
        const { camera: c } = spaceShot(track, t, flyThrough)
        camera.fov = c.fov
        camera.aspect = w / h
        camera.position.set(...c.eye)
        camera.up.set(...c.up)
        target.set(...c.target)
        camera.lookAt(target)
        if (c.roll) camera.rotateZ((c.roll * Math.PI) / 180)
        camera.updateProjectionMatrix()
      }
      camera.updateMatrixWorld(true)
      // the key light: along the fly-through's sun direction, else from a Sun body, else from the
      // camera's upper left
      const sun = flyThrough.environment?.light?.sun
      const sunBody = loaded.find((l) => l.object.body === 'sun')?.object
      key.position.copy(camera.position)
      key.target.position.copy(camera.position).add(camera.getWorldDirection(new Vector3()))
      if (sun) key.position.add(new Vector3(...sun).multiplyScalar(-1000))
      else if (!sunBody)
        key.position.add(
          new Vector3(-1, 2, 1).applyQuaternion(camera.quaternion).multiplyScalar(1000),
        )
      const intensity = (sunBody ? 2.4 : 1.4) * (flyThrough.environment?.light?.intensity ?? 1)
      // a Sun body without a set direction lights every body from where it stands
      const point = !!sunBody && !sun
      sunLight.intensity = point ? intensity : 0
      key.intensity = point ? 0 : intensity
      if (point) sunLight.position.set(...objectPoseAt(sunBody, track, t, { still: true }).at)
      // the Sun's place for the atmosphere and ring shaders: the point light's, or far up the
      // directional light
      sunAt.value.copy(
        point
          ? sunLight.position
          : new Vector3()
              .subVectors(key.position, key.target.position)
              .setLength(1e7)
              .add(key.target.position),
      )
      // in space the night side stays dark
      fill.intensity = sunBody || flyThrough.environment?.sky === 'space' ? 0.15 : 1.6
      scenery?.update(camera)
      for (const l of loaded) {
        const pose =
          drawOpts.poses?.[l.object.id] ??
          objectPoseAt(l.object, track, t, { light: opts.light, still: drawOpts.still })
        const bounds = { center: l.center.toArray() as Vec3, radius: l.radius }
        if (drawOpts.object?.id === l.object.id) {
          // a gizmo's drag: its matrix, the model's sphere scaled to a board's height
          m.copy(drawOpts.object.matrix)
            .scale(s.setScalar(OBJECT_SIZE / (2 * l.radius)))
            .multiply(squash.makeTranslation(-l.center.x, -l.center.y, -l.center.z))
          l.root.matrix.copy(m)
        } else l.root.matrix.fromArray(objectMatrix(pose, bounds))
        l.root.matrixWorldNeedsUpdate = true
        burstParts(l.parts, pose.burst)
      }
      if (opts.view) opts.view.render()
      else renderer.render(scene, camera)
    },
    async update(next, nextTrack) {
      flyThrough = next
      current = nextTrack
      await load()
    },
    dispose() {
      canvas.remove()
      scenery?.dispose()
      if (orbits) disposeObject(orbits)
      for (const l of loaded) disposeObject(l.root)
      if (!opts.view) {
        renderer.dispose()
        renderer.forceContextLoss()
      }
    },
  }
}
