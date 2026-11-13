// SPDX-License-Identifier: Apache-2.0
/**
 * Whether a 3D model moves (docs/spec/video.md, 12): its GLB has animations or its camera
 * turns; else a video shows its poster. The same tests as core's `glbBytes`, `glbAnimated`
 * and `modelMoves` (`@gladoffice/scene3d-core/embed`; glb-url.test.ts checks they agree),
 * repeated here because a video's first open asks them and loads nothing of core
 * (scene3d-embed.md, Budgets).
 */
import { fromBase64 } from '@gladoffice/platform/base64'
import { GLB_DATA_URL } from './glb-url'

/** the bytes of a GLB data URL, or null */
export const glbBytes = (src: string): Uint8Array | null =>
  GLB_DATA_URL.test(src) ? fromBase64(src.slice(src.indexOf(',') + 1)) : null

/** a node's saved recipe has a spinning group (scene3d.md, Spinning groups) */
const spins = (node: unknown): boolean => {
  const recipe = (node as { extras?: { gladoffice?: { recipe?: { parts?: unknown } } } } | null)
    ?.extras?.gladoffice?.recipe
  return (
    Array.isArray(recipe?.parts) &&
    recipe.parts.some((p: unknown) => !!p && typeof p === 'object' && 'spin' in p)
  )
}

/** the GLB's JSON chunk has animations, or a recipe with a spinning group */
function glbAnimated(bytes: Uint8Array): boolean {
  if (bytes.length < 20) return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) return false
  const length = view.getUint32(12, true)
  if (view.getUint32(16, true) !== 0x4e4f534a || 20 + length > bytes.length) return false
  try {
    const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))) as {
      animations?: unknown
      nodes?: unknown
    } | null
    if (Array.isArray(json?.animations) && json.animations.length > 0) return true
    // a recipe's spinning group turns with no animation (scene3d.md, Spinning groups)
    return Array.isArray(json?.nodes) && json.nodes.some(spins)
  } catch {
    return false
  }
}

/** whether a 3D clip moves: its GLB has animations or its camera turns; else it is its poster */
export const modelMoves = (bytes: Uint8Array, turn?: number): boolean =>
  // core clamps the turn to ±TURN_MAX, which is not 0 exactly when the turn is not
  (typeof turn === 'number' && Number.isFinite(turn) && turn !== 0) || glbAnimated(bytes)
