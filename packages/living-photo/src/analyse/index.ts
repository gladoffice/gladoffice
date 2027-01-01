// SPDX-License-Identifier: Apache-2.0
// Living Photo's analysis (docs/spec/living-photo.md, 4.3): detect, the guided feather,
// click to fill and freeze near water or sky. Pure TypeScript on RGBA: no DOM, so it runs
// in a worker and in the CLI.
export { detect, DETECT_MIN, WORK_SIDE, type Detection } from './detect'
export { featherRadius, guidedFeather } from './feather'
export { fillRegion, FILL_TOLERANCE } from './fill'
export { freezeNear } from './freeze'
export { boxBlur, components, luminance, smooth } from './planes'
export { WATER_MIN } from './water'
