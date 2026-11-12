// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
/**
 * Where the model library's files are served (docs/spec/scene3d.md, Model library):
 * beside the template files, in their `models/` folder (the template site, or a build's
 * own `templates/`), as the music library's are. Dev servers and unit tests read the
 * package's own `files/` (a `/@fs/` URL under a dev server). The one place a build turns
 * a library file into a URL; nothing here ever names a third-party host.
 */
import type { ModelEntry } from './catalogue'

// a variable, not a literal: the bundler must not resolve the folder as assets
const PACKAGE_FILES = '../files/'

/** The folder of the library's files, with a trailing slash. */
export function modelFilesBase(): string {
  const site: string | undefined = import.meta.env.GLADOFFICE_TEMPLATES_URL
  if (site) return new URL('models/', new URL(site, globalThis.document?.baseURI)).href
  return new URL(PACKAGE_FILES, import.meta.url).href
}

/** The URL of a model's GLB. */
export function modelUrl(entry: Pick<ModelEntry, 'file'>): string {
  return new URL(entry.file, modelFilesBase()).href
}

/** The URL of a model's 256 px WebP thumbnail. */
export function thumbUrl(entry: Pick<ModelEntry, 'thumb'>): string {
  return new URL(entry.thumb, modelFilesBase()).href
}
