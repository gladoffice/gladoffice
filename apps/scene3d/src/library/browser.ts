// SPDX-License-Identifier: Apache-2.0
/**
 * The model library browser (docs/spec/scene3d.md, Model library), loaded on first use.
 * A later lane fills it; until then it shows nothing.
 */
import type { SceneController } from '../controller.svelte'

export function openLibrary(controller: SceneController): void {
  void controller
}
