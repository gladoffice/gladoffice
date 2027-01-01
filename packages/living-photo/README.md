<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/living-photo

Living Photo: a still photo that moves in a seamless loop (water, clouds, glow, rays,
sparkles, fog, depth, a slow push), while the subject stays still. The data model, its cleaning,
the plan, the WebGL1 runtime, its CPU reference, the analysis and the mask brush. Apache-2.0, no
npm dependencies. On unless a build sets `GLADOFFICE_FEATURE_LIVING=off`.

## Public API

- `.`: the data model (`LivingPhoto`, `LivingLayer`, `LivingPlan`, `LivingRuntime`),
  `DEFAULT_LAYERS`, `RANGES`, `PERIOD`, `PRESETS`, `PRESET_WATER`, `MAX_LIVE`…;
  `cleanLiving(x)` (the one gate for `.glad` reading, templates and AI ops; `undefined`
  when nothing living is left); `livingPlan(living, input)` (the compact plan the
  runtime draws; no `living` plays the `sea` preset);
  `presetLayers(id)` (a preset's layers at their defaults).
- `./runtime`: `livingRuntime()` with `prepare`, `mount`, `frame`, `still`, `dispose`, and
  `LIVING_SOURCE` (its source, for exported HTML).
- `./analyse`: `detect` (the water and sky of a photo), `fillRegion`, `freezeNear`, `guidedFeather`.
  `./brush`: the masks: `emptyMasks`, `paint`, `fill`, `packMasks` and `unpackMasks`.

## Layout

- `src/types.ts`: the model, defaults, presets. `src/clean.ts`, `src/plan.ts`: pure.
- `src/runtime.ts`: one shared WebGL1 context (an OffscreenCanvas, else a hidden canvas)
  draws every living picture and hands each frame to the picture's own `bitmaprenderer`
  (or 2D) canvas. Passes per frame: a bright pass and god rays at ¼ size, sparkles as
  `GL_POINTS` riding the water, the composite, the grade. The photo is uploaded once at
  long side ≤ 2048 and upsampled ×2 (Catmull-Rom, unsharp 0.35) when the output is larger.
- `src/near-field.ts`: the depth layer's nearness from the horizon, the masks and the near/far
  brush; self-contained too, and handed to the runtime.
- `src/reference.ts`: the phase, the harmonics, the mask weights and the water and cloud
  displacement in TypeScript, the same formulas as the GLSL, and the sparkles' draw.

## Rules

- `livingRuntime` is self-contained: it references nothing outside its own body (it is
  serialized with `toString()`). Its constants `K` equal `LIVING_K` in reference.ts; a
  test parses them out of `LIVING_SOURCE`. Change both together.
- Time enters only as the phase φ = ((still + t) mod period) / period, and every angular
  frequency is a whole harmonic of the period (`speed` picks k): `frame(t)` equals
  `frame(t + period)` exactly. No `Math.random`: sparkles and grain come from the seed.
- WebGL1 only, no extensions or float textures. No context, a shader that does not
  compile or a lost context: `prepare` resolves false, `frame`/`still` null, `mount` draws
  nothing, and the host shows the still or the photo.
- At most `MAX_LIVE` (6) pictures play at once, at most 30 fps, none off screen or in a
  hidden tab; backing store by DPR ≤ 2, long side ≤ 2048.

## Test

- `bun run --filter @gladoffice/living-photo test` and `… typecheck`.
- `tests/clean.test.ts`, `tests/plan.test.ts`, `tests/reference.test.ts`,
  `tests/depth.test.ts`, `tests/runtime-source.test.ts`: pure (jsdom has no WebGL). The GL path is checked by eye
  in a Chromium harness (GPU, `--use-angle=gl`) and by the E2E
  `e2e/web/living-photo.spec.ts`.

Spec: [docs/spec/living-photo.md](../../docs/spec/living-photo.md).
