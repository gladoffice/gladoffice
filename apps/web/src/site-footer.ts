// SPDX-License-Identifier: Apache-2.0
// The site footer (docs/spec/shell.md, Site footer): one footer for the app's Home, the
// static site pages and the style site. Each place builds its links here and renders
// SiteFooter.svelte, so the order, labels and new-tab rules are the same everywhere.

import type { Lang } from '@gladoffice/i18n'
import { appSitePath } from './site-links'

/** the GladOffice repository, the footer's last link */
export const GITHUB_REPO = 'https://github.com/gladoffice/gladoffice'

/** the footer's own site pages */
export type FooterTarget = 'styles' | 'knowledge' | 'about' | 'privacy' | 'licenses'
/**
 * The order of the app's Information menu, the static pages' site links and the site footer
 * (docs/spec/shell.md, Header and Site footer; owner decisions, 2026-11-20).
 */
export const INFO_ORDER: readonly FooterTarget[] = [
  'styles',
  'knowledge',
  'licenses',
  'privacy',
  'about',
]

type SiteLabelKey =
  'footerStyles' | 'footerKnowledge' | 'footerAbout' | 'privacyLink' | 'footerLicenses'
/** the app's labels of the site's pages, the footer's and the Information menu's */
export const appSiteLabels = (t: (key: SiteLabelKey) => string): Record<FooterTarget, string> => ({
  styles: t('footerStyles'),
  knowledge: t('footerKnowledge'),
  about: t('footerAbout'),
  privacy: t('privacyLink'),
  licenses: t('footerLicenses'),
})

/**
 * The Information menu's links (docs/spec/shell.md, Header): the site's pages in the
 * interface language, or in English where a page has none.
 */
export function infoLinks(
  t: (key: SiteLabelKey) => string,
  lang: Lang,
): { id: FooterTarget; label: string; href: string }[] {
  const labels = appSiteLabels(t)
  return INFO_ORDER.map((id) => ({ id, label: labels[id], href: appSitePath(id, lang) }))
}

export interface FooterLink {
  id: FooterTarget | 'github'
  label: string
  href: string
  /** the link from a page opened through `file://` (docs/spec/site-pages.md) */
  fileHref?: string
  current?: boolean
  /** opens in a new tab, described by the footer's hint */
  newTab?: boolean
}

/** a licence's link in the footer's licence line */
export interface LicenceLink {
  label: string
  href: string
  newTab?: boolean
}

/**
 * The licence line of the Styles and Knowledge sites (docs/spec/shell.md, Site footer):
 * `text` with `{name}` placeholders, each filled by the link of that name.
 */
export interface LicenceLine {
  text: string
  links: Record<string, LicenceLink>
}

/** The licence line as text runs and links, in order */
export function licenceParts(line: LicenceLine): (string | LicenceLink)[] {
  return line.text
    .split(/\{(\w+)\}/)
    .map((part, i) => (i % 2 ? (line.links[part] ?? `{${part}}`) : part))
    .filter((part) => part !== '')
}

export interface SiteFooterProps {
  /** the logo with its wordmark, a link to the main site's home */
  home: { label: string; href: string; fileHref?: string; current?: boolean }
  links: FooterLink[]
  /** the Styles and Knowledge sites' licence line, under the links */
  licence?: LicenceLine
  /** "opens in a new tab", for the links that do */
  newTabHint: string
  /** a plain click on the logo, in the app */
  onHome?: (event: MouseEvent) => void
}

/** The footer's links: Styles, Knowledge, Licenses, Privacy, About, then GitHub in a new tab. */
export function siteFooterLinks(options: {
  labels: Record<FooterTarget, string>
  link: (target: FooterTarget) => { href: string; fileHref?: string }
  current?: FooterTarget
  /** every link opens in a new tab (the app's Home, so open documents stay) */
  newTab?: boolean
}): FooterLink[] {
  return [
    ...INFO_ORDER.map((id) => ({
      id,
      label: options.labels[id],
      ...options.link(id),
      current: id === options.current,
      newTab: options.newTab,
    })),
    { id: 'github', label: 'GitHub', href: GITHUB_REPO, newTab: true },
  ]
}
