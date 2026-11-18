// SPDX-License-Identifier: Apache-2.0
// The Living Photo runtime, loaded on use (docs/spec/living-photo.md, 3.2): the first living
// picture to play or to show its still imports `@gladoffice/living-photo/runtime`; nothing
// else does, so a page without a living picture never downloads it, and a build with
// FEATURE_LIVING off does not hold it (the import folds away).
import type { LivingPlan, LivingRuntime } from '@gladoffice/living-photo'
import { FEATURE_LIVING } from '@gladoffice/platform/features'

let loaded: LivingRuntime | null = null
let loading: Promise<LivingRuntime | null> | null = null

/** the one runtime of the app (its WebGL context is shared); null with the switch off */
export function loadLivingRuntime(): Promise<LivingRuntime | null> {
  if (!FEATURE_LIVING) return Promise.resolve(null)
  loading ??= import('@gladoffice/living-photo/runtime').then(
    (m) => (loaded = m.livingRuntime()),
    () => {
      // offline before the chunk was cached: the photo shows; a later use tries again
      loading = null
      return null
    },
  )
  return loading
}

/** the runtime if it has loaded */
export const livingRuntimeNow = (): LivingRuntime | null => loaded

/**
 * The runtime the app's players hand the pieces (pieces.ts `livePieces`). Once loaded it
 * is the runtime itself. Before that, `mount` starts the load and returns a stand-in clock
 * (an animation that changes nothing, timed as the step) which the player pauses, seeks and
 * cancels as usual; when the runtime arrives it mounts over the box and its own clock
 * follows the stand-in's every frame. So the first page to play a living picture plays it
 * live as soon as the runtime is there, without the player waiting.
 */
export function liveLivingRuntime(): LivingRuntime | null {
  if (!FEATURE_LIVING) return null
  if (loaded) return loaded
  return {
    prepare: async (plan) => !!(await (await loadLivingRuntime())?.prepare(plan)),
    frame: async (plan, w, h, t) => (await loadLivingRuntime())?.frame(plan, w, h, t) ?? null,
    still: async (plan, w, h) => (await loadLivingRuntime())?.still(plan, w, h) ?? null,
    dispose: () => loaded?.dispose(),
    mount: (box, plan, local, paused) =>
      loaded ? loaded.mount(box, plan, local, paused) : mountLater(box, plan, local, paused),
  }
}

function mountLater(box: HTMLElement, plan: LivingPlan, local: number, paused: boolean) {
  if (typeof box.animate !== 'function') return { a: [], u: () => {} }
  const clock = box.animate([], {
    duration: Math.max(1, plan.d),
    iterations: plan.r || Infinity,
    delay: -local,
    fill: 'both',
  })
  if (paused) clock.pause()
  let gone = false
  let real: { a: Animation[]; u: () => void } | null = null
  let raf = 0
  const follow = () => {
    if (gone || !real) return
    for (const a of real.a) {
      if (clock.playState === 'paused' && a.playState !== 'paused') a.pause()
      if (clock.playState === 'running' && a.playState === 'paused') a.play()
      if (clock.currentTime !== null) a.currentTime = clock.currentTime
    }
    raf = requestAnimationFrame(follow)
  }
  void loadLivingRuntime().then((rt) => {
    if (gone || !rt) return
    const t = clock.currentTime
    real = rt.mount(box, plan, typeof t === 'number' ? t : local, clock.playState === 'paused')
    follow()
  })
  return {
    a: [clock],
    u: () => {
      gone = true
      cancelAnimationFrame(raf)
      clock.cancel()
      real?.u()
    },
  }
}
