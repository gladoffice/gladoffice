// SPDX-License-Identifier: Apache-2.0
// The standard rigs and their motions (docs/spec/svg-asset-library.md, 6 and 10). The JSON
// files beside this module are the one copy: the SVG Vector editor (`@gladoffice/svg/library`)
// re-exports them, the asset checker (tools/svg-assets) reads them by path and the
// platformer fly-through samples its hero from them. Loaded on use, never in an initial bundle.
import humanoidMotions from './motions/humanoid-v1.json'
import quadrupedMotions from './motions/quadruped-v1.json'
import humanoid from './rigs/humanoid-v1.json'
import quadruped from './rigs/quadruped-v1.json'
import type { MotionLibrary, Rig } from './pose'

export const RIGS: Record<string, Rig> = {
  'humanoid-v1': humanoid as unknown as Rig,
  'quadruped-v1': quadruped as unknown as Rig,
}

export const MOTIONS: Record<string, MotionLibrary> = {
  'humanoid-v1': humanoidMotions as unknown as MotionLibrary,
  'quadruped-v1': quadrupedMotions as unknown as MotionLibrary,
}
