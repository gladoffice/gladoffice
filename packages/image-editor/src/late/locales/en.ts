// SPDX-License-Identifier: Apache-2.0
// The picture editor's late strings (late/strings.svelte.ts): parts that load on use, never in
// its first open. English is the source and defines the key set.
export const en = {
  rotateAngle: 'Rotate by angle',
  rotateAngleField: 'Angle',
  rotateAngleHint: 'Positive turns clockwise, negative counter-clockwise.',
  transform: 'Transform',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'Drag a corner to warp, Shift+drag to scale, drag inside to move',
  textHint: 'Type, then press Ctrl+Enter or click outside',
  copyPressKeys: 'The clipboard cannot be written here. Press {keys} instead.',
  removingBackground: 'Removing the background…',
  magneticHint: 'Click to start, move along the edge, double-click or Enter to close',
  penHint: 'Click to add points, drag for smooth ones; click the first point to close',
  warpHint: 'Drag a point to bend the image; Enter applies, Escape cancels',
  sampleAllLayers: 'Sample all layers',
  swapSides: 'Swap width and height',
  foregroundToTransparent: 'Foreground to transparent',
  batchFailed: 'The images could not be exported: {error}',
  batchProgress: '{current} of {total}',
}
