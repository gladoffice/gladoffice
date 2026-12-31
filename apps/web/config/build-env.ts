// SPDX-License-Identifier: Apache-2.0
// What this build is, read once when the config loads: its paths, the sites it writes beside
// dist (templates, pictures, fonts, the music library), its feature switches and each kind's
// editor entry. vite.config.ts and its plugins read these values.
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeMusicLibrary } from './music-library'
import { templateSiteBase } from './template-site'
import { stylepickData } from './stylepick-data'
import { sparseBuild } from './packed-files'
import { kindBuild, kindsWith } from '../src/shell-registry'

export const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const repoRoot = resolve(appRoot, '../..')
export const outDir = resolve(repoRoot, 'dist')
// The template site, built beside dist (docs/spec/architecture.md, Templates).
export const templateSiteDir = resolve(repoRoot, 'dist-tmpl')
export const templatesUrl = process.env.GLADOFFICE_TEMPLATES_URL
  ? templateSiteBase(process.env.GLADOFFICE_TEMPLATES_URL)
  : undefined
// Without a template site, a build serves the template files from dist/templates/,
// relative to the page; dev servers read the package's own files.
export const ownTemplates = 'templates/'
// The picture sites, in order, built beside dist (docs/spec/architecture.md, Pictures
// site): site 0 in dist-img/, site N in dist-img<N>/. Without them the pictures stay with
// the template files, in their img/ folder (dist/templates/img/ or dist-tmpl/img/).
export const imagesUrls = process.env.GLADOFFICE_IMAGES_URL
  ? process.env.GLADOFFICE_IMAGES_URL.split(',').map((url) => templateSiteBase(url.trim()))
  : undefined
export const pictureSiteDirs = (imagesUrls ?? []).map((_, n) =>
  resolve(repoRoot, n ? `dist-img${n}` : 'dist-img'),
)
export const templatePictures = resolve(repoRoot, 'packages/templates/assets/img')
// A sparse worktree has no template pictures (docs/spec/architecture.md, Sparse worktrees):
// with GLADOFFICE_SPARSE_BUILD=1 the build leaves them out and marks gladoffice-build.json,
// so check-web-build skips their checks and every deploy step refuses the build.
export const sparse = sparseBuild(process.env)
// Home's card pictures (docs/spec/architecture.md, Card pictures), in dist itself. The desktop
// and mobile apps' builds (GLADOFFICE_MODELS_URL) leave them out, as they carry no pictures.
export const cardPictures = sparse || process.env.GLADOFFICE_MODELS_URL ? '' : 'card-pictures/'
// the 3D editor's switch (docs/spec/architecture.md, Feature switches): off unless set to on
export const feature3d = process.env.GLADOFFICE_FEATURE_3D === 'on'
// the SVG editor's and Video's switches: on unless set to off
export const featureSvg = process.env.GLADOFFICE_FEATURE_SVG !== 'off'
export const featureVideo = process.env.GLADOFFICE_FEATURE_VIDEO !== 'off'
// Living Photo's switch (docs/spec/living-photo.md, 1): on unless set to off
export const featureLiving = process.env.GLADOFFICE_FEATURE_LIVING !== 'off'
// /open?url=, a download the user confirms (docs/spec/open-api.md, 6): off unless set to on
export const featureOpenUrl = process.env.GLADOFFICE_FEATURE_OPEN_URL === 'on'
// the music library's served files (docs/spec/music-library.md, Served files), from their
// own origin (an R2 bucket, written to dist-music/) when set, else beside the template files
export const musicLibrary = resolve(repoRoot, 'packages/music-library/library')
export const musicUrl = process.env.GLADOFFICE_MUSIC_URL
  ? templateSiteBase(process.env.GLADOFFICE_MUSIC_URL)
  : undefined
// the model library's GLBs and thumbnails, copied the same way into the template files'
// models/ folder (docs/spec/scene3d.md, Model library); absent until fetched
const modelLibrary = resolve(repoRoot, 'packages/model-library/files')
export const writeModelLibrary = (outDir: string) =>
  existsSync(modelLibrary) ? writeMusicLibrary(modelLibrary, outDir) : 0
// the maps' data, copied the same way into the template files' geo/ folder
// (docs/spec/map-element.md, 1); absent until fetched
const geoFiles = resolve(repoRoot, 'packages/geo/files')
export const writeGeoFiles = (outDir: string) =>
  existsSync(geoFiles) ? writeMusicLibrary(geoFiles, outDir) : 0
// the SVG editor's sample files, copied the same way into the template files' svg/ folder
// (docs/spec/svg-editor.md, Samples)
export const svgSamples = resolve(repoRoot, 'apps/svg/samples/files')
// the SVG asset library (the svg-library pack), copied into the samples' svg/library/
// (docs/spec/svg-asset-library.md, 14); absent until fetched
export const svgLibrary = resolve(repoRoot, 'apps/svg/library')
// The font sites, in order, built beside dist (docs/spec/architecture.md, Fonts site): site 0
// in dist-font/, site N in dist-font<N>/, a family on the site its slug gives; without them a
// build serves the font files from dist/fonts/, and dev servers read the package's own.
export const hostedFonts = resolve(repoRoot, 'packages/fonts/hosted')
export const fontsUrls = process.env.GLADOFFICE_FONTS_URL
  ? process.env.GLADOFFICE_FONTS_URL.split(',').map((url) => templateSiteBase(url.trim()))
  : undefined
export const fontSiteDirs = (fontsUrls ?? []).map((_, n) =>
  resolve(repoRoot, n ? `dist-font${n}` : 'dist-font'),
)
// the desktop app's spelling dictionaries, copied the same way into the first font site's
// dict/ (docs/spec/desktop-electron.md, Spelling in the documents editor); absent until fetched
const spellDictionaries = resolve(repoRoot, 'packages/fonts/dict')
export const writeSpellDictionaries = (outDir: string) =>
  existsSync(spellDictionaries) ? writeMusicLibrary(spellDictionaries, outDir) : 0
export const ownFonts = 'fonts/'
// stylepick's style data, made before the engine is bundled, served beside the template
// files (config/stylepick-data.ts)
export const styleData = stylepickData(resolve(repoRoot, 'packages/stylepick'))
// Each kind's editor entry (src/shell-registry.ts, `source`): islands load from
// apps/<kind>/src/web/index.ts, page editors from their package entry. The SVG and 3D
// editors only in a build with their switch on: off, they are in no chunk (Feature switches).
export const editorSources: Record<string, string> = Object.fromEntries(
  kindsWith({ '3d': feature3d, svg: featureSvg }).map((kind) => [kind, kindBuild[kind].source]),
)
