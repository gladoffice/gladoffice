// SPDX-License-Identifier: Apache-2.0
// The gallery components alone (`@gladoffice/artboard/gallery`): for Home and the template
// gallery, without pulling in the editor.
import '../styles.css'

export { default as TemplateGallery } from './TemplateGallery.svelte'
export { default as TemplateStrip } from './TemplateStrip.svelte'
export { default as TemplateLinkPreview } from './TemplateLinkPreview.svelte'
export { pickOnePerCategory } from './shelves'
export { prefetchCatalogSearch } from './catalogSearch'
export { setLang } from '../i18n'
export { setTheme } from '../components/host.svelte'
export type { TemplateMeta } from '../types'
