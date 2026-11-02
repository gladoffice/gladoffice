// SPDX-License-Identifier: Apache-2.0
/**
 * The Select tool can also pick an image on the page, only to copy or save it
 * (docs/spec/editors.md, PDF ribbon and adding pages). Moving or editing it stays in Edit.
 */
import type { ImagePlacement } from '@/engine/convert/extractImages';
import { annotationStore, type ImageSelection } from '@/app/stores/annotationStore';
import { documentStore } from '@/app/stores/documentStore';

/** The topmost image under a page-space point (the last one painted), or null. */
export function hitImage(
  placements: ImagePlacement[],
  point: { x: number; y: number },
): ImagePlacement | null {
  for (let i = placements.length - 1; i >= 0; i--) {
    const { left, bottom, right, top } = placements[i]!.bounds;
    if (point.x >= left && point.x <= right && point.y >= bottom && point.y <= top)
      return placements[i]!;
  }
  return null;
}

/** The chosen image while it still names an object of the open document. */
export function selectedImage(): ImageSelection | null {
  const image = annotationStore.getState().imageSelection;
  const state = documentStore.getState();
  if (!image || !state.doc || state.revision !== image.revision) return null;
  return image;
}
