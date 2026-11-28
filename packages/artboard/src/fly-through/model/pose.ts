// SPDX-License-Identifier: Apache-2.0
// A pose as the 3D object's place in the scene (docs/spec/fly-through.md, 3.2): one fixed
// camera (fov 30°, at the origin looking down −z) and the model's PowerPoint transform
// (pptx-3d.md, `am3d:trans`): the bounding sphere scaled to 1 m, turned X then Y then Z
// about its centre, and moved to the depth where its diameter on the frame is the pose's
// size. Pure: the poster, the live view and the PowerPoint export all read it.
import {
  am3dModelMatrix,
  ANGLE_PER_DEGREE,
  EMU_PER_METER,
  type Model3dTransform,
} from '@gladoffice/scene3d-core/am3d'
import type { Model3dCamera } from '@gladoffice/scene3d-core/embed'
import type { Model3dElement } from '../../types'
import type { ModelPose, ModelFlyThrough } from '../../types-fly-through'

type Frame = { width: number; height: number }

/** the fly-through's vertical field of view, degrees */
export const FLY_THROUGH_FOV = 30
/** the PowerPoint name of the object on every slide, so that Morph moves it */
const FLY_THROUGH_OBJECT_NAME = '!!fly-through-object'

/** the camera looks at this distance; the eye is at the origin whatever the pose */
const LOOK = 2 / Math.tan((FLY_THROUGH_FOV * Math.PI) / 360)

/** the fixed camera, as a 3D model element's orbit camera */
export const FLY_THROUGH_CAMERA: Model3dCamera = {
  azimuth: 0,
  elevation: 0,
  distance: LOOK,
  fov: FLY_THROUGH_FOV,
  target: [0, 0, -LOOK],
}

/** px on the frame per metre at 1 m from the eye */
const focal = (frame: Frame) => frame.height / 2 / Math.tan((FLY_THROUGH_FOV * Math.PI) / 360)

const emu = (metres: number) => Math.round(metres * EMU_PER_METER)

/** the pose as the model's PowerPoint transform (the GLB's coordinates to the scene) */
export function poseTransform(
  flyThrough: Pick<ModelFlyThrough, 'bounds'>,
  pose: ModelPose,
  frame: Frame,
): Model3dTransform {
  const f = focal(frame)
  const radius = Math.max(1e-6, pose.size / 2)
  // the depth where a sphere of 1 m shows `radius` px from its centre to its outline
  const depth = Math.sqrt(1 + (f / radius) ** 2)
  const [cx, cy, cz] = flyThrough.bounds.center
  return {
    preTrans: [emu(-cx), emu(-cy), emu(-cz)],
    scale: Array.from({ length: 3 }, () => ({
      n: 1_000_000,
      d: Math.max(1, Math.round(flyThrough.bounds.radius * 1_000_000)),
    })) as Model3dTransform['scale'],
    rot: [pose.rx, pose.ry, pose.rz].map((a) => Math.round(a * ANGLE_PER_DEGREE)) as [
      number,
      number,
      number,
    ],
    postTrans: [
      emu(((pose.x - frame.width / 2) * depth) / f),
      emu(((frame.height / 2 - pose.y) * depth) / f),
      emu(-depth),
    ],
  }
}

/** the pose's model matrix, column-major (three.js `Matrix4.fromArray`) */
export const poseMatrix = (
  flyThrough: Pick<ModelFlyThrough, 'bounds'>,
  pose: ModelPose,
  frame: Frame,
) => am3dModelMatrix(poseTransform(flyThrough, pose, frame))

/** where a website's design frame lies on a viewport, as its page lays out its content (2.5) */
export interface DesignPlace {
  x: number
  y: number
  scale: number
}

/**
 * The design frame's place on a viewport of `view`'s size: a page laid out by CSS
 * (`responsive`) keeps its design width at most and centres it, a scaled page fills the
 * width; both from the viewport's top. The one placement of a website's fly-through
 * (docs/spec/fly-through.md, 2.5, Breakpoints): the editor draws the design frame as is.
 */
export function designPlace(view: Frame, design: Frame & { responsive?: boolean }): DesignPlace {
  const fit = view.width / design.width
  const scale = design.responsive ? Math.min(1, fit) : fit
  return { x: (view.width - design.width * scale) / 2, y: 0, scale }
}

const r2 = (v: number) => Math.round(v * 100) / 100

/** what a stop's poster is drawn for: the pose, the frame and the model */
export function poseKey(
  flyThrough: Pick<ModelFlyThrough, 'src'>,
  pose: ModelPose,
  frame: Frame,
): string {
  const p = [pose.x, pose.y, pose.size, pose.rx, pose.ry, pose.rz].map(r2).join(',')
  return `${p}|${frame.width}x${frame.height}|${flyThrough.src.length}:${flyThrough.src.slice(-24)}`
}

/**
 * The object at a pose as a 3D model element filling the frame: its camera the fly-through's, its
 * matrix the pose's, the PowerPoint transform in its `pptx` record (what the writer puts in
 * `am3d:trans`). Its poster is drawn like any 3D model's.
 */
export function flyThroughElement(
  flyThrough: ModelFlyThrough,
  pose: ModelPose,
  frame: Frame,
  poster?: string,
): Model3dElement {
  const transform = poseTransform(flyThrough, pose, frame)
  return {
    id: 'fly-through-object',
    type: 'model3d',
    name: FLY_THROUGH_OBJECT_NAME,
    src: flyThrough.src,
    camera: { ...FLY_THROUGH_CAMERA, target: [...FLY_THROUGH_CAMERA.target] },
    bounds: { center: [...flyThrough.bounds.center], radius: flyThrough.bounds.radius },
    matrix: am3dModelMatrix(transform),
    x: 0,
    y: 0,
    width: frame.width,
    height: frame.height,
    rotation: 0,
    opacity: 1,
    pptx: { transform },
    ...(poster ? { poster } : {}),
  }
}

/** whether a frame point (px) is on the pose's sphere */
export const onSphere = (pose: ModelPose, x: number, y: number): boolean =>
  Math.hypot(x - pose.x, y - pose.y) <= pose.size / 2
