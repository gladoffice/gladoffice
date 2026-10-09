// SPDX-License-Identifier: Apache-2.0
// The gallery components alone (`@gladoffice/artboard/gallery`): for Home and the template
// gallery, without pulling in the editor.
import '../styles.css'

export { default as TemplateGallery } from './TemplateGallery.svelte'
export { default as TemplateStrip } from './TemplateStrip.svelte'
export { default as TemplateCard } from './TemplateCard.svelte'
export { default as DocThumb } from './DocThumb.svelte'
export { pickShelf, pickOnePerCategory } from './shelves'
export {
  DEFAULT_TEMPLATE_VIEW,
  TEMPLATE_FACETS,
  filterByFacets,
  cardBadges,
  type TemplateFacet,
  type TemplateView,
} from './facets'
export { getCatalogSearch, prefetchCatalogSearch } from './catalogSearch'
export { setLang } from '../i18n'
export { setTheme } from '../components/host.svelte'
export type { TemplateLibrary } from '../components/config'
export type { TemplateMeta, ArtboardDocument } from '../types'
