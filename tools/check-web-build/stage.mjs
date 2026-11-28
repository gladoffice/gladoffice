// SPDX-License-Identifier: Apache-2.0
// The continuous stage's budgets (docs/spec/slides-stage.md, 5 and 7).
import { lazyErrors } from './viewers.mjs'

/**
 * Nothing of the stage but its types enters the initial shell or a first open: the kinds,
 * the engine's drawing and moves, StageBackdrop, the show's and Stage mode's components and
 * the website runtimes load with `import()`. The file's reader and writer (`sanitize.ts`,
 * `edit.ts`), the hosts' shot (`shot.ts`) and the names (`names.ts`) are the exceptions, with
 * the parts of the reader it calls synchronously for every file with a stage (the .glad
 * reader's `sanitizeStages` runs inside its synchronous clean-up): `canvas/sanitize.ts`
 * (0.8 KiB Brotli), `space/sanitize.ts` (1.1 KiB; every stop's entry goes through
 * `cleanSpaceStop`) and `layers/sanitize.ts` (0.7 KiB; every kind's `layers`).
 */
const stageLazyModule =
  /packages\/artboard\/src\/(?:stage\/(?!(?:sanitize|edit|shot|names|canvas\/sanitize|space\/sanitize|layers\/sanitize|fixed\/sanitize)\.ts$)|components\/stage\/|components\/canvas\/StageBackdrop\.svelte|components\/show\/Stage(?:Show|Planes)\.svelte|agent\/stage-ops\.ts$)/

/** Errors for any part of the stage loaded on use in the shell or a first open */
export const stageLazyErrors = (report) =>
  lazyErrors(report, stageLazyModule, 'the continuous stage')

/** each kind's runtime of an exported deck or website, Brotli */
export const STAGE_RUNTIME_BROTLI = {
  strip: 24 * 1024,
  road: 40 * 1024,
  model: 200 * 1024,
  // boards and the light field only, as a road's
  space: 40 * 1024,
  // a space with 3D objects or a WebGL environment: three.js inlined (owner-approved,
  // 2026-11-27: lazy, written only when a space needs WebGL; the model's 200 KiB plus the
  // space's camera, environment and bodies)
  'space-3d': 220 * 1024,
  canvas: 8 * 1024,
  // a scene of DOM boxes, as a canvas's (docs/spec/slides-stage.md, 13.5)
  fixed: 8 * 1024,
  // the background layers' code (slides-stage.md, 12.6): written only for a stage with layers,
  // run before its kind's runtime, so the kinds' runtimes carry none of it
  layers: 8 * 1024,
}

/** the runtimes that may hold three.js */
const WITH_THREE = new Set(['model', 'space-3d'])

/**
 * The stage runtimes (`js/stage-<kind>.js`): each one chunk of the worker pipeline
 * (`?worker&url`) that loads no other chunk (`workerImports`, the build report), never a
 * page chunk, within its budget; `sizes` for the summary.
 */
export function stageRuntimeChecks(report) {
  const errors = []
  const size = new Map((report.sizes ?? []).map((entry) => [entry.file, entry.brotli ?? 0]))
  const sizes = {}
  for (const [kind, budget] of Object.entries(STAGE_RUNTIME_BROTLI)) {
    const entry = new RegExp(`packages/artboard/src/stage/site/${kind}\\.ts$`)
    const chunks = Object.entries(report.modules ?? {}).filter(([, modules]) =>
      modules.some((id) => entry.test(id.replaceAll('\\', '/'))),
    )
    if (!chunks.length) errors.push(`No chunk of the ${kind} stage runtime was built`)
    if (chunks.length > 1)
      errors.push(`The ${kind} stage runtime is in ${chunks.length} chunks; it must be one file`)
    let bytes = 0
    for (const [chunk, modules] of chunks) {
      // three.js only in the 3D object's and the 3D space's runtimes
      if (
        !WITH_THREE.has(kind) &&
        modules.some((id) => /node_modules\/three\//.test(id.replaceAll('\\', '/')))
      )
        errors.push(
          `The ${kind} stage runtime holds three.js; only stage-model.js and stage-space-3d.js may`,
        )
      // no glTF decoders: inlined, they compile WebAssembly and resolve their files against the
      // module's address at load, which a presented page's policy and its blob: script refuse
      const decoders = modules.filter((id) =>
        /\/(?:meshopt_decoder\.module|KTX2Loader|DRACOLoader)\.js$|scene3d-core\/src\/io\/decoders\.ts$/.test(
          id.replaceAll('\\', '/'),
        ),
      )
      if (decoders.length)
        errors.push(
          `The ${kind} stage runtime holds the glTF decoders (${decoders.map((id) => id.split('/').pop()).join(', ')}); the exported runtime draws without them`,
        )
      // one self-contained file: an exported page loads it alone (no chunk of its own to fetch)
      const loads = report.workerImports?.[chunk] ?? []
      if (loads.length)
        errors.push(
          `The ${kind} stage runtime ${chunk} loads other chunks (${loads.join(', ')}); it must be one self-contained file`,
        )
      if (!chunk.startsWith('worker:')) {
        errors.push(`${chunk} bundles the ${kind} stage runtime; it must be a file of its own`)
        continue
      }
      bytes += size.get(chunk.replace(/^worker:/, '')) ?? 0
    }
    sizes[kind] = bytes
    if (bytes > budget)
      errors.push(
        `The ${kind} stage runtime is ${(bytes / 1024).toFixed(1)} KiB Brotli, over its budget of ${budget / 1024} KiB.`,
      )
  }
  return { errors, sizes }
}
