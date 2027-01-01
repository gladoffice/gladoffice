// SPDX-License-Identifier: Apache-2.0
/**
 * Packed folders whose files may be missing (docs/spec/architecture.md, Large files outside
 * git): `assets:fetch` says so in one line and goes on, and the build warns instead of
 * refusing, so a checkout or the push tier's build (.github/workflows/web.yml) can do without
 * them. A deploy cannot: tools/check-deploy.mjs refuses a build without any pinned pack.
 * A new group stays off this list, and web.yml's build fetches it, unless it is large and the
 * app says or hides what is missing. Each line gives its reason.
 */
export const OPTIONAL_FOLDERS = [
  // 56 MB; offline speech says that it is not available
  'packages/tts/files/',
  // 259 MB; Transcribe says that it is not available
  'packages/stt/files/',
  // 228 MB (docs/spec/translate-offline.md); Translate document then needs an AI provider
  'packages/translate/files/',
  // no pack yet (Beta, docs/spec/image-editor.md, Colorize)
  'packages/cutout/colorize/',
  // 57 MB; the image editor hides Smart Denoise
  'packages/cutout/denoise/',
  // 605 MB; the desktop app offers no larger model
  'packages/cutout/larger/',
  // 13 MB; a video card draws its live render instead, and the build asks for no poster
  'packages/templates/assets/motion/',
  // 46 MB, for the library's Download › MusicXML only
  'packages/music-library/library/scores/',
  // 258 MB, for the font site only: the desktop app downloads its spelling dictionaries there
  'packages/fonts/dict/',
]

/** Whether a repository-relative path is in an optional packed folder. */
export const isOptional = (rel) => OPTIONAL_FOLDERS.some((folder) => rel.startsWith(folder))
