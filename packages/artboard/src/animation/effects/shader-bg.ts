// SPDX-License-Identifier: Apache-2.0
// Shader background (docs/spec/motion.md, 2.14 and 9.11): a loop on a shape whose box shows
// one of our shader presets, drawn by the shader runtime (shader.ts) for the step's clock.
// The keyframes only carry the loop's phase for the sampler; static exports show the still
// frame or the designed gradient (shader-still.ts).
import type { MotionEffect } from '../registry'
import { shaderPlan } from '../shader-presets'

export const shaderBg: MotionEffect = {
  id: 'shader-bg',
  kind: 'loop',
  duration: 20000,
  easing: 'linear',
  params: { preset: 'aurora', colors: '', speed: 1, intensity: 0.6, still: 0 },
  keyframes: () => [
    { o: 0, ph: 0 },
    { o: 1, ph: 1 },
  ],
  runtime: (ctx) => ({ gl: shaderPlan(ctx) }),
  reduced: 'none',
  // the shape is written with its still frame as a picture fill; the loop is listed
  pptx: null,
  video: "the frame renderer draws artboardShader().still(plan, w, h, t) at the sampler's ph",
}
