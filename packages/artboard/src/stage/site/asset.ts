// SPDX-License-Identifier: Apache-2.0
/**
 * The stage runtimes (docs/spec/slides-stage.md, 5): `./<kind>.ts` built by Vite's worker
 * pipeline into one self-contained ES module per kind (three.js only in the model's), read
 * back from our own origin when a deck or website with that kind of stage is exported.
 */
import type { StageRuntime } from '../space/needs'
import stripUrl from './strip.ts?worker&url'
import roadUrl from './road.ts?worker&url'
import modelUrl from './model.ts?worker&url'
import spaceUrl from './space.ts?worker&url'
import space3dUrl from './space-3d.ts?worker&url'
import canvasUrl from './canvas.ts?worker&url'
import fixedUrl from './fixed.ts?worker&url'
import layersUrl from './layers.ts?worker&url'

const URLS: Record<StageRuntime, string> = {
  strip: stripUrl,
  road: roadUrl,
  model: modelUrl,
  space: spaceUrl,
  'space-3d': space3dUrl,
  canvas: canvasUrl,
  fixed: fixedUrl,
  layers: layersUrl,
}

/** the runtime of one kind, as the text of its module */
export async function stageScript(kind: StageRuntime): Promise<string> {
  const response = await fetch(URLS[kind])
  if (!response.ok) throw new Error(`The stage script did not load (${response.status}).`)
  return response.text()
}
