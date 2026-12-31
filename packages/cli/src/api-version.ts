// SPDX-License-Identifier: Apache-2.0
/**
 * The public API version and what this installation has (docs/spec/agent-connector.md,
 * API version and features). `API_VERSION` is the contract of the CLI's JSON and the MCP
 * tools, apart from the package version: it goes up with every breaking change and stays
 * when the package version moves for any other reason.
 */
import { FEATURE_3D, FEATURE_SVG, FEATURE_VIDEO } from '@gladoffice/platform/features'
import { findBrowser } from './browser-path'
import { musicAvailable, templatesAvailable } from './library-site'
import { pictureLibrary, stylesAvailable, svgAssetLibrary } from './resources'

export const API_VERSION = 2

/** The libraries this installation can use; the MCP server hides the tools of a missing one. */
export interface Libraries {
  templates: boolean
  pictures: boolean
  music: boolean
  styles: boolean
  /** the SVG asset library (svg_asset_search, svg_asset_insert) */
  svgAssets: boolean
}

interface Features {
  svg: boolean
  model3d: boolean
  video: boolean
  /** a local Chrome, Chromium or Edge was found (renders, PDF of Office files, some exports) */
  browser: boolean
  libraries: Libraries
  /** installed add-ons by id; none exist yet */
  addons: string[]
}

export function installedLibraries(env: NodeJS.ProcessEnv): Libraries {
  return {
    templates: templatesAvailable(env),
    pictures: pictureLibrary() !== null,
    music: musicAvailable(env),
    styles: stylesAvailable(env),
    svgAssets: svgAssetLibrary(env) !== null,
  }
}

/** What this installation can do, as `--version --json`, `guide` and MCP initialize report it. */
export function features(
  env: NodeJS.ProcessEnv,
  opts: { with3d?: boolean; withSvg?: boolean; libraries?: Libraries } = {},
): Features {
  return {
    svg: opts.withSvg ?? FEATURE_SVG,
    model3d: opts.with3d ?? FEATURE_3D,
    video: FEATURE_VIDEO,
    browser: findBrowser(env) !== null,
    libraries: opts.libraries ?? installedLibraries(env),
    addons: [],
  }
}

/** One line for people and models: `API 2; this installation has svg, video, browser; libraries: templates; no add-ons`. */
export function featuresLine(f: Features): string {
  const parts = (['svg', 'model3d', 'video', 'browser'] as const).filter((key) => f[key])
  const libraries = (Object.keys(f.libraries) as (keyof Libraries)[]).filter(
    (key) => f.libraries[key],
  )
  return [
    `API ${API_VERSION}; this installation has ${parts.length ? parts.join(', ') : 'no optional parts'}`,
    `libraries: ${libraries.length ? libraries.join(', ') : 'none'}`,
    f.addons.length ? `add-ons: ${f.addons.join(', ')}` : 'no add-ons',
  ].join('; ')
}
