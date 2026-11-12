// SPDX-License-Identifier: Apache-2.0
/**
 * The neutral light rig and the soft shadows the view's "Rendered" shading and a rendered
 * picture share (docs/spec/scene3d.md, The view; Rendering a picture): a sky and ground
 * light and a key light from over the camera's shoulder, PCF shadow maps, and a shadow
 * catcher on the ground.
 */
import {
  Box3,
  DirectionalLight,
  HemisphereLight,
  Sphere,
  Vector3,
  type Camera,
  type Mesh,
  type Object3D,
} from 'three'

export const RIG = {
  /** hemisphere light: sky colour, ground colour, intensity */
  sky: 0xffffff,
  groundColor: 0x808080,
  hemisphere: 1.6,
  /** key light intensity, and its direction in the camera's frame (right, up, back) */
  key: 1.4,
  keyOffset: new Vector3(1, 2, 3),
  /** the direction of the framing view when there is no camera */
  view: new Vector3(1, 0.7, 1.2),
  /** the background when the scene sets none */
  background: '#ffffff',
  /**
   * shadow map size and PCF blur radius in texels: three's PCF takes five noise-rotated
   * taps, so a wider radius speckles where a shadow meets its object (scene3d.md, Shadows)
   */
  shadowMap: 2048,
  shadowRadius: 1.5,
  /** opacity of the ground's shadow */
  groundShadow: 0.25,
} as const

/**
 * The shadow settings that fit a directional light's shadow camera around `sphere`: the
 * camera's box, the blur and the biases.
 */
export function shadowFit(light: DirectionalLight, sphere: Sphere) {
  const r = sphere.radius
  const distance = light.getWorldPosition(new Vector3()).distanceTo(sphere.center)
  return {
    camera: {
      left: -r,
      right: r,
      top: r,
      bottom: -r,
      near: Math.max(0.001, distance - r * 1.5),
      far: distance + r * 1.5,
    },
    shadow: { radius: RIG.shadowRadius, bias: -0.0005, normalBias: r / 400 },
  }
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

/** the scene's visible bounds, helpers left out */
export function visibleBounds(root: Object3D): Box3 {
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
export function sceneSphere(root: Object3D, box = visibleBounds(root)): Sphere {
  const sphere = box.isEmpty() ? new Sphere(new Vector3(), 1) : box.getBoundingSphere(new Sphere())
  if (!sphere.radius) sphere.radius = 1
  return sphere
}

/**
 * Places the rig's key light for `camera` and the scene's `sphere`: over the camera's
 * shoulder, aimed at the scene's centre, its shadow camera fitted around the scene.
 */
export function placeKeyLight(key: DirectionalLight, camera: Camera, sphere: Sphere): void {
  const offset = RIG.keyOffset.clone().applyQuaternion(camera.quaternion).normalize()
  key.position.copy(sphere.center).addScaledVector(offset, sphere.radius * 3)
  key.target.position.copy(sphere.center)
  key.updateMatrixWorld(true)
  key.target.updateMatrixWorld(true)
  const fit = shadowFit(key, sphere)
  Object.assign(key.shadow.camera, fit.camera)
  Object.assign(key.shadow, fit.shadow)
  key.shadow.camera.updateProjectionMatrix()
}

/**
 * The neutral rig of a render or a 3D clip when the scene has no light of its own: a sky
 * and ground light and a key light that casts the soft shadow (docs/spec/scene3d.md,
 * Rendering a picture). The exported websites' 3D clips use it too (video.md, 12).
 */
export function neutralRig(camera: Camera, sphere: Sphere): [HemisphereLight, DirectionalLight] {
  const sky = new HemisphereLight(RIG.sky, RIG.groundColor, RIG.hemisphere)
  const key = new DirectionalLight(0xffffff, RIG.key)
  key.castShadow = true
  key.shadow.mapSize.set(RIG.shadowMap, RIG.shadowMap)
  placeKeyLight(key, camera, sphere)
  return [sky, key]
}
