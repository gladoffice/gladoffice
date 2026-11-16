// SPDX-License-Identifier: Apache-2.0
import type { Snippet } from 'svelte'
import type { Lang } from '@gladoffice/i18n'
import type { ShellKey } from './i18n/en'

const keys = [
  'brandHome',
  'openTabs',
  'language',
  'themeIsLight',
  'themeIsDark',
  'switchToDark',
  'switchToLight',
  'aiSettings',
  'aiSettingsTip',
  'aboutGladOffice',
  'github',
] as const satisfies readonly ShellKey[]
export type TopBarLabels = Record<(typeof keys)[number], string>
export const topBarLabels = (translate: (key: (typeof keys)[number]) => string): TopBarLabels =>
  Object.fromEntries(keys.map((key) => [key, translate(key)])) as TopBarLabels

export interface LanguageLink {
  code: Lang
  href: string
  fileHref?: string
}
export interface SiteLink {
  /** `{brand}` in it is drawn as the brand wordmark (shell.md, Brand wordmark) */
  label: string
  href: string
  fileHref: string
  current?: boolean
  /** `site-nav-open` on "Open GladOffice": its pill look (topbar.css) */
  className?: string
  /**
   * a dropdown of pages under the link, a disclosure beside it (the Knowledge pages' menu,
   * docs/spec/knowledge-site.md, Rules › Knowledge menu)
   */
  menu?: { label: string; href: string }[]
}
export interface TopBarProps {
  labels: TopBarLabels
  version: string
  lang: Lang
  languages: LanguageLink[]
  effectiveTheme?: 'light' | 'dark'
  staticPage?: boolean
  siteLinks?: SiteLink[]
  /**
   * the style site's section: the logo, "/" and `label` become one link to the section's
   * home, named `name` (docs/spec/shell.md, Top bar)
   */
  section?: { label: string; name: string; href: string; fileHref?: string; current?: boolean }
  /** the style site's search box, after the section */
  search?: Snippet
  /** a page's own buttons between the site links' menu and the language menu (the style
   * pages' table of contents, docs/spec/styles-site.md) */
  tools?: Snippet
  homeHref: string
  homeFileHref?: string
  aiHref?: string
  aboutHref: string
  aboutFileHref?: string
  homeActive?: boolean
  onHome?: (event: MouseEvent) => void
  onLanguage?: (lang: Lang) => Promise<unknown>
  onTheme?: (event: MouseEvent & { currentTarget: HTMLButtonElement }) => void
  onAiSettings?: (event: MouseEvent) => void
  onAbout?: (event: MouseEvent) => void
  tabs?: Snippet
  status?: Snippet
  agent?: Snippet
  /** the bar's empty parts drag the desktop app's window (docs/spec/desktop.md, Window frame) */
  dragRegion?: boolean
  /** the desktop window's own buttons, after everything else */
  windowControls?: Snippet
  strip?: HTMLElement
}
