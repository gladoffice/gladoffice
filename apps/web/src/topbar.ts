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
  'agentDock',
  'agentDockOpen',
  'agentDockClose',
  'info',
  'downloadStorage',
  'settings',
  'github',
  'menu',
] as const satisfies readonly ShellKey[]
export type TopBarLabels = Record<(typeof keys)[number], string>
export const topBarLabels = (translate: (key: (typeof keys)[number]) => string): TopBarLabels =>
  Object.fromEntries(keys.map((key) => [key, translate(key)])) as TopBarLabels

export interface LanguageLink {
  code: Lang
  href: string
  /** the address for a page opened from disk, where `href` is the site's */
  fileHref?: string
  /** the address on the web, where `href` is the file's (site/language-menu.js) */
  webHref?: string
}
export interface SiteLink {
  /** `{brand}` in it is drawn as the brand wordmark (shell.md, Brand wordmark) */
  label: string
  href: string
  fileHref: string
  current?: boolean
  /** `site-nav-open` on "Open GladOffice": its pill look (topbar.css) */
  className?: string
}
/** an item of the Information menu (docs/spec/shell.md, Header) */
export interface InfoLink {
  id: string
  label: string
  href: string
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
  /** the AI button's address (#/ai-settings), in the app only */
  aiHref?: string
  /** whether the agent dock the AI button toggles is open */
  aiOpen?: boolean
  /** a usable AI configuration exists: the AI button shows a check (shell.md, Header › AI) */
  aiReady?: boolean
  /** the Install dialog's address for Download & storage; none hides the button */
  installHref?: string
  installFileHref?: string
  /** the Settings dialog's address; none (outside the app) hides the button */
  settingsHref?: string
  /** the Information menu's links; none (outside the app) hides the menu */
  info?: InfoLink[]
  homeActive?: boolean
  onHome?: (event: MouseEvent) => void
  onLanguage?: (lang: Lang) => Promise<unknown>
  onTheme?: (event: MouseEvent & { currentTarget: HTMLButtonElement }) => void
  /** a plain click on the AI button: open or close the agent dock */
  onAiSettings?: (event: MouseEvent) => void
  /** a plain click on Download & storage, in the app */
  onInstall?: (event: MouseEvent) => void
  /** a plain click on Settings */
  onSettings?: (event: MouseEvent) => void
  /** the app's Open button right after the tabs, while Home's heading is hidden */
  afterTabs?: Snippet
  tabs?: Snippet
  status?: Snippet
  /** the desktop window's own buttons, after everything else */
  windowControls?: Snippet
  strip?: HTMLElement
}
