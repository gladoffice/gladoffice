// SPDX-License-Identifier: Apache-2.0
/**
 * The neutral light rig of a render when the scene has no light of its own: the same sky
 * and ground light and key light as the view's rig (docs/spec/scene3d.md, The view), with a
 * soft shadow from the key light. To be unified with `./view`'s rig.
 */
import { Vector3 } from 'three'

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
  /** shadow map size and PCF blur radius in texels */
  shadowMap: 2048,
  shadowRadius: 4,
  /** opacity of the ground's shadow */
  groundShadow: 0.25,
} as const
