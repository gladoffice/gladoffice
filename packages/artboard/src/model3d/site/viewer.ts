// SPDX-License-Identifier: Apache-2.0
/**
 * The exported website's 3D model viewer (docs/spec/scene3d-embed.md, Live 3D on exported
 * websites): `js/model-viewer.js` of the site, built by Vite's worker pipeline into one
 * self-contained ES module (`./asset.ts`). Every `[data-model3d-src]` box turns its model
 * once it comes near the window: the GLB from the site itself, a transparent canvas over
 * the poster, the element's camera as the start, the editor's neutral rig. The box's size
 * is the page's CSS; the canvas only follows it.
 */
import {
  DirectionalLight,
  Group,
  HemisphereLight,
  Matrix4,
  NeutralToneMapping,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Model3dCamera } from '../../types'
import { orbitEye } from '../camera'
import { createOrbit, drag, key, rest, spread, step, zoom } from './orbit'

interface ViewConfig {
  camera: Model3dCamera
  radius: number
  matrix?: number[]
  autoRotate?: boolean
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

async function start(box: HTMLElement, src: string, config: ViewConfig) {
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({ alpha: true, antialias: true })
  } catch {
    return null // no WebGL: the poster stays
  }
  const gltf = await new GLTFLoader().parseAsync(
    await (await fetch(src)).arrayBuffer(),
    new URL(src, document.baseURI).href,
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
  scene.add(root, new HemisphereLight(0xffffff, 0x808080, 1.6))
  const view = new PerspectiveCamera()
  // the key light over the camera's shoulder, as the editor's live view
  const light = new DirectionalLight(0xffffff, 1.4)
  light.position.set(1, 2, 3)
  view.add(light)
  scene.add(view)

  const canvas = renderer.domElement
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;cursor:grab'
  box.append(canvas)
  const poster = box.querySelector('img')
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
    if (poster) poster.style.opacity = '0'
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

type Viewer = Awaited<ReturnType<typeof start>>
const viewers = new Map<Element, Promise<Viewer>>()
const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      const box = entry.target as HTMLElement
      let viewer = viewers.get(box)
      if (!viewer && entry.isIntersecting) {
        const src = box.dataset.model3dSrc!
        viewer = start(box, src, JSON.parse(box.dataset.model3dView ?? '{}') as ViewConfig).catch(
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
