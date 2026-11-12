// SPDX-License-Identifier: Apache-2.0
/**
 * The neutral light rig and the soft shadows the view's "Rendered" shading and a rendered
 * picture share (docs/spec/scene3d.md, The view; Rendering a picture): a sky and ground
 * light and a key light from over the camera's shoulder, PCF shadow maps, and a shadow
 * catcher on the ground.
 */
import { Vector3, type DirectionalLight, type Sphere } from 'three'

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
