// SPDX-License-Identifier: Apache-2.0
/**
 * The view the 3D viewer and the 3D editor share (docs/spec/scene3d.md, The view;
 * docs/spec/viewers.md, 3D model): three.js's WebGL renderer drawing on demand, orbit, pan
 * and zoom (mouse, touch and keys), a neutral light rig, the grid and axes, wireframe and
 * Reset view. Its background and grid colours are the theme's tokens. It shows a root it
 * never owns: whoever made the root disposes it (`disposeObject`).
 */
import {
  AxesHelper,
  Box3,
  Color,
  DirectionalLight,
  GridHelper,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Sphere,
  Vector3,
  WebGLRenderer,
  type Material,
  type Mesh,
  type Object3D,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

const materials = (object: Object3D): Material[] => {
  const list: Material[] = []
  object.traverse((node) => {
    const m = (node as Mesh).material
    if (m) list.push(...(Array.isArray(m) ? m : [m]))
  })
  return list
}

/** frees the geometries, materials and textures of `object` and everything under it */
export function disposeObject(object: Object3D) {
  object.traverse((node) => {
    ;(node as Mesh).geometry?.dispose()
  })
  for (const m of new Set(materials(object))) {
    for (const value of Object.values(m))
      if (value && typeof value === 'object' && 'isTexture' in value) value.dispose()
    m.dispose()
  }
}

export class SceneView {
  readonly canvas: HTMLCanvasElement
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(45, 1, 0.01, 1000)
  private readonly controls: OrbitControls
  private readonly axes: AxesHelper
  private grid: GridHelper | null = null
  private readonly center = new Vector3()
  private radius = 1
  private floor = 0
  private showGrid = true
  private frame = 0
  private readonly cleanups: (() => void)[] = []

  /** throws when the browser has no WebGL */
  constructor(private readonly model: Object3D) {
    this.renderer = new WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1))
    this.canvas = this.renderer.domElement
    this.canvas.tabIndex = 0
    this.scene.add(model)
    // neutral lights: sky and ground, and a key light from the camera
    this.scene.add(new HemisphereLight(0xffffff, 0x808080, 1.6))
    const key = new DirectionalLight(0xffffff, 1.4)
    key.position.set(1, 2, 3)
    this.camera.add(key)
    this.scene.add(this.camera)

    const box = new Box3().setFromObject(model)
    if (!box.isEmpty()) {
      const sphere = box.getBoundingSphere(new Sphere())
      this.center.copy(sphere.center)
      this.radius = sphere.radius || 1
      this.floor = box.min.y
    }
    this.axes = new AxesHelper(this.radius * 1.2)
    this.axes.position.set(this.center.x, this.floor, this.center.z)
    this.axes.visible = false
    this.scene.add(this.axes)

    this.controls = new OrbitControls(this.camera, this.canvas)
    this.controls.addEventListener('change', () => this.render())
    // arrows pan (with Shift, Ctrl or ⌘ they orbit); + and - zoom
    this.controls.listenToKeyEvents(this.canvas)
    const zoomKeys = (e: KeyboardEvent) => {
      const scale = e.key === '+' || e.key === '=' ? 0.9 : e.key === '-' || e.key === '_' ? 1.1 : 0
      if (!scale) return
      e.preventDefault()
      const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(scale)
      this.camera.position.copy(this.controls.target).add(offset)
      this.controls.update()
    }
    this.canvas.addEventListener('keydown', zoomKeys)
    this.cleanups.push(() => this.canvas.removeEventListener('keydown', zoomKeys))
    this.resetView()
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

  /** the background and grid in the theme's colours, read from its tokens */
  private setColors(host: HTMLElement) {
    const probe = document.createElement('span')
    host.append(probe)
    const read = (token: string) => {
      probe.style.color = `var(${token})`
      return new Color().setStyle(getComputedStyle(probe).color)
    }
    this.scene.background = read('--canvas')
    const line = read('--border-strong')
    const center = read('--text-muted')
    probe.remove()
    if (this.grid) {
      this.scene.remove(this.grid)
      this.grid.dispose()
    }
    const size = this.radius * 4
    this.grid = new GridHelper(size, 20, center, line)
    this.grid.position.set(this.center.x, this.floor, this.center.z)
    this.grid.visible = this.showGrid
    this.scene.add(this.grid)
    this.render()
  }

  resetView() {
    const r = this.radius
    this.camera.near = r / 100
    this.camera.far = r * 100
    this.camera.position
      .copy(this.center)
      .add(new Vector3(1, 0.7, 1.2).normalize().multiplyScalar(r * 2.6))
    this.camera.updateProjectionMatrix()
    this.controls.target.copy(this.center)
    this.controls.update()
    this.render()
  }

  setWireframe(on: boolean) {
    for (const m of materials(this.model))
      if ('wireframe' in m) (m as Material & { wireframe: boolean }).wireframe = on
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

  focus() {
    this.canvas.focus()
  }

  /** one frame, drawn at the next animation frame */
  render() {
    if (this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.renderer.render(this.scene, this.camera)
    })
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    for (const cleanup of this.cleanups) cleanup()
    this.controls.dispose()
    this.grid?.dispose()
    this.axes.dispose()
    this.scene.remove(this.model)
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}
