// SPDX-License-Identifier: Apache-2.0
// The Animate panel's lazy chunk (docs/spec/editors.md, Animate panel): the picker, the
// parameters and the previews, imported when the panel first shows.
export { default as MotionPicker } from './MotionPicker.svelte'
// The panel's parts read these through the awaited module (`m.MotionParams`), which knip cannot follow.
/** @public */
export { default as MotionParams } from './MotionParams.svelte'
/** @public */
export { cameraSample, effectSample } from './samples'
