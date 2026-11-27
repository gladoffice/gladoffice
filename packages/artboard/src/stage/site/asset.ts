// SPDX-License-Identifier: Apache-2.0
/**
 * The stage runtimes (docs/spec/slides-stage.md, 5): `./<kind>.ts` built by Vite's worker
 * pipeline into one self-contained ES module per kind (three.js only in the model's), read
 * back from our own origin when a deck or website with that kind of stage is exported.
 */
import type { StageKind } from '../../types-stage'
import stripUrl from './strip.ts?worker&url'
import roadUrl from './road.ts?worker&url'
import modelUrl from './model.ts?worker&url'
import canvasUrl from './canvas.ts?worker&url'

const URLS: Record<StageKind, string> = {
  strip: stripUrl,
  road: roadUrl,
  model: modelUrl,
  canvas: canvasUrl,
}

/** the runtime of one kind, as the text of its module */
export async function stageScript(kind: StageKind): Promise<string> {
  const response = await fetch(URLS[kind])
  if (!response.ok) throw new Error(`The stage script did not load (${response.status}).`)
  return response.text()
}
