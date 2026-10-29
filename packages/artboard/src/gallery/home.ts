// SPDX-License-Identifier: Apache-2.0
// The Home strip starts without the gallery dialogs or the page renderer.
import '../styles.css'
export { default as TemplateStrip } from './TemplateStrip.svelte'
export { pickOnePerCategory } from './shelves'
export {
  GALLERY_DEFAULTS,
  decodeGalleryFilters,
  encodeGalleryFilters,
  galleryHref,
  templateHref,
  type GalleryFilters,
} from './galleryUrl'
export { setLang } from '../i18n'
export { setTheme } from '../components/host.svelte'
export type { TemplateMeta } from '../types'
