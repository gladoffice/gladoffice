// SPDX-License-Identifier: Apache-2.0
/**
 * The static site pages (docs/spec/site-pages.md): plain HTML per page language,
 * emitted into the build (`about.html`, `zh/privacy.html`, …) and served by the dev
 * server at the same clean URLs, plus the not-found page (`404.html`) for the deploy.
 * The shared styles, logo, theme and language-menu enhancements are inline.
 */
import { readFileSync } from 'node:fs'
import { LEGACY_LOCAL_KEYS, LEGACY_THEME_KEY, THEME_KEY } from '../src/settings/stored-keys'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
// relative: the config bundle externalizes workspace packages, and Node cannot load their .ts
import { format, htmlDir, htmlLang, LANGS, type Lang } from '../../../packages/i18n/src/index'
import { transformWithEsbuild, type Plugin } from 'vite'
import { SITE_DICTIONARIES, type SiteKey, type SiteStrings } from '../site'
import { render } from 'svelte/server'
import { loadShellComponents, type ShellComponents } from './topbar-renderer'
import { createRawSnippet, type Component } from 'svelte'
import { topBarLabels, type TopBarProps } from '../src/topbar'
import { brandText, WORDMARK_HTML } from '../src/wordmark'
import { en as shellEn } from '../src/i18n/en'
import shellZh from '../src/i18n/zh'
import shellZhTW from '../src/i18n/zh-TW'
import shellFr from '../src/i18n/fr'
import shellDe from '../src/i18n/de'
import shellEs from '../src/i18n/es'
import shellJa from '../src/i18n/ja'
import shellKo from '../src/i18n/ko'
import shellPt from '../src/i18n/pt'
import shellIt from '../src/i18n/it'
import shellRu from '../src/i18n/ru'
import shellAr from '../src/i18n/ar'
import shellHi from '../src/i18n/hi'
import shellId from '../src/i18n/id'
import shellVi from '../src/i18n/vi'
import shellTh from '../src/i18n/th'
import shellNl from '../src/i18n/nl'
import shellPl from '../src/i18n/pl'
import shellCs from '../src/i18n/cs'
import shellMs from '../src/i18n/ms'
import shellHe from '../src/i18n/he'
import { decorateExternalLinks, fileHref, headTags, link, linkCredits } from './site-page-html'
import { escapeMarkup } from '../../../packages/platform/src/escape'
import {
  DOCS_SITE_PATH,
  helpSitePath,
  sitePagePath,
  stylesSitePath,
  type SitePage,
} from '../src/site-links'
import { GITHUB_REPO, INFO_ORDER, siteFooterLinks, type FooterTarget } from '../src/site-footer'
import { INSTALL_ROUTE } from '../src/install'

const SHELL_DICTIONARIES: Partial<Record<Lang, typeof shellEn>> = {
  en: shellEn,
  fr: shellFr,
  zh: shellZh,
  'zh-TW': shellZhTW,
  de: shellDe,
  es: shellEs,
  ja: shellJa,
  ko: shellKo,
  pt: shellPt,
  it: shellIt,
  ru: shellRu,
  ar: shellAr,
  hi: shellHi,
  id: shellId,
  vi: shellVi,
  th: shellTh,
  nl: shellNl,
  pl: shellPl,
  cs: shellCs,
  ms: shellMs,
  he: shellHe,
}
const shellStrings = (lang: Lang) => ({ ...shellEn, ...SHELL_DICTIONARIES[lang] })

/**
 * The style site's home in a language (docs/spec/styles-site.md, URLs), from the site root: the
 * language first, `de/styles/` (owner, 2026-12-01)
 */
const stylesPath = (lang: Lang) => stylesSitePath(lang)
/** the top bar's link labels */
type NavLabels = Pick<
  SiteStrings,
  | 'navAbout'
  | 'navPrivacy'
  | 'navLicenses'
  | 'navStyles'
  | 'navHelp'
  | 'navDocs'
  | 'openApp'
  | 'opensInNewTab'
>

/** every page the build writes */
export const SITE_PAGES: readonly SitePage[] = ['about', 'privacy', 'licenses', 'connector']
/** the pages the top bar links; the connector page is linked from the popup and About */
export const NAV_PAGES: readonly SitePage[] = ['about', 'privacy', 'licenses']
const RELEASE_ASSETS = 'https://github.com/gladoffice/gladoffice/releases/latest/download'
/** the connector page's commands (docs/spec/site-pages.md#connector-page); never translated */
export const CONNECTOR_COMMANDS = {
  macLinux: `curl -fsSL ${RELEASE_ASSETS}/install.sh | bash`,
  windows: `irm ${RELEASE_ASSETS}/install.ps1 | iex`,
  npm: 'npx gladoffice setup',
  remove: 'npx gladoffice setup --remove',
} as const
/** the day the privacy text last changed; update it with the text, never per build */
export const PRIVACY_UPDATED = '2026-12-02'
/** Cisco's text the OpenH264 licence requires (docs/spec/desktop.md); never translated */
const OPENH264_CREDIT = 'OpenH264 Video Codec provided by Cisco Systems, Inc.'
export const CONTACT = 'contact@gladoffice.com'
export const GITHUB = GITHUB_REPO
export const CLOUDFLARE_PRIVACY = 'https://www.cloudflare.com/privacypolicy/'
/**
 * The LibreOffice core commit the converter is built from (tools/lo-wasm/README.md, each
 * module's SOURCE.txt): MPL-2.0 asks that its users can get the source.
 */
export const LIBREOFFICE_COMMIT = '6dd1d8df23886f8459ffbf08d662b1516b7f86a3'
export const LIBREOFFICE_SOURCE = `https://git.libreoffice.org/core/+/${LIBREOFFICE_COMMIT}`
/** Our patches to LibreOffice and the scripts that build it. */
export const CONVERTER_BUILD = `${GITHUB}/tree/main/tools/lo-wasm`
const MTX_SOURCE = `${GITHUB}/tree/main/packages/pptx-engine/src/vendor/mtx`
/** the legal texts of the website text's and the pictures' and prompts' licences (LICENSE) */
export const CC_BY_SA = 'https://creativecommons.org/licenses/by-sa/4.0/legalcode'
export const CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/legalcode'
export const DEFAULT_SITE_URL = 'https://gladoffice.com/'

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const style = () =>
  [
    readFileSync(resolve(appRoot, '../../packages/ui/src/tokens.css'), 'utf8'),
    readFileSync(resolve(appRoot, 'src/topbar.css'), 'utf8'),
    readFileSync(resolve(appRoot, '../../packages/ui/src/icon-motion.css'), 'utf8'),
    readFileSync(resolve(appRoot, 'src/site-footer.css'), 'utf8'),
    readFileSync(resolve(appRoot, 'site/chrome.css'), 'utf8'),
    wordmarkStyle(),
    readFileSync(resolve(appRoot, 'site/site.css'), 'utf8'),
  ].join('\n')
/**
 * The brand wordmark's rules (docs/spec/shell.md, Brand wordmark) with its two font files
 * inlined as data URLs: the static pages carry their CSS inline, and their policy allows
 * `font-src data:`, so the word draws with no request of its own.
 */
const wordmarkStyle = () =>
  readFileSync(resolve(appRoot, '../../packages/ui/src/wordmark.css'), 'utf8').replace(
    /url\('\.\/(fonts\/wordmark-[a-z]+\.woff2)'\)/g,
    (_, file: string) =>
      `url(data:font/woff2;base64,${readFileSync(resolve(appRoot, '../../packages/ui/src', file)).toString('base64')})`,
  )
const inlineScript = (source: string) => `<script>\n${source}\n</script>`
/**
 * The narrow bar's Menu (src/lib/hover-menu.ts and src/lib/bar-menu.ts, the app's own code
 * without its module syntax), the language menu, and the extra scripts a site adds.
 */
async function pageScript(...extras: string[]): Promise<string> {
  const module = (file: string) =>
    readFileSync(resolve(appRoot, file), 'utf8')
      .replace(/^import .*$/gm, '')
      .replace(/^export /gm, '')
  const menu = readFileSync(resolve(appRoot, 'site/bar-menu.js'), 'utf8')
  const { code } = await transformWithEsbuild(
    `(() => {\n${module('src/lib/hover-menu.ts')}\n${module('src/lib/bar-menu.ts')}\n${menu}\n})()`,
    'site-menu.ts',
    { loader: 'ts', target: 'es2022' },
  )
  const parts = ['language-menu.js', ...extras].map((file) =>
    readFileSync(resolve(appRoot, 'site', file), 'utf8'),
  )
  return inlineScript(`${code}${parts.join('')}`)
}

const themeChoice = `
const themeKey = ${JSON.stringify(THEME_KEY)}
function readMigratedChoice(key, oldKey) {
  let choice = null
  try {
    const storage = window.localStorage
    choice = storage.getItem(key)
    const old = storage.getItem(oldKey)
    if (old !== null) {
      if (choice === null) {
        choice = old
        storage.setItem(key, old)
      }
      storage.removeItem(oldKey)
    }
  } catch {
    // Keep the choice already read if storage refuses the move.
  }
  return choice
}
const readThemeChoice = () => readMigratedChoice(themeKey, ${JSON.stringify(LEGACY_THEME_KEY)})
`

const legacyKey = (key: string) => [...LEGACY_LOCAL_KEYS].find(([, now]) => now === key)![0]
const choiceOf = (key: string) =>
  `readMigratedChoice(${JSON.stringify(key)}, ${JSON.stringify(legacyKey(key))})`

/**
 * The app applies the saved theme before its module loads, and on a phone paints Home's
 * English heading from the HTML when the app will start with it (shell.md, Home › Heading first).
 */
export function withAppTheme(html: string, firstPaint = true): string {
  return html
    .replace(
      '<!-- GladOffice theme script -->',
      inlineScript(`(() => {${themeChoice}
const choice = readThemeChoice()
const dark = choice === 'dark' || (choice !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
document.documentElement.dataset.theme = dark ? 'dark' : 'light'
const lang = ${choiceOf('gladoffice.ui.language')}
const english = lang ? lang === 'en' : /^en\\b/i.test(navigator.languages[0] ?? navigator.language)
if (english && !/[?&]lang=/i.test(location.search) && (!location.hash || location.hash.startsWith('#/new/')) && ${choiceOf('gladoffice.home.heading')} !== 'hidden')
  document.documentElement.dataset.firstPaint = ''
})()`),
    )
    .replace('<!-- GladOffice first paint -->', () =>
      firstPaint
        ? `<div class="first-paint"><div class="shell-bar"></div><div class="first-paint-panels"><section class="home-panel"><div class="home-heading"><div><h1>${escapeMarkup(shellEn.slogan)}</h1><p class="subtitle">${escapeMarkup(shellEn.sloganNote)}</p></div></div></section></div></div>`
        : '',
    )
}

/** Stylesheets before scripts: the app's first paint needs only the HTML and its CSS. */
export const lowPriorityScripts = (html: string): string =>
  html.replace(
    /<(script type="module"|link rel="modulepreload") crossorigin/g,
    '<$1 crossorigin fetchpriority="low"',
  )

/** Inline the same reveal function Home imports, without loading an app runtime. */
async function themeScript(withSitePreferences = false): Promise<string> {
  // Styles and Help share an origin with the app but can be a visitor's first page.
  const siteKeys = [...LEGACY_LOCAL_KEYS].filter(([, key]) =>
    /^gladoffice\.(?:styles|help)\./.test(key),
  )
  const sitePreferences = withSitePreferences
    ? `for (const [before, after] of ${JSON.stringify(siteKeys)}) readMigratedChoice(after, before)`
    : ''
  const reveal = readFileSync(resolve(appRoot, 'src/lib/theme-reveal.ts'), 'utf8').replace(
    /^export /gm,
    '',
  )
  const toggle = readFileSync(resolve(appRoot, 'site/theme.js'), 'utf8').replace(/^export /gm, '')
  // the page's motion level for the icons' hover motion (shell.md, Icon hover motion)
  const motion = ['local-pref', 'motion-level']
    .map((name) => readFileSync(resolve(appRoot, `../../packages/platform/src/${name}.ts`), 'utf8'))
    .join('\n')
    .replace(/^import .*$/gm, '')
    .replace(/^export /gm, '')
  const { code } = await transformWithEsbuild(
    `(() => {\n${themeChoice}\n${sitePreferences}\n${reveal}\n${toggle}\n${motion}\ninstallSiteTheme(themeKey, readThemeChoice)\nfollowMotionLevel()\n})()`,
    'site-theme.ts',
    {
      loader: 'ts',
      target: 'es2022',
    },
  )
  return inlineScript(code)
}

interface SiteOptions {
  /** the build's version with its commit, as the shell shows it */
  version: string
  /** the production origin with a trailing slash, for canonical and alternate links */
  siteUrl: string
  dictionaries?: Partial<Record<Lang, SiteStrings>>
}

/** the page languages: those with a dictionary, in the language menu's order */
export function siteLangs(dictionaries = SITE_DICTIONARIES): Lang[] {
  return LANGS.filter((lang) => dictionaries[lang])
}
export { decorateExternalLinks, headTags, hreflang, OG_IMAGE } from './site-page-html'

/** the page a top bar sits on: a static page, the not-found page, the style site, the Help
 * site or the developer docs */
type BarPage = SitePage | '404' | 'styles' | 'help' | 'docs'
/** a page served from the site root at any depth, whose links start at `/` */
const rootedPage = (page: BarPage) =>
  page === '404' || page === 'styles' || page === 'help' || page === 'docs'

interface BarOptions {
  page: BarPage
  lang: Lang
  /** the static pages' languages */
  langs: Lang[]
  version: string
  links: NavLabels
  languages: TopBarProps['languages']
  /** the style site's "/ Styles" and search slot (docs/spec/styles-site.md, Top bar) */
  section?: TopBarProps['section']
  search?: TopBarProps['search']
  /** a style page's own buttons, before the language menu */
  tools?: TopBarProps['tools']
}

/**
 * The shell's top bar for a page outside the app: the static pages' links (Styles, Help, Docs,
 * Licenses, Privacy, About, Open GladOffice) relative to the page, or from the site root where the
 * page may be served at any depth (404) or lives in another folder (the style site, Help, Docs).
 */
function topbar(component: Component<TopBarProps>, options: BarOptions): string {
  const { page, lang, langs, links } = options
  const root = lang === 'en' ? '' : '../'
  const absolute = rootedPage(page)
  const base = absolute ? '/' : root
  const home = absolute ? '/' : root || './'
  return render(component, {
    props: {
      labels: topBarLabels((key) => shellStrings(lang)[key]),
      version: options.version,
      lang,
      staticPage: true,
      homeHref: home,
      homeFileHref: `${root}index.html`,
      // Download & storage opens the Install dialog over the app's Home (shell.md, Header)
      installHref: `${home}${INSTALL_ROUTE}`,
      installFileHref: `${root}index.html${INSTALL_ROUTE}`,
      // the Information menu's order (docs/spec/shell.md, Header; owner decision 2026-11-20)
      siteLinks: [
        ...INFO_ORDER.flatMap((target) => {
          if (target === 'styles')
            return {
              label: links.navStyles,
              href: `${base}${stylesPath(lang)}`,
              fileHref: `${root}${stylesPath(lang)}index.html`,
              current: page === 'styles',
            }
          // the Help site, right after Styles (docs/spec/help-site.md, Name), then the
          // developer docs, English only (docs/spec/docs-site.md, Top bar; the bar alone)
          if (target === 'help')
            return [
              {
                label: links.navHelp,
                href: `${base}${helpSitePath(lang)}`,
                fileHref: `${root}${helpSitePath(lang)}.html`,
                current: page === 'help',
              },
              {
                label: links.navDocs,
                href: `${base}${DOCS_SITE_PATH}`,
                fileHref: `${root}${DOCS_SITE_PATH}.html`,
                current: page === 'docs',
              },
            ]
          const path = sitePagePath(target, lang, langs)
          return {
            label:
              links[
                target === 'about'
                  ? 'navAbout'
                  : target === 'privacy'
                    ? 'navPrivacy'
                    : 'navLicenses'
              ],
            href: `${base}${path}`,
            fileHref: `${root}${path}.html`,
            current: target === page,
          }
        }),
        {
          label: links.openApp,
          href: home,
          fileHref: `${root}index.html`,
          className: 'site-nav-open',
        },
      ],
      languages: options.languages,
      section: options.section,
      search: options.search,
      tools: options.tools,
    },
  }).body
}

/**
 * The site footer (docs/spec/shell.md, Site footer) for a page outside the app, its links
 * resolved as the top bar's: relative to the page, or from the site root (404, style site).
 */
function footer(
  component: ShellComponents['SiteFooter'],
  options: { page: BarPage; lang: Lang; langs: Lang[]; links: NavLabels },
): string {
  const { page, lang, langs, links } = options
  const root = lang === 'en' ? '' : '../'
  const absolute = rootedPage(page)
  const base = absolute ? '/' : root
  const current: FooterTarget | undefined =
    page === 'styles' || page === 'help'
      ? page
      : (NAV_PAGES as string[]).includes(page)
        ? (page as FooterTarget)
        : undefined
  return render(component, {
    props: {
      home: {
        label: shellStrings(lang).brandHome,
        href: absolute ? '/' : root || './',
        fileHref: `${root}index.html`,
      },
      links: siteFooterLinks({
        labels: {
          styles: links.navStyles,
          help: links.navHelp,
          about: links.navAbout,
          privacy: links.navPrivacy,
          licenses: links.navLicenses,
        },
        link: (target) => {
          if (target === 'styles')
            return {
              href: `${base}${stylesPath(lang)}`,
              fileHref: `${root}${stylesPath(lang)}index.html`,
            }
          if (target === 'help')
            return {
              href: `${base}${helpSitePath(lang)}`,
              fileHref: `${root}${helpSitePath(lang)}.html`,
            }
          const path = sitePagePath(target, lang, langs)
          return { href: `${base}${path}`, fileHref: `${root}${path}.html` }
        },
        current,
      }),
      licence:
        page === 'styles' || page === 'help' || page === 'docs'
          ? {
              // the licence names are never translated
              text: (SITE_DICTIONARIES[lang] ?? SITE_DICTIONARIES.en!).footerLicence,
              links: {
                text: { label: 'CC BY-SA 4.0', href: CC_BY_SA, newTab: true },
                pictures: { label: 'CC0', href: CC0, newTab: true },
                code: { label: 'Apache-2.0', href: '/licenses/LICENSE-APACHE' },
              },
            }
          : undefined,
      newTabHint: links.opensInNewTab,
    },
  }).body
}

/** a static page's language links: the same page in every page language */
function pageLanguages(page: SitePage | '404', lang: Lang, langs: Lang[]) {
  const root = lang === 'en' ? '' : '../'
  return langs.map((code) => {
    const target = `${code === 'en' ? '' : `${code}/`}${page}.html`
    return {
      code,
      href: page === '404' ? `/${target}` : root + target,
      fileHref: page === '404' ? root + target : undefined,
    }
  })
}

function renderPage(
  page: SitePage,
  lang: Lang,
  langs: Lang[],
  strings: SiteStrings,
  options: SiteOptions,
  css: string,
  components: ShellComponents,
  theme: string,
  script: string,
): string {
  const path = sitePagePath(page, lang, langs)
  const root = path.includes('/') ? '../' : ''
  const here = (target: SitePage, other = lang) => root + sitePagePath(target, other, langs)
  /** dictionary text, escaped, with its {placeholders} filled by trusted HTML */
  const text = (key: SiteKey, params: Record<string, string> = {}) =>
    format(escapeMarkup(strings[key]), params)
  const email = link(`mailto:${CONTACT}`, CONTACT)
  const license = link(`${root}licenses/LICENSE`, strings.licenseLink)
  const notice = link(`${root}licenses/NOTICE`, strings.noticeLink)
  const notices = link(`${root}licenses/THIRD-PARTY-NOTICES.txt`, strings.thirdPartyNotices)
  const assets = link(`${root}licenses/ASSET-MODIFICATIONS.md`, strings.assetModificationsLink)
  const github = link(GITHUB, GITHUB.replace(/^https:\/\//, ''))
  const p = (body: string, className = '') =>
    `<p${className ? ` class="${className}"` : ''}>${body}</p>`
  const h2 = (key: SiteKey) => `<h2>${text(key)}</h2>`
  const command = (code: string) =>
    `<div class="site-command"><code dir="ltr">${escapeMarkup(code)}</code><button type="button" data-copy="${escapeMarkup(code)}" data-copied="${escapeMarkup(strings.copied)}" hidden>${escapeMarkup(strings.copy)}</button></div>`
  const list = (keys: SiteKey[]) =>
    `<ul>${keys.map((key) => `<li>${text(key)}</li>`).join('')}</ul>`

  const date = new Intl.DateTimeFormat(htmlLang(lang), {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${PRIVACY_UPDATED}T00:00:00Z`))
  const body =
    page === 'about'
      ? [
          // the name as the brand wordmark (docs/spec/shell.md, Brand wordmark)
          `<h1>${text('aboutTitle', { brand: WORDMARK_HTML })}</h1>`,
          p(text('aboutIntro', { brand: WORDMARK_HTML }), 'site-lead'),
          p(text('aboutApps')),
          list(['aboutNoAccount', 'aboutOffline', 'aboutLocal', 'aboutFormats', 'aboutAi']),
          h2('versionHeading'),
          // the version reads left to right inside Arabic and Hebrew text
          p(text('version', { version: `<bdi dir="ltr">${escapeMarkup(options.version)}</bdi>` })),
          p(text('licensesPointer', { licenses: link(here('licenses'), strings.licensesTitle) })),
          p(
            text('connectorPointer', {
              connector: link(here('connector'), strings.connectorTitle),
            }),
          ),
          h2('contactHeading'),
          p(text('contactText', { email })),
          p(text('privacyPointer', { privacy: link(here('privacy'), strings.navPrivacy) })),
        ]
      : page === 'connector'
        ? [
            `<h1>${text('connectorTitle')}</h1>`,
            p(text('connectorIntro'), 'site-lead'),
            h2('connectorInstallHeading'),
            p(text('connectorNode')),
            `<h3>${text('connectorMacLinux')}</h3>`,
            command(CONNECTOR_COMMANDS.macLinux),
            `<h3>${text('connectorWindows')}</h3>`,
            command(CONNECTOR_COMMANDS.windows),
            `<h3>${text('connectorDevelopers')}</h3>`,
            command(CONNECTOR_COMMANDS.npm),
            p(text('connectorAfter')),
            p(
              text('connectorReleases', {
                releases: link(
                  `${GITHUB}/releases`,
                  `${GITHUB.replace(/^https:\/\//, '')}/releases`,
                ),
              }),
            ),
            h2('connectorRemoveHeading'),
            p(text('connectorRemove')),
            command(CONNECTOR_COMMANDS.remove),
          ]
        : page === 'privacy'
          ? [
              `<h1>${text('privacyTitle')}</h1>`,
              p(text('privacyIntro'), 'site-lead'),
              h2('noneHeading'),
              list([
                'noneAnalytics',
                'noneTracking',
                'noneAccounts',
                'noneCookies',
                'noneFonts',
                'noneResources',
              ]),
              h2('documentsHeading'),
              p(text('documentsText')),
              h2('aiHeading'),
              p(text('aiText')),
              h2('externalHeading'),
              p(text('externalText')),
              h2('logsHeading'),
              p(
                text('logsText', {
                  cloudflarePolicy: link(CLOUDFLARE_PRIVACY, strings.cloudflarePolicy),
                }),
              ),
              p(text('logsOtherSites')),
              h2('extensionHeading'),
              p(text('extensionText')),
              h2('desktopHeading'),
              p(text('desktopText')),
              p(text('desktopOpenH264')),
              h2('changesHeading'),
              p(text('changesText')),
              h2('questionsHeading'),
              p(text('questionsText', { github, email })),
              p(
                text('updated', {
                  date: `<time datetime="${PRIVACY_UPDATED}">${escapeMarkup(date)}</time>`,
                }),
                'site-updated',
              ),
            ]
          : [
              `<h1>${text('licensesTitle')}</h1>`,
              h2('openSourceHeading'),
              p(text('openSourceText', { license, github })),
              h2('ownershipHeading'),
              p(text('ownershipText')),
              h2('permissionHeading'),
              p(text('permissionText')),
              p(text('permissionScope')),
              h2('templatesHeading'),
              p(text('templatesText')),
              h2('websiteTextHeading'),
              p(text('websiteText', { ccBySa: link(CC_BY_SA, 'CC BY-SA 4.0') })),
              p(text('promptsText', { cc0: link(CC0, 'CC0 1.0 Universal') })),
              p(text('promptsCheck')),
              h2('picturesHeading'),
              p(text('picturesText')),
              p(text('illustrationsText', { assets })),
              h2('iconsHeading'),
              p(text('iconLibrariesText', { notices })),
              h2('fontsHeading'),
              p(text('fontsText', { notice, notices })),
              h2('musicHeading'),
              p(text('musicIntro')),
              p(
                text('musicScores', {
                  scoreLicense: link(
                    `${root}licenses/packages/music-library/library/LICENSE-CONTENT`,
                    strings.scoreLicenseLink,
                  ),
                }),
              ),
              p(text('musicSources', { notice })),
              p(text('musicSynth', { notice, assets })),
              p(text('musicEffects', { assets })),
              p(text('musicExports')),
              // Cisco's licence asks for its text where licensing information is shown (desktop.md)
              `<h2 id="openh264">${text('openH264Heading')}</h2>`,
              p(
                text('openH264Text', {
                  credit: escapeMarkup(OPENH264_CREDIT),
                  license: link(
                    `${root}licenses/OPENH264-BINARY-LICENSE.txt`,
                    strings.openH264LicenseLink,
                  ),
                }),
              ),
              h2('builtOnHeading'),
              p(text('builtOnIntro')),
              `<ul>${[
                text('builtOnSvelte'),
                text('builtOnText'),
                text('builtOnDocs'),
                text('builtOnSheets'),
                text('builtOnPdf'),
                text('builtOnCode'),
                text('builtOnMusic'),
                text('builtOnLayout'),
                text('builtOn3d'),
                text('builtOnPictures'),
                text('builtOnUpscale'),
                text('builtOnSpeech'),
                text('mtxText', { mtx: link(MTX_SOURCE, 'packages/pptx-engine/src/vendor/mtx') }),
                text('converterText', {
                  libreoffice: link(
                    LIBREOFFICE_SOURCE,
                    `git.libreoffice.org/core/+/${LIBREOFFICE_COMMIT.slice(0, 12)}`,
                  ),
                  buildScripts: link(CONVERTER_BUILD, CONVERTER_BUILD.replace(/^https:\/\//, '')),
                }),
              ]
                .map((item) => `<li>${item}</li>`)
                .join('')}</ul>`,
              p(text('enginesText', { notice, notices })),
              h2('trademarksHeading'),
              p(text('trademarksText')),
              p(text('sourceStatementText')),
              h2('copyrightHeading'),
              p(text('copyrightText', { email })),
            ]
  const title =
    page === 'about' || page === 'connector'
      ? brandText(strings[`${page}Title`])
      : `${strings[`${page}Title`]} · GladOffice`
  const description = strings[`${page}Description`]
  return `<!doctype html>
<!-- SPDX-License-Identifier: Apache-2.0 -->
<html lang="${htmlLang(lang)}" dir="${htmlDir(lang)}">
<head>
<meta charset="utf-8">
${theme}
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeMarkup(title)}</title>
${headTags({
  siteUrl: options.siteUrl,
  path,
  title,
  description,
  lang,
  langs,
  alternate: (other) => sitePagePath(page, other, langs),
  xDefault: page,
})}
<link rel="icon" href="${root}favicon.svg" type="image/svg+xml">
<style>
${css}
</style>
</head>
<body>
${topbar(components.TopBar, { page, lang, langs, version: options.version, links: strings, languages: pageLanguages(page, lang, langs) })}
<main>
${page === 'licenses' ? linkCredits(body.join('\n')) : body.join('\n')}
</main>
${footer(components.SiteFooter, { page, lang, langs, links: strings })}
${script}
</body>
</html>
`
}

/**
 * The not-found page (docs/spec/site-pages.md, Not found): Cloudflare Pages serves the
 * nearest `404.html` at any depth, so its links start at the site root.
 */
function renderNotFound(
  lang: Lang,
  langs: Lang[],
  strings: SiteStrings,
  css: string,
  components: ShellComponents,
  version: string,
  theme: string,
  script: string,
): string {
  const root = lang === 'en' ? '' : '../'
  const home = `<a href="/"${fileHref(`${root}index.html`)}>${escapeMarkup(brandText(strings.openApp))}</a>`
  return `<!doctype html>
<!-- SPDX-License-Identifier: Apache-2.0 -->
<html lang="${htmlLang(lang)}" dir="${htmlDir(lang)}">
<head>
<meta charset="utf-8">
${theme}
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
<title>${escapeMarkup(strings.notFoundTitle)} · GladOffice</title>
<link rel="icon" href="/favicon.svg"${fileHref(`${root}favicon.svg`)} type="image/svg+xml">
<style>
${css}
</style>
</head>
<body>
${topbar(components.TopBar, { page: '404', lang, langs, version, links: strings, languages: pageLanguages('404', lang, langs) })}
<main>
<h1>${escapeMarkup(strings.notFoundTitle)}</h1>
<p class="site-lead">${escapeMarkup(strings.notFoundText)}</p>
<p>${home}</p>
</main>
${footer(components.SiteFooter, { page: '404', lang, langs, links: strings })}
${script}
</body>
</html>
`
}

/** the not-found page of every page language: `404.html`, `zh/404.html`, … → HTML */
export async function notFoundFiles(options: SiteOptions): Promise<Record<string, string>> {
  const components = await loadShellComponents()
  const dictionaries = options.dictionaries ?? SITE_DICTIONARIES
  const langs = siteLangs(dictionaries)
  const css = style()
  const theme = await themeScript()
  const script = await pageScript()
  return Object.fromEntries(
    langs.map((lang) => [
      lang === 'en' ? '404.html' : `${lang}/404.html`,
      decorateExternalLinks(
        renderNotFound(
          lang,
          langs,
          dictionaries[lang]!,
          css,
          components,
          options.version,
          theme,
          script,
        ),
        dictionaries[lang]!,
        options.siteUrl,
      ),
    ]),
  )
}

/** every page of every page language: output path (`zh/about.html`) → HTML */
export async function sitePageFiles(options: SiteOptions): Promise<Record<string, string>> {
  const components = await loadShellComponents()
  const dictionaries = options.dictionaries ?? SITE_DICTIONARIES
  const langs = siteLangs(dictionaries)
  const css = style()
  const theme = await themeScript()
  const script = await pageScript()
  const files: Record<string, string> = {}
  for (const lang of langs)
    for (const page of SITE_PAGES)
      files[`${sitePagePath(page, lang, langs)}.html`] = decorateExternalLinks(
        renderPage(page, lang, langs, dictionaries[lang]!, options, css, components, theme, script),
        dictionaries[lang]!,
        options.siteUrl,
      )
  return files
}

/** The static pages' top bar and scripts, for the style site's pages. */
interface SiteChrome {
  /** the theme script, first in the head (the choice in `localStorage['gladoffice.ui.theme']`) */
  theme: string
  /** the language menu script, last in the body */
  script: string
  /**
   * per page language: the top bar of a style page, with the search slot
   * (`searchSlot`) for the page to fill, and of the style site's home (its section
   * current, no search), whose language links are `#gladoffice-lang-<code>` for the page
   * to fill in; and the new-tab hint the bar's GitHub
   * link names; and the site footer, its Styles link current
   */
  bars: Record<string, { topbar: string; home: string; hint: string; footer: string }>
  /** the markup in a style page's top bar that the page replaces with its search box */
  searchSlot: string
  /**
   * the markup in a style page's top bar, between the site links' menu and the language
   * menu, that the page replaces with its own buttons (the table of contents)
   */
  toolsSlot: string
}

/** the language-link placeholder of `siteChrome`'s top bars */
const languagePlaceholder = (code: string) => `#gladoffice-lang-${code}`
/** where a style page's top bar takes the style site's search island */
const SEARCH_SLOT = '<span data-bar-search></span>'
const searchSlot = createRawSnippet(() => ({ render: () => SEARCH_SLOT }))
/** where a style page's top bar takes the page's own buttons */
const TOOLS_SLOT = '<span data-bar-tools></span>'
const toolsSlot = createRawSnippet(() => ({ render: () => TOOLS_SLOT }))

/**
 * The main site's chrome for the style site (docs/spec/styles-site.md, Top bar): the same
 * components, props and scripts as the static pages, with links from the site root and the
 * Styles link current. `langs` are the style site's languages; `labels` gives the link
 * labels of a language without static pages.
 */
export async function siteChrome(options: {
  version: string
  langs: readonly Lang[]
  labels: (lang: Lang) => NavLabels
  /** the accessible name of the logo and "/ Styles" link, "GladOffice Styles" */
  sectionName: (lang: Lang) => string
}): Promise<SiteChrome> {
  const components = await loadShellComponents()
  const pageLangs = siteLangs()
  const bars: SiteChrome['bars'] = {}
  for (const lang of options.langs) {
    const links = SITE_DICTIONARIES[lang] ?? options.labels(lang)
    const bar = (home: boolean) =>
      topbar(components.TopBar, {
        page: 'styles',
        lang,
        langs: pageLangs,
        version: options.version,
        links,
        languages: options.langs.map((code) => ({ code, href: languagePlaceholder(code) })),
        section: {
          label: links.navStyles,
          name: options.sectionName(lang),
          href: `/${stylesPath(lang)}`,
          fileHref: `${lang === 'en' ? '' : '../'}${stylesPath(lang)}index.html`,
          current: home,
        },
        search: home ? undefined : searchSlot,
        tools: home ? undefined : toolsSlot,
      })
    bars[lang] = {
      topbar: bar(false),
      home: bar(true),
      hint: `<span class="site-link-hint" id="site-external-link-hint">${escapeMarkup(links.opensInNewTab)}</span>`,
      footer: footer(components.SiteFooter, { page: 'styles', lang, langs: pageLangs, links }),
    }
  }
  return {
    theme: await themeScript(true),
    script: await pageScript(),
    bars,
    searchSlot: SEARCH_SLOT,
    toolsSlot: TOOLS_SLOT,
  }
}

/** The static pages' top bar and scripts, for the Help site's and the developer docs' pages. */
interface SectionChrome {
  theme: string
  script: string
  /**
   * per page language: the top bar of a section's page ("/ Help" linking to the section's
   * home, the section's link current, no search), `hub` the same with the section current,
   * both with `#gladoffice-lang-<code>` language links for the page to fill in; the new-tab
   * hint; and the site footer
   */
  bars: Record<string, { topbar: string; hub: string; hint: string; footer: string }>
}

/** a page of a section link's dropdown */
interface SectionMenuItem {
  label: string
  href: string
}

/**
 * A section's top bar with its link's dropdown (docs/spec/help-site.md, Rules › Help menu), the
 * WAI disclosure-navigation pattern: the link stays a link, a chevron button beside it controls
 * the list of `menu`'s pages. Added to the rendered bar here, at build time, so the app's own
 * top bar (its first-load bundle) carries none of it.
 */
function withSectionMenu(
  bar: string,
  hub: string,
  menu: readonly SectionMenuItem[],
  section: string,
): string {
  const nav = bar.indexOf('class="site-nav"')
  const link = new RegExp(`<a href="${hub}"[^>]*data-label="([^"]*)"[^>]*>[\\s\\S]*?</a>`, 'y')
  link.lastIndex = bar.indexOf(`<a href="${hub}"`, nav)
  const found = nav < 0 ? null : link.exec(bar)
  if (!found) throw new Error(`the ${section} bar has no link to ${hub}`)
  const id = `site-nav-menu-${section}`
  const chevron =
    '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>'
  const items = menu
    .map((item) => `<li><a href="${escapeMarkup(item.href)}">${escapeMarkup(item.label)}</a></li>`)
    .join('')
  const group =
    `<span class="site-nav-group">${found[0]}` +
    `<button type="button" class="site-nav-more" aria-expanded="false" aria-controls="${id}" aria-label="${found[1]}">${chevron}</button>` +
    `<ul class="site-nav-sub" id="${id}">${items}</ul></span>`
  return bar.slice(0, found.index) + group + bar.slice(found.index + found[0].length)
}

/**
 * The main site's chrome for the Help site (docs/spec/help-site.md, Name) or the developer
 * docs (docs/spec/docs-site.md, Top bar): the style site's chrome with the section "/ Help" or
 * "/ Docs" (its home in the page's language), the section's link current and no search slot.
 * `labels` gives the link labels of a language without static pages.
 */
export async function sectionChrome(options: {
  section: 'help' | 'docs'
  version: string
  langs: readonly Lang[]
  labels: (lang: Lang) => NavLabels
  /** the accessible name of the logo and "/ Help" link, "GladOffice Help" */
  sectionName: (lang: Lang) => string
  /** the section link's dropdown in a language: Apps, File formats, Conversions */
  menu?: (lang: Lang) => SectionMenuItem[]
}): Promise<SectionChrome> {
  const components = await loadShellComponents()
  const pageLangs = siteLangs()
  const bars: SectionChrome['bars'] = {}
  const page = options.section
  for (const lang of options.langs) {
    const links = SITE_DICTIONARIES[lang] ?? options.labels(lang)
    const home = page === 'help' ? helpSitePath(lang) : DOCS_SITE_PATH
    const bar = (hub: boolean) =>
      topbar(components.TopBar, {
        page,
        lang,
        langs: pageLangs,
        version: options.version,
        links,
        languages: options.langs.map((code) => ({ code, href: languagePlaceholder(code) })),
        section: {
          label: page === 'help' ? links.navHelp : links.navDocs,
          name: options.sectionName(lang),
          href: `/${home}`,
          fileHref: `${lang === 'en' ? '' : '../'}${home}.html`,
          current: hub,
        },
      })
    const menu = options.menu?.(lang)
    const withMenu = (html: string) => (menu ? withSectionMenu(html, `/${home}`, menu, page) : html)
    bars[lang] = {
      topbar: withMenu(bar(false)),
      hub: withMenu(bar(true)),
      hint: `<span class="site-link-hint" id="site-external-link-hint">${escapeMarkup(links.opensInNewTab)}</span>`,
      footer: footer(components.SiteFooter, { page, lang, langs: pageLangs, links }),
    }
  }
  // the menu's few lines go only into the sections' script, a file of its own there, so the
  // static pages' inline script keeps the hash their CSP names
  return { theme: await themeScript(true), script: await pageScript('site-menu.js'), bars }
}

/** Emits the pages into the build and serves them from the dev server. */
export function sitePages(options: SiteOptions): Plugin {
  return {
    name: 'gladoffice-site-pages',
    transformIndexHtml: {
      order: 'pre',
      // the dev server's CSS arrives with the script, too late to hide the HTML's heading
      handler: (html, { server }) => withAppTheme(html, !server),
    },
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
        if (
          !/^\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?(?:about|privacy|licenses|connector)(?:\.html)?$/.test(
            pathname,
          )
        )
          return next()
        try {
          // Vite invalidates this module and its dictionaries on edits and config restarts.
          const current = (await server.ssrLoadModule(
            resolve(server.config.root, 'config/site-pages.ts'),
          )) as typeof import('./site-pages')
          const file = `${pathname.slice(1).replace(/\.html$/, '')}.html`
          const html = (await current.sitePageFiles(options))[file]
          if (!html) return next()
          response.setHeader('Content-Type', 'text/html; charset=utf-8')
          response.end(html)
        } catch (error) {
          next(error)
        }
      })
    },
    async generateBundle() {
      const files = { ...(await sitePageFiles(options)), ...(await notFoundFiles(options)) }
      for (const [fileName, source] of Object.entries(files))
        this.emitFile({ type: 'asset', fileName, source })
    },
  }
}
