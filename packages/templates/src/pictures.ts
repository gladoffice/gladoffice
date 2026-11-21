// SPDX-License-Identifier: MIT
/// <reference types="vite/client" />
// Where template files and pictures are served (docs/spec/architecture.md, Templates and
// Pictures site), without the catalogue: `@gladoffice/templates/pictures` serves hosts
// that need picture URLs only (the style picker), so they never load the template index.
import { isVideoCategory } from '@gladoffice/platform/video-categories'
import { pictureSite } from '../scripts/picture-sites.mjs'

// variables, not literals: the bundler must not resolve the folders as assets
const PACKAGE_PICTURES = '../assets/img/'
const PACKAGE_MOTION = '../assets/motion/'

/**
 * Where the build serves template files (docs/spec/architecture.md, Templates): the
 * template site, or a folder relative to the page (`templates/`). Read only behind the
 * `import.meta.env.GLADOFFICE_TEMPLATES_URL` condition itself: a build folds that constant
 * and never loads `./bundled`; through a variable it would load all of it.
 */
export function filesBase(): string {
  return new URL(import.meta.env.GLADOFFICE_TEMPLATES_URL, globalThis.document?.baseURI).href
}

/**
 * URL of the template picture `name` in a build (docs/spec/architecture.md, Pictures
 * site): on the picture site its name gives (`pictureSite`), from the sites a deploy
 * build lists in `GLADOFFICE_IMAGES_URL`; without them, beside the template files, in
 * their `img/` folder. With `thumb`, its thumbnail, in `thumb/` beside it (the style
 * pictures have one; IMAGES.md, Style pictures). Dev servers and unit tests have neither
 * and read the package's own `assets/img/` (a `/@fs/` URL under a dev server, a `file:`
 * URL in Vitest), thumbnails included. The one place a build turns a template picture
 * into a URL.
 */
export function pictureUrl(name: string, { thumb = false }: { thumb?: boolean } = {}): string {
  const file = `${thumb ? 'thumb/' : ''}${encodeURIComponent(name)}`
  const sites: string | undefined = import.meta.env.GLADOFFICE_IMAGES_URL
  if (!sites) {
    if (!import.meta.env.GLADOFFICE_TEMPLATES_URL)
      return new URL(`${PACKAGE_PICTURES}${file}`, import.meta.url).href
    return new URL(`img/${file}`, filesBase()).href
  }
  const number = pictureSite(name)
  const site = sites.split(',')[number]
  if (!site) throw new Error(`Picture ${name}: the build lists no picture site ${number}`)
  return new URL(file, new URL(site, globalThis.document?.baseURI)).href
}

/**
 * A video template's poster (`<id>.webp`) and hover clip (`<id>.mp4`), undefined for the
 * other categories (docs/spec/architecture.md, Templates, Motion previews): in a build,
 * beside the template files in their `motion/` folder (the template site, or the build's
 * own `templates/`); dev servers and unit tests read the package's own `assets/motion/`,
 * like the pictures. Only when the build (or dev server) has the folder
 * (`GLADOFFICE_MOTION`, set by apps/web/config/template-site.ts `hasMotionPreviews`), so a
 * build without the motion pack requests nothing; a single missing file still falls back to
 * the live render.
 */
export function motionPreview(meta: {
  id: string
  category: string
}): { poster: string; clip: string } | undefined {
  if (!isVideoCategory(meta.category) || !import.meta.env.GLADOFFICE_MOTION) return undefined
  const url = (file: string) =>
    import.meta.env.GLADOFFICE_TEMPLATES_URL
      ? new URL(`motion/${file}`, filesBase()).href
      : new URL(`${PACKAGE_MOTION}${file}`, import.meta.url).href
  const name = encodeURIComponent(meta.id)
  return { poster: url(`${name}.webp`), clip: url(`${name}.mp4`) }
}
