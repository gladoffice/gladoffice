// SPDX-License-Identifier: Apache-2.0
/**
 * The Render picture dialog's strings (English source). The lead merges these keys into
 * `../locales/en.ts`; the dialog takes them as its `strings`.
 */
export const renderStrings = {
  renderTitle: 'Render picture',
  renderSize: 'Size',
  renderPresetHd: 'Landscape, 1920 × 1080',
  renderPresetSquare: 'Square, 1080 × 1080',
  renderPresetPortrait: 'Portrait, 1080 × 1920',
  renderPreset4k: '4K, 3840 × 2160',
  renderPresetCustom: 'Custom',
  renderWidth: 'Width (px)',
  renderHeight: 'Height (px)',
  renderFormat: 'Format',
  renderTransparent: 'Transparent background',
  renderTransparentJpeg: 'JPEG pictures cannot be transparent',
  renderGround: 'Shadow on the ground',
  renderStart: 'Render',
  renderWorking: 'Rendering…',
  renderCancel: 'Cancel',
  renderErrorSize: 'Width and height must be {min} to {max} pixels on this device.',
  renderErrorTransparent: 'A transparent background needs PNG or WebP.',
  renderErrorWebgl: 'This browser cannot render 3D pictures.',
  renderErrorFormat: 'This browser cannot write {format} pictures.',
  renderFailed: 'The picture could not be rendered.',
} as const

export type RenderStrings = Record<keyof typeof renderStrings, string>
