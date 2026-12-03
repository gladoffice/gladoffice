// SPDX-License-Identifier: Apache-2.0
// The onion skin, the motion paths and the onion settings: one lazy module, imported on the
// first toggle and never at the editor's first open (docs/spec/svg-bones.md, Onion skin and
// motion paths).
export { default as MotionPaths } from './MotionPaths.svelte'
export { default as OnionSettings } from './OnionSettings.svelte'
export { default as OnionSkin } from './OnionSkin.svelte'
