// SPDX-License-Identifier: Apache-2.0
import type { TemplateView } from '@gladoffice/artboard/gallery'

/**
 * The one place that decides how GladOffice presents templates: which facets
 * filter the gallery (in this order) and which badges the cards show. Facets
 * are defined in packages/artboard/src/gallery/facets.ts; adding a "filter by …"
 * means adding a facet there and listing its id here.
 */
export const templateView: TemplateView = {
  filters: ['orientation', 'language', 'color', 'photos', 'author'],
  badges: ['author', 'pages'],
}
