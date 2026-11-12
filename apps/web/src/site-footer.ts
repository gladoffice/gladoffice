// SPDX-License-Identifier: Apache-2.0
// The site footer (docs/spec/shell.md, Site footer): one footer for the app's Home, the
// static site pages and the style site. Each place builds its links here and renders
// SiteFooter.svelte, so the order, labels and new-tab rules are the same everywhere.

/** the GladOffice repository, the footer's last link */
export const GITHUB_REPO = 'https://github.com/gladoffice/gladoffice'

/** the footer's own site pages, in its order */
export type FooterTarget = 'styles' | 'knowledge' | 'about' | 'privacy' | 'licenses'
const TARGETS: readonly FooterTarget[] = ['styles', 'knowledge', 'about', 'privacy', 'licenses']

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

export interface SiteFooterProps {
  /** the logo with its wordmark, a link to the main site's home */
  home: { label: string; href: string; fileHref?: string; current?: boolean }
  links: FooterLink[]
  /** "opens in a new tab", for the links that do */
  newTabHint: string
  /** a plain click on the logo, in the app */
  onHome?: (event: MouseEvent) => void
}

/** The footer's links: Styles, Knowledge, About, Privacy, Licenses, then GitHub in a new tab. */
export function siteFooterLinks(options: {
  labels: Record<FooterTarget, string>
  link: (target: FooterTarget) => { href: string; fileHref?: string }
  current?: FooterTarget
  /** every link opens in a new tab (the app's Home, so open documents stay) */
  newTab?: boolean
}): FooterLink[] {
  return [
    ...TARGETS.map((id) => ({
      id,
      label: options.labels[id],
      ...options.link(id),
      current: id === options.current,
      newTab: options.newTab,
    })),
    { id: 'github', label: 'GitHub', href: GITHUB_REPO, newTab: true },
  ]
}
