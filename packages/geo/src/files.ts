// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
/**
 * Where the geo pack's files are served (docs/spec/map-element.md, 1): beside the template
 * files, in their `geo/` folder (the template site, or a build's own `templates/`), as the
 * model library's are. Dev servers and unit tests read the package's own `files/`. The one
 * place a build turns a geo file into a URL; nothing here names a third-party host.
 */

// a variable, not a literal: the bundler must not resolve the folder as assets
const PACKAGE_FILES = '../files/'

export const GEO_FILES = ['countries.json', 'admin1.json', 'places.json'] as const
export type GeoFile = (typeof GEO_FILES)[number]

export function geoFileUrl(file: GeoFile): string {
  const site: string | undefined = import.meta.env.GLADOFFICE_TEMPLATES_URL
  const base = site
    ? new URL('geo/', new URL(site, globalThis.document?.baseURI)).href
    : new URL(PACKAGE_FILES, import.meta.url).href
  return new URL(file, base).href
}
