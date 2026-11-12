// SPDX-License-Identifier: Apache-2.0
/**
 * The editor's move, rotate and scale gizmo (docs/spec/scene3d.md, The view): three.js
 * TransformControls on one node. Loaded with the editor's first gizmo, never by the viewer.
 * The node follows the drag; when it ends the node is put back and the drag reported as
 * done, so the editor's `transform` operation records where it started.
 */
import { MathUtils, type Camera, type Object3D, type Scene } from 'three'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import type { Vec3 } from '../doc/types'

export type GizmoMode = 'move' | 'rotate' | 'scale'
export interface Transform {
  position: Vec3
  /** degrees, Euler XYZ */
  rotation: Vec3
  scale: Vec3
}
export type OnTransform = (id: string, transform: Transform, done: boolean) => void

const MODES = { move: 'translate', rotate: 'rotate', scale: 'scale' } as const

export const transformOf = (o: Object3D): Transform => ({
  position: o.position.toArray() as Vec3,
  rotation: [o.rotation.x, o.rotation.y, o.rotation.z].map((r) => MathUtils.radToDeg(r)) as Vec3,
  scale: o.scale.toArray() as Vec3,
})

export class Gizmo {
  private readonly controls: TransformControls
  private target: { id: string; object: Object3D } | null = null
  private start: {
    position: Object3D['position']
    quaternion: Object3D['quaternion']
    scale: Object3D['scale']
  } | null = null

  constructor(
    camera: Camera,
    canvas: HTMLElement,
    private readonly scene: Scene,
    onTransform: OnTransform,
    /** while a drag runs the orbit is off */
    onDragging: (dragging: boolean) => void,
    render: () => void,
  ) {
    this.controls = new TransformControls(camera, canvas)
    scene.add(this.controls.getHelper())
    this.controls.addEventListener('change', render)
    this.controls.addEventListener('dragging-changed', (event) => {
      const dragging = event.value as boolean
      onDragging(dragging)
      const t = this.target
      if (!t) return
      const o = t.object
      if (dragging) {
        this.start = {
          position: o.position.clone(),
          quaternion: o.quaternion.clone(),
          scale: o.scale.clone(),
        }
        return
      }
      const done = transformOf(o)
      if (this.start) {
        o.position.copy(this.start.position)
        o.quaternion.copy(this.start.quaternion)
        o.scale.copy(this.start.scale)
        this.start = null
      }
      onTransform(t.id, done, true)
    })
    this.controls.addEventListener('objectChange', () => {
      if (this.target) onTransform(this.target.id, transformOf(this.target.object), false)
    })
  }

  set(mode: GizmoMode, target: { id: string; object: Object3D } | null) {
    this.controls.setMode(MODES[mode])
    if (target?.object === this.target?.object) return
    this.target = target
    if (target) this.controls.attach(target.object)
    else this.controls.detach()
  }

  setCamera(camera: Camera) {
    this.controls.camera = camera
  }

  /** snapping steps: metres, degrees and scale; null turns snapping off */
  snap(move: number | null, rotate: number | null, scale: number | null = null) {
    this.controls.setTranslationSnap(move)
    this.controls.setRotationSnap(rotate === null ? null : MathUtils.degToRad(rotate))
    this.controls.setScaleSnap(scale)
  }

  dispose() {
    this.controls.detach()
    this.scene.remove(this.controls.getHelper())
    this.controls.dispose()
  }
}
