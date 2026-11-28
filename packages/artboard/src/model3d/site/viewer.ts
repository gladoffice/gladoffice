// SPDX-License-Identifier: Apache-2.0
/**
 * The exported website's 3D model viewer (docs/spec/scene3d-embed.md, Live 3D on exported
 * websites): `js/model-viewer.js` of the site, built by Vite's worker pipeline into one
 * self-contained ES module (`./asset.ts`). Every `[data-model3d-src]` box turns its model
 * once it comes near the window: the GLB from the site itself, a transparent canvas over
 * the poster, the element's camera as the start, the editor's neutral rig. The box's size
 * is the page's CSS; the canvas only follows it.
 *
 * A `[data-model3d-clip]` box is a video's 3D clip (docs/spec/video.md, 12): it plays the
 * model's animation and turn on the page's own clock, the box's `artboard-model3d-clock`
 * CSS animation, which the deck runtime starts with the scene and HyperFrames seeks; before
 * the clock starts, without WebGL or without script, the poster shows.
 */
import {
  AnimationMixer,
  DirectionalLight,
  Group,
  HemisphereLight,
  Matrix4,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Model3dCamera } from '../../types'
import { orbitEye } from '../camera'
import { glbBytes, turnedCamera } from '@gladoffice/scene3d-core/embed'
import { actionTime, clipPlan, clockSeconds, loopTime } from './clip-plan'
import { clipLights, coverPoster } from './clip-lights'
import { createOrbit, drag, key, rest, spread, step, zoom } from './orbit'

interface ViewConfig {
  camera: Model3dCamera
  radius: number
  matrix?: number[]
  autoRotate?: boolean
  /** a video's 3D clip: degrees a second about the target */
  turn?: number
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

async function start(box: HTMLElement, src: string, config: ViewConfig, clip = false) {
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({ alpha: true, antialias: true })
  } catch {
    return null // no WebGL: the poster stays
  }
  // a self-contained page (a single file, Present) carries the GLB as a data URL, read in
  // memory as the model fly-through reads its own; a site's folder has it as a file
  const bytes = glbBytes(src)
  const gltf = await new GLTFLoader().parseAsync(
    bytes ? bytes.slice().buffer : await (await fetch(src)).arrayBuffer(),
    bytes ? '' : new URL(src, document.baseURI).href,
  )
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = NeutralToneMapping
  renderer.outputColorSpace = SRGBColorSpace
  const root = new Group()
  if (config.matrix) {
    root.matrixAutoUpdate = false
    root.matrix.copy(new Matrix4().fromArray(config.matrix))
  }
  root.add(gltf.scene)
  const scene = new Scene()
  scene.add(root)
  const view = new PerspectiveCamera()
  scene.add(view)
  if (!clip) {
    scene.add(new HemisphereLight(0xffffff, 0x808080, 1.6))
    // the key light over the camera's shoulder, as the editor's live view
    const light = new DirectionalLight(0xffffff, 1.4)
    light.position.set(1, 2, 3)
    view.add(light)
  }

  const canvas = renderer.domElement
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;cursor:grab'
  box.append(canvas)
  if (clip) return playClip(box, canvas, gltf, root, renderer, scene, view, config)
  const orbit = createOrbit(config.camera, config.radius)

  let visible = true
  let frame = 0
  let last = 0
  const draw = (now: number) => {
    frame = 0
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
    last = now
    const moving = step(orbit, dt, { autoRotate: config.autoRotate, reducedMotion: reduced() })
    const w = Math.max(1, box.clientWidth)
    const h = Math.max(1, box.clientHeight)
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1))
    renderer.setSize(w, h, false)
    const c = orbit.camera
    view.fov = c.fov
    view.aspect = w / h
    view.near = Math.max(1e-4, c.distance / 100)
    view.far = c.distance * 100 + config.radius * 2
    view.updateProjectionMatrix()
    view.position.set(...orbitEye(c))
    view.lookAt(...c.target)
    renderer.render(scene, view)
    coverPoster(box, true)
    if (moving && visible) frame = requestAnimationFrame(draw)
    else last = 0
  }
  const redraw = () => {
    if (visible) frame ||= requestAnimationFrame(draw)
  }

  // drag turns, two pointers pinch
  const pointers = new Map<number, { x: number; y: number; t: number }>()
  const pinched = () => {
    const [a, b] = [...pointers.values()]
    return a && b ? spread(a, b) : 0
  }
  let pinch = 0
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp })
    rest(orbit)
    if (pointers.size === 2) pinch = pinched()
  })
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId)
    if (!p) return
    const next = { x: e.clientX, y: e.clientY, t: e.timeStamp }
    pointers.set(e.pointerId, next)
    if (pointers.size === 2) {
      const now = pinched()
      if (pinch > 0 && now > 0) zoom(orbit, pinch / now)
      pinch = now
    } else drag(orbit, next.x - p.x, next.y - p.y, box.clientHeight, (next.t - p.t) / 1000)
    redraw()
  })
  const up = (e: PointerEvent) => {
    const p = pointers.get(e.pointerId)
    pointers.delete(e.pointerId)
    pinch = 0
    // a pointer that rested before letting go does not glide
    if (p && e.timeStamp - p.t > 80) rest(orbit)
    redraw()
  }
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  // a plain wheel scrolls the page; Ctrl/⌘ (a trackpad pinch) zooms
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      zoom(orbit, Math.exp(e.deltaY * 0.01))
      redraw()
    },
    { passive: false },
  )
  box.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || !key(orbit, e.key)) return
    e.preventDefault()
    redraw()
  })
  new ResizeObserver(redraw).observe(box)
  redraw()
  return {
    show(shown: boolean) {
      visible = shown
      if (shown) redraw()
      else if (frame) {
        cancelAnimationFrame(frame)
        frame = 0
        last = 0
      }
    },
  }
}

/**
 * A video's 3D clip on its page: the planned animations posed and the camera turned for the
 * clock's seconds every frame while it is shown (the same mapping as the video's preview
 * and MP4: `clip-plan.ts`, core's `turnedCamera`); no orbit by hand.
 */
function playClip(
  box: HTMLElement,
  canvas: HTMLCanvasElement,
  gltf: { animations: import('three').AnimationClip[]; scene: import('three').Object3D },
  root: Group,
  renderer: WebGLRenderer,
  scene: Scene,
  view: PerspectiveCamera,
  config: ViewConfig,
) {
  // the clip only plays: clicks and touches go to the page (a deck's next slide)
  canvas.style.pointerEvents = 'none'
  canvas.style.touchAction = 'auto'
  canvas.style.visibility = 'hidden'
  // a node's ancestors' gladoffice ids, for a camera on a keyed dolly
  const idOf = (o: import('three').Object3D) =>
    (o.userData?.gladoffice as { id?: unknown } | undefined)?.id
  const ancestors = (id: string) => {
    let node: import('three').Object3D | undefined
    gltf.scene.traverse((o) => {
      if (!node && idOf(o) === id) node = o
    })
    const out: string[] = []
    for (let p = node?.parent; p; p = p.parent) {
      const own = idOf(p)
      if (typeof own === 'string') out.push(own)
    }
    return out
  }
  const plan = clipPlan(gltf.scene.userData.gladoffice, gltf.animations, ancestors)
  // lit as the video's preview and MP4: the GLB's lights or core's rig, soft shadows
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  const lights = clipLights(root, scene)
  // the scene's keyed camera, when the plan names one (perspective only; turn ignored)
  let sceneCamera: PerspectiveCamera | null = null
  if (plan.camera)
    root.traverse((o) => {
      const id = (o.userData?.gladoffice as { id?: unknown } | undefined)?.id
      if (!sceneCamera && id === plan.camera && (o as PerspectiveCamera).isPerspectiveCamera)
        sceneCamera = o as PerspectiveCamera
    })
  const mixer = new AnimationMixer(root)
  const actions = plan.actions.map((a) => {
    const action = mixer.clipAction(gltf.animations[a.index]!)
    action.play()
    return { action, a }
  })
  let visible = true
  let frame = 0
  const draw = () => {
    frame = 0
    const seconds = clockSeconds(box)
    if (seconds === null) {
      canvas.style.visibility = 'hidden'
      coverPoster(box, false)
    } else {
      const t = loopTime(plan, seconds)
      for (const { action, a } of actions) action.time = actionTime(a, t)
      mixer.update(0)
      const w = Math.max(1, box.clientWidth)
      const h = Math.max(1, box.clientHeight)
      renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1))
      renderer.setSize(w, h, false)
      const own = sceneCamera as PerspectiveCamera | null
      if (own) {
        // core's renderCamera: the camera in world space with the box's aspect
        own.updateWorldMatrix(true, false)
        own.matrixWorld.decompose(view.position, view.quaternion, view.scale)
        view.fov = own.fov
        view.near = own.near
        view.far = own.far
        view.aspect = w / h
        view.updateProjectionMatrix()
      } else {
        const c = turnedCamera(config.camera, config.turn, seconds)
        view.fov = c.fov
        view.aspect = w / h
        view.near = Math.max(1e-4, c.distance / 100)
        view.far = c.distance * 100 + config.radius * 2
        view.updateProjectionMatrix()
        view.position.set(...orbitEye(c))
        view.lookAt(...c.target)
      }
      view.updateMatrixWorld()
      lights.update(view)
      renderer.render(scene, view)
      canvas.style.visibility = ''
      coverPoster(box, true)
    }
    if (visible) frame = requestAnimationFrame(draw)
  }
  frame = requestAnimationFrame(draw)
  return {
    show(shown: boolean) {
      visible = shown
      if (shown) frame ||= requestAnimationFrame(draw)
      else if (frame) {
        cancelAnimationFrame(frame)
        frame = 0
      }
    },
  }
}

type Viewer = Awaited<ReturnType<typeof start>>
const viewers = new Map<Element, Promise<Viewer>>()
const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      const box = entry.target as HTMLElement
      let viewer = viewers.get(box)
      if (!viewer && entry.isIntersecting) {
        const src = box.dataset.model3dSrc!
        const clip = box.dataset.model3dClip !== undefined
        viewer = start(
          box,
          src,
          JSON.parse(box.dataset.model3dView ?? '{}') as ViewConfig,
          clip,
        ).catch(
          () => null, // the poster stays
        )
        viewers.set(box, viewer)
      }
      void viewer?.then((v) => v?.show(entry.isIntersecting))
    }
  },
  { rootMargin: '200px' },
)
for (const box of document.querySelectorAll<HTMLElement>('[data-model3d-src]'))
  observer.observe(box)
