// SPDX-License-Identifier: Apache-2.0
/**
 * Packed folders whose files may be missing (docs/spec/architecture.md, Large files outside
 * git): `assets:fetch` says so in one line and goes on, and the build warns instead of
 * refusing. A folder leaves this list once its pack is published and every job that builds
 * the web app fetches it. The push tier's sparse build (.github/workflows/web.yml) fetches
 * the fonts, the model and SVG asset libraries and the AI fill's model only, so a folder it
 * does not fetch stays here, or that build would refuse without it: add the group to web.yml's
 * `packs:` first, then remove the folder here.
 *
 * Published, not fetched by that build: the speech files (docs/spec/tts.md, 6), Smart Denoise's
 * model (docs/spec/image-editor.md, Smart Denoise), the video templates' motion previews
 * (docs/spec/architecture.md, Templates, Motion previews), the classical MusicXML scores
 * (docs/spec/music-library.md, MusicXML pack), the maps' data (docs/spec/map-element.md, 1) and
 * the desktop app's spelling dictionaries (docs/spec/desktop-electron.md, Spelling in the
 * documents editor). No pack yet: Colorize's model (docs/spec/image-editor.md, Colorize).
 * The model library stays until its packs' upload is confirmed (TODO.md, 3D, before Beta
 * release; docs/spec/scene3d.md, Model library).
 */
export const OPTIONAL_FOLDERS = [
  'packages/model-library/files/',
  'packages/tts/files/',
  'packages/cutout/colorize/',
  'packages/cutout/denoise/',
  'packages/templates/assets/motion/',
  'packages/geo/files/',
  'packages/music-library/library/scores/',
  'packages/fonts/dict/',
]

/** Whether a repository-relative path is in an optional packed folder. */
export const isOptional = (rel) => OPTIONAL_FOLDERS.some((folder) => rel.startsWith(folder))
