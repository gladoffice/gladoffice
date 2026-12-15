// SPDX-License-Identifier: Apache-2.0
/**
 * Packed folders whose pack is not published yet (docs/spec/architecture.md, Large files
 * outside git): files of these folders may be missing. `assets:fetch` says so in one line
 * and goes on, and the build warns instead of refusing. The model library stays here until
 * the owner uploads its pack (docs/spec/scene3d.md, Model library), the SVG asset library
 * until its first pack is published (docs/spec/svg-asset-library.md, 14), and the speech files
 * until their pack is published (docs/spec/tts.md, 6), and the image editor's AI fill model
 * until its pack is published (docs/spec/image-editor.md, Content-aware fill, AI mode), and its
 * Colorize model until its pack is published (docs/spec/image-editor.md, Colorize), and its
 * Smart Denoise model until its pack is published (docs/spec/image-editor.md, Smart Denoise), and the
 * video templates' motion previews until their first pack is published (docs/spec/
 * architecture.md, Templates, Motion previews), the classical MusicXML scores until their first
 * pack is published (docs/spec/music-library.md, MusicXML pack), the maps' data until its
 * pack is published (docs/spec/map-element.md, 1) and the desktop app's spelling
 * dictionaries until their pack is published (docs/spec/desktop-electron.md, Spelling in the
 * documents editor); then remove each folder.
 */
export const OPTIONAL_FOLDERS = [
  'packages/model-library/files/',
  'apps/svg/library/',
  'packages/tts/files/',
  'packages/cutout/inpaint/',
  'packages/cutout/colorize/',
  'packages/cutout/denoise/',
  'packages/templates/assets/motion/',
  'packages/geo/files/',
  'packages/music-library/library/scores/',
  'packages/fonts/dict/',
]

/** Whether a repository-relative path is in an optional packed folder. */
export const isOptional = (rel) => OPTIONAL_FOLDERS.some((folder) => rel.startsWith(folder))
