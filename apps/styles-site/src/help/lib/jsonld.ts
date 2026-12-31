// SPDX-License-Identifier: Apache-2.0
// The Help pages' JSON-LD (docs/spec/help-site.md, Search engines): one `@graph` per
// page, `<` escaped. Pure.
import { hreflangOf } from '../../lib/seo'
import type { SiteLang } from '../../lib/types'

export interface Crumb {
  name: string
  url: string
}

export const breadcrumbList = (items: Crumb[]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map((item, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name: item.name,
    item: item.url,
  })),
})

export const faqPage = (url: string, items: { q: string; a: string }[]) => ({
  '@type': 'FAQPage',
  url,
  mainEntity: items.map((item) => ({
    '@type': 'Question',
    name: item.q,
    acceptedAnswer: { '@type': 'Answer', text: item.a },
  })),
})

export const softwareApplication = (o: {
  name: string
  url: string
  description: string
  lang: SiteLang
  category: string
  features: string[]
  appUrl: string
}) => ({
  '@type': 'SoftwareApplication',
  name: `GladOffice ${o.name}`,
  url: o.url,
  description: o.description,
  inLanguage: hreflangOf(o.lang),
  applicationCategory: o.category,
  operatingSystem: 'Web browser',
  installUrl: o.appUrl,
  isAccessibleForFree: true,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  featureList: o.features,
})

export const techArticle = (o: {
  headline: string
  url: string
  description: string
  lang: SiteLang
  format: { name: string; extension: string; mediaType?: string }
}) => ({
  '@type': 'TechArticle',
  headline: o.headline,
  url: o.url,
  description: o.description,
  inLanguage: hreflangOf(o.lang),
  about: {
    '@type': 'Thing',
    name: o.format.name,
    alternateName: `.${o.format.extension}`,
    ...(o.format.mediaType ? { identifier: o.format.mediaType } : {}),
  },
})

/** a guide or an app's keyboard page (Guide pages): an article without a format */
export const article = (o: {
  headline: string
  url: string
  description: string
  lang: SiteLang
}) => ({
  '@type': 'TechArticle',
  headline: o.headline,
  url: o.url,
  description: o.description,
  inLanguage: hreflangOf(o.lang),
})

export const howTo = (o: {
  name: string
  url: string
  description: string
  lang: SiteLang
  steps: { name: string; text: string }[]
}) => ({
  '@type': 'HowTo',
  name: o.name,
  url: o.url,
  description: o.description,
  inLanguage: hreflangOf(o.lang),
  step: o.steps.map((s, i) => ({
    '@type': 'HowToStep',
    position: i + 1,
    name: s.name,
    text: s.text,
  })),
})

export const collectionPage = (o: {
  name: string
  url: string
  description: string
  lang: SiteLang
  site: string
  items: { name: string; url: string }[]
}) => ({
  '@type': 'CollectionPage',
  name: o.name,
  url: o.url,
  description: o.description,
  inLanguage: hreflangOf(o.lang),
  isPartOf: { '@type': 'WebSite', name: 'GladOffice', url: o.site },
  mainEntity: {
    '@type': 'ItemList',
    numberOfItems: o.items.length,
    itemListElement: o.items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      url: item.url,
    })),
  },
})

/** one `@graph` as a script element; `<` is escaped so no text can end the element */
export const graphHtml = (nodes: object[]) =>
  `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': nodes,
  }).replace(/</g, '\\u003c')}</script>`
