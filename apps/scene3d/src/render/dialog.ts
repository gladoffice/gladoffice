// SPDX-License-Identifier: Apache-2.0
/**
 * Render picture (docs/spec/scene3d.md, Rendering a picture): the dialog, loaded on use.
 * A later lane fills it; until then it shows nothing.
 */
import type { SceneController } from '../controller.svelte'

export function openRenderDialog(controller: SceneController): void {
  void controller
}
