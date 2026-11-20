// SPDX-License-Identifier: Apache-2.0
/**
 * Build-time feature switches (docs/spec/architecture.md, Feature switches). Each is a bare
 * identifier the web build (apps/web/vite.config.ts) and the CLI build
 * (packages/cli/build.mjs) define from the environment variable of the same name. A part
 * not yet released is off unless its variable is `on` (3D, Living Photo); a released one is on unless its
 * variable is `off` (SVG, Video); with no value (Vitest, Playwright, dev servers) each takes
 * its default. The build folds the constant, so code behind `if (FEATURE_3D)` and its
 * `import()`s drop out of an off build. A bare
 * identifier, not `import.meta.env`, so CommonJS loaders (Playwright's specs) read it too.
 */

/** a build-time switch that removes a kind or Home card (architecture.md, Feature switches); Living Photo has none */
export type FeatureSwitch = '3d' | 'svg' | 'video'

declare const __GLADOFFICE_FEATURE_3D__: string | undefined
declare const __GLADOFFICE_FEATURE_SVG__: string | undefined
declare const __GLADOFFICE_FEATURE_VIDEO__: string | undefined
declare const __GLADOFFICE_FEATURE_BETA_FORMATS__: string | undefined
declare const __GLADOFFICE_FEATURE_LIVING__: string | undefined

/** the 3D editor and every way to make or edit 3D content (docs/spec/scene3d.md, Feature switch) */
export const FEATURE_3D: boolean =
  typeof __GLADOFFICE_FEATURE_3D__ !== 'undefined' && __GLADOFFICE_FEATURE_3D__ === 'on'

/** the SVG editor and every way to make or open a drawing in it (docs/spec/svg-editor.md, Feature switch) */
export const FEATURE_SVG: boolean =
  typeof __GLADOFFICE_FEATURE_SVG__ === 'undefined' || __GLADOFFICE_FEATURE_SVG__ !== 'off'

/**
 * The formats that ship in Beta, in the CLI and MCP server only: DjVu and XPS (paged read),
 * DXF (cad read) and Pages, Numbers, Keynote, Visio and Publisher in conversions
 * (docs/spec/architecture.md, Feature switches). The web app does not read it.
 */
export const FEATURE_BETA_FORMATS: boolean =
  typeof __GLADOFFICE_FEATURE_BETA_FORMATS__ !== 'undefined' &&
  __GLADOFFICE_FEATURE_BETA_FORMATS__ === 'on'

/** Video, the design editor on a video document: every way to make a new one (docs/spec/video.md, Feature switch) */
export const FEATURE_VIDEO: boolean =
  typeof __GLADOFFICE_FEATURE_VIDEO__ === 'undefined' || __GLADOFFICE_FEATURE_VIDEO__ !== 'off'

/** Living Photo: a still photo that loops (docs/spec/living-photo.md, 1); off unless `on` */
export const FEATURE_LIVING: boolean =
  typeof __GLADOFFICE_FEATURE_LIVING__ !== 'undefined' && __GLADOFFICE_FEATURE_LIVING__ === 'on'
