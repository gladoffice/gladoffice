// SPDX-License-Identifier: Apache-2.0
/**
 * The shape gallery, loaded on first use (docs/spec/svg-editor.md, Basic shapes): the
 * flyout's first open, a shape layer selected, or a resize of one. `shapeKit.current` is
 * reactive, so handles and thumbnails appear once it has arrived.
 */
type ShapeKit = typeof import('./shape-path')

class LoadedKit {
  current = $state.raw<ShapeKit | null>(null)
}

export const shapeKit = new LoadedKit()

let loading: Promise<ShapeKit> | null = null

export function loadShapeKit(): Promise<ShapeKit> {
  loading ??= import('./shape-path').then(
    (kit) => (shapeKit.current = kit),
    (error: unknown) => {
      // a failed load (offline) may be tried again
      loading = null
      throw error
    },
  )
  return loading
}
