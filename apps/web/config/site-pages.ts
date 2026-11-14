// SPDX-License-Identifier: Apache-2.0
/**
 * The static site pages (docs/spec/site-pages.md): plain HTML per page language,
 * emitted into the build (`about.html`, `zh/privacy.html`, …) and served by the dev
 * server at the same clean URLs, plus the not-found page (`404.html`) for the deploy.
 * The shared styles, logo, theme and language-menu enhancements are inline.
 */
import { readFileSync } from 'node:fs'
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
import { knowledgeSitePath, sitePagePath, type SitePage } from '../src/site-links'
import { GITHUB_REPO, siteFooterLinks, type FooterTarget } from '../src/site-footer'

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

/** the style site's home in a language (docs/spec/styles-site.md, URLs), from the site root */
const stylesPath = (lang: Lang) => `styles/${lang === 'en' ? '' : `${lang}/`}`
/** the top bar's link labels */
type NavLabels = Pick<
  SiteStrings,
  'navAbout' | 'navPrivacy' | 'navLicenses' | 'navStyles' | 'navKnowledge' | 'openApp' | 'opensInNewTab'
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
export const PRIVACY_UPDATED = '2026-10-26'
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
export const DEFAULT_SITE_URL = 'https://gladoffice.com/'

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const style = () =>
  [
    readFileSync(resolve(appRoot, '../../packages/ui/src/tokens.css'), 'utf8'),
    readFileSync(resolve(appRoot, 'src/topbar.css'), 'utf8'),
    readFileSync(resolve(appRoot, 'src/dialog.css'), 'utf8'),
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
/** The language menu and the About dialog, which opens on the app's own `plainClick`. */
async function pageScript(): Promise<string> {
  const plainClick = readFileSync(
    resolve(appRoot, '../../packages/ui/src/plain-click.ts'),
    'utf8',
  ).replace(/^export /gm, '')
  const about = readFileSync(resolve(appRoot, 'site/about-dialog.js'), 'utf8')
  const { code } = await transformWithEsbuild(
    `(() => {\n${plainClick}\n${about}\n})()`,
    'site-about.ts',
    { loader: 'ts', target: 'es2022' },
  )
  return inlineScript(`${code}${readFileSync(resolve(appRoot, 'site/language-menu.js'), 'utf8')}`)
}

/** Inline the same reveal function Home imports, without loading an app runtime. */
async function themeScript(): Promise<string> {
  const reveal = readFileSync(resolve(appRoot, 'src/lib/theme-reveal.ts'), 'utf8').replace(
    /^export /gm,
    '',
  )
  const toggle = readFileSync(resolve(appRoot, 'site/theme.js'), 'utf8')
  const { code } = await transformWithEsbuild(
    `(() => {\n${reveal}\n${toggle}\n})()`,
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

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const fileHref = (href: string) => ` data-file-href="${escape(href)}"`
const link = (href: string, text: string) => {
  const attrs = /^(https:|mailto:)/.test(href)
    ? ' target="_blank" rel="noopener noreferrer"'
    : /(?:about|privacy|licenses|connector)$/.test(href)
      ? fileHref(`${href}.html`)
      : ''
  return `<a href="${escape(href)}"${attrs}>${escape(text)}</a>`
}

/** Apply the site link treatment after translated placeholders and credit links render. */
export function decorateExternalLinks(html: string, strings: SiteStrings, siteUrl: string): string {
  const origin = new URL(siteUrl).origin
  const externalIcon =
    '<svg class="site-external-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7m0-7L10 14M10 3H3v18h18v-7"/></svg>'
  return html
    .replace(/<main\b[^>]*>[\s\S]*?<\/main>/g, (main) =>
      main.replace(
        /<a\b([^>]*\bhref="([^"]*)"[^>]*)>([\s\S]*?)<\/a>/g,
        (anchor, attrs: string, href: string, content: string) => {
          const url = new URL(href, siteUrl)
          if (!/^https?:$/.test(url.protocol) || url.origin === origin) return anchor
          const kept = attrs.replace(/\s(?:target|rel)="[^"]*"/g, '')
          return `<a${kept} target="_blank" rel="noopener noreferrer" aria-describedby="site-external-link-hint">${content}${externalIcon}</a>`
        },
      ),
    )
    .replace(
      '</body>',
      `<span class="site-link-hint" id="site-external-link-hint">${escape(strings.opensInNewTab)}</span>\n</body>`,
    )
}

// Official homepages and sources from installed package metadata, NOTICE and upstream sites.
const CREDIT_LINKS: Record<string, string> = {
  Svelte: 'https://svelte.dev/',
  GenOffice: 'https://github.com/genspark-ai/genoffice',
  'Mainfunc, Inc.': 'https://mainfunc.ai/',
  Genspark: 'https://www.genspark.ai/',
  Tiptap: 'https://tiptap.dev/',
  ProseMirror: 'https://prosemirror.net/',
  Univer: 'https://univer.ai/',
  React: 'https://react.dev/',
  IronCalc: 'https://github.com/ironcalc/ironcalc/',
  Calamine: 'https://github.com/tafia/calamine',
  PDFium: 'https://pdfium.googlesource.com/pdfium/',
  'PDF.js': 'https://mozilla.github.io/pdf.js/',
  'pdf-lib': 'https://pdf-lib.js.org/',
  Tesseract: 'https://tesseract-ocr.github.io/',
  QuickJS: 'https://bellard.org/quickjs/',
  CodeMirror: 'https://codemirror.net/',
  marked: 'https://marked.js.org/',
  KaTeX: 'https://katex.org/',
  Mermaid: 'https://mermaid.js.org/',
  VexFlow: 'https://vexflow.com/',
  tonal: 'https://github.com/tonaljs/tonal',
  Pretext: 'https://github.com/chenglou/pretext',
  'opentype.js': 'https://github.com/opentypejs/opentype.js',
  HarfBuzz: 'https://harfbuzz.github.io/',
  Mediabunny: 'https://github.com/Vanilagy/mediabunny',
  'ONNX Runtime': 'https://onnxruntime.ai/',
  'U²-Net': 'https://github.com/xuebinqin/U-2-Net',
  LibreOffice: 'https://www.libreoffice.org/',
  'MicroType Express': 'https://github.com/umanwizard/libeot',
  MTX: 'https://github.com/umanwizard/libeot',
  'Phosphor Icons': 'https://phosphoricons.com/',
  OpenScore: 'https://github.com/OpenScore',
  PDMX: 'https://github.com/pnlong/PDMX',
  Mutopia: 'https://www.mutopiaproject.org/',
  MIT: 'https://opensource.org/license/mit/',
  'Apache License 2.0': 'https://www.apache.org/licenses/LICENSE-2.0',
  'Apache 2.0': 'https://www.apache.org/licenses/LICENSE-2.0',
  'Apache-2.0': 'https://www.apache.org/licenses/LICENSE-2.0',
  'SIL Open Font License': 'https://openfontlicense.org/',
  OFL: 'https://openfontlicense.org/',
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
  CC0: 'https://creativecommons.org/publicdomain/zero/1.0/',
  'Mozilla Public License 2.0': 'https://www.mozilla.org/MPL/2.0/',
  'MPL 2.0': 'https://www.mozilla.org/MPL/2.0/',
  'MPL-2.0': 'https://www.mozilla.org/MPL/2.0/',
  BSD: 'https://opensource.org/license/bsd-3-clause/',
  GPL: 'https://www.gnu.org/licenses/gpl-3.0.html',
  AGPL: 'https://www.gnu.org/licenses/agpl-3.0.html',
  LGPL: 'https://www.gnu.org/licenses/lgpl-3.0.html',
  Microsoft: 'https://www.microsoft.com/',
  Adobe: 'https://www.adobe.com/',
}
const creditNames = new RegExp(
  `(?<!\\w)(?:${Object.keys(CREDIT_LINKS)
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')})(?!\\w)`,
  'g',
)

/** Link escaped body text, leaving trusted markup and existing anchors intact. */
function linkCredits(html: string): string {
  return html.replace(/<(p|li|h[1-6])\b[^>]*>[\s\S]*?<\/\1>/g, (block) => {
    const linked = new Set<string>()
    return block.replace(/<a\b[^>]*>[\s\S]*?<\/a>|<[^>]+>|[^<]+/g, (part: string) => {
      if (part.startsWith('<')) return part
      return part.replace(creditNames, (name) => {
        const url = CREDIT_LINKS[name]!
        if (linked.has(url)) return name
        linked.add(url)
        return `<a href="${url}" target="_blank" rel="noopener noreferrer">${name}</a>`
      })
    })
  })
}

// hreflang: the region-neutral code, except the two Chinese scripts
export const hreflang = (lang: Lang) => (lang === 'zh' ? 'zh-CN' : lang)

/** the social picture in `public/`; it shows the wordmark, so its text holds in every language */
export const OG_IMAGE = {
  url: (siteUrl: string) => `${siteUrl}og-image.png`,
  width: 1200,
  height: 630,
  alt: 'GladOffice',
} as const

/** Open Graph's locale: the page's region tag with an underscore (`zh_CN`, `ja_JP`) */
const ogLocale = (lang: Lang) => htmlLang(lang).replace('-', '_')

/**
 * The search and social head tags of an indexed page (docs/spec/architecture.md, Site
 * metadata › Head tags): description, canonical, `hreflang` alternates when the page has
 * one address per language, Open Graph and Twitter.
 */
export function headTags(options: {
  siteUrl: string
  /** the page's path below the site URL ('' for the app) */
  path: string
  title: string
  description: string
  lang: Lang
  /** every language the page is in; the others become `og:locale:alternate` */
  langs: readonly Lang[]
  /** the page's path in another language, for `hreflang`; none when one address serves all */
  alternate?: (lang: Lang) => string
  /** the `x-default` path */
  xDefault?: string
}): string {
  const { siteUrl, path, lang, langs, alternate } = options
  const url = siteUrl + path
  const title = escape(options.title)
  const description = escape(options.description)
  const image = escape(OG_IMAGE.url(siteUrl))
  const meta = (attribute: 'name' | 'property', key: string, content: string | number) =>
    `<meta ${attribute}="${key}" content="${content}">`
  return [
    meta('name', 'description', description),
    `<link rel="canonical" href="${escape(url)}">`,
    ...(alternate
      ? [
          ...langs.map(
            (other) =>
              `<link rel="alternate" hreflang="${hreflang(other)}" href="${escape(siteUrl + alternate(other))}">`,
          ),
          `<link rel="alternate" hreflang="x-default" href="${escape(siteUrl + (options.xDefault ?? path))}">`,
        ]
      : []),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:site_name', 'GladOffice'),
    meta('property', 'og:title', title),
    meta('property', 'og:description', description),
    meta('property', 'og:url', escape(url)),
    meta('property', 'og:locale', ogLocale(lang)),
    ...langs
      .filter((other) => other !== lang)
      .map((other) => meta('property', 'og:locale:alternate', ogLocale(other))),
    meta('property', 'og:image', image),
    meta('property', 'og:image:width', OG_IMAGE.width),
    meta('property', 'og:image:height', OG_IMAGE.height),
    meta('property', 'og:image:alt', escape(OG_IMAGE.alt)),
    meta('name', 'twitter:card', 'summary_large_image'),
    meta('name', 'twitter:title', title),
    meta('name', 'twitter:description', description),
    meta('name', 'twitter:image', image),
    meta('name', 'twitter:image:alt', escape(OG_IMAGE.alt)),
  ].join('\n')
}

/** The app's About dialog, rendered closed, with links resolved from this page. */
function aboutDialog(
  component: ShellComponents['AboutDialog'],
  page: BarPage,
  lang: Lang,
  langs: Lang[],
  version: string,
): string {
  const root = lang === 'en' ? '' : '../'
  const base = page === '404' || page === 'styles' || page === 'knowledge' ? '/' : root
  const file = (path: string) => ({ href: `${base}${path}`, fileHref: `${root}${path}` })
  const sitePage = (target: SitePage) => {
    const path = sitePagePath(target, lang, langs)
    return { href: `${base}${path}`, fileHref: `${root}${path}.html` }
  }
  return render(component, {
    props: {
      site: {
        strings: shellStrings(lang),
        version,
        links: {
          about: sitePage('about'),
          privacy: sitePage('privacy'),
          licenses: sitePage('licenses'),
          license: file('licenses/LICENSE'),
          notices: file('licenses/THIRD-PARTY-NOTICES.txt'),
        },
      },
    },
  }).body
}

/** the page a top bar sits on: a static page, the not-found page, the style site or the
 * Knowledge site */
type BarPage = SitePage | '404' | 'styles' | 'knowledge'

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
 * The shell's top bar for a page outside the app: the static pages' links (About, Privacy,
 * Licences, Styles, Open GladOffice) relative to the page, or from the site root where the
 * page may be served at any depth (404) or lives in another folder (the style site).
 */
function topbar(component: Component<TopBarProps>, options: BarOptions): string {
  const { page, lang, langs, links } = options
  const root = lang === 'en' ? '' : '../'
  const absolute = page === '404' || page === 'styles' || page === 'knowledge'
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
      aboutHref: `${home}#/about`,
      aboutFileHref: `${root}index.html#/about`,
      siteLinks: [
        ...NAV_PAGES.map((target) => {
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
          label: links.navStyles,
          href: `${base}${stylesPath(lang)}`,
          fileHref: `${root}${stylesPath(lang)}index.html`,
          current: page === 'styles',
        },
        // the Knowledge site, right after Styles (docs/spec/knowledge-site.md, Name)
        {
          label: links.navKnowledge,
          href: `${base}${knowledgeSitePath(lang)}`,
          fileHref: `${root}${knowledgeSitePath(lang)}.html`,
          current: page === 'knowledge',
        },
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
  const absolute = page === '404' || page === 'styles' || page === 'knowledge'
  const base = absolute ? '/' : root
  const current: FooterTarget | undefined =
    page === 'styles' || page === 'knowledge'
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
          knowledge: links.navKnowledge,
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
          if (target === 'knowledge')
            return {
              href: `${base}${knowledgeSitePath(lang)}`,
              fileHref: `${root}${knowledgeSitePath(lang)}.html`,
            }
          const path = sitePagePath(target, lang, langs)
          return { href: `${base}${path}`, fileHref: `${root}${path}.html` }
        },
        current,
      }),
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
    format(escape(strings[key]), params)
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
    `<div class="site-command"><code dir="ltr">${escape(code)}</code><button type="button" data-copy="${escape(code)}" data-copied="${escape(strings.copied)}" hidden>${escape(strings.copy)}</button></div>`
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
          p(text('version', { version: `<bdi dir="ltr">${escape(options.version)}</bdi>` })),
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
              h2('changesHeading'),
              p(text('changesText')),
              h2('questionsHeading'),
              p(text('questionsText', { github, email })),
              p(
                text('updated', {
                  date: `<time datetime="${PRIVACY_UPDATED}">${escape(date)}</time>`,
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
              h2('picturesHeading'),
              p(text('picturesText')),
              h2('iconsHeading'),
              p(text('iconsText', { notices })),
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
                text('builtOnPictures'),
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
<title>${escape(title)}</title>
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
${aboutDialog(components.AboutDialog, page, lang, langs, options.version)}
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
  const home = `<a href="/"${fileHref(`${root}index.html`)}>${escape(brandText(strings.openApp))}</a>`
  return `<!doctype html>
<!-- SPDX-License-Identifier: Apache-2.0 -->
<html lang="${htmlLang(lang)}" dir="${htmlDir(lang)}">
<head>
<meta charset="utf-8">
${theme}
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
<title>${escape(strings.notFoundTitle)} · GladOffice</title>
<link rel="icon" href="/favicon.svg"${fileHref(`${root}favicon.svg`)} type="image/svg+xml">
<style>
${css}
</style>
</head>
<body>
${topbar(components.TopBar, { page: '404', lang, langs, version, links: strings, languages: pageLanguages('404', lang, langs) })}
<main>
<h1>${escape(strings.notFoundTitle)}</h1>
<p class="site-lead">${escape(strings.notFoundText)}</p>
<p>${home}</p>
</main>
${footer(components.SiteFooter, { page: '404', lang, langs, links: strings })}
${aboutDialog(components.AboutDialog, '404', lang, langs, version)}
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

/** The static pages' top bar, About dialog and scripts, for the style site's pages. */
interface SiteChrome {
  /** the theme script, first in the head (the choice in `localStorage['gladoffice-theme']`) */
  theme: string
  /** the language menu and About dialog script, last in the body */
  script: string
  /**
   * per page language: the top bar of a style page, with the search slot
   * (`searchSlot`) for the page to fill, and of the style site's home (its section
   * current, no search), whose language links are `#gladoffice-lang-<code>` for the page
   * to fill in; the About dialog rendered closed; and the new-tab hint the bar's GitHub
   * link names; and the site footer, its Styles link current
   */
  bars: Record<
    string,
    { topbar: string; home: string; about: string; hint: string; footer: string }
  >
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
      about: aboutDialog(components.AboutDialog, 'styles', lang, pageLangs, options.version),
      hint: `<span class="site-link-hint" id="site-external-link-hint">${escape(links.opensInNewTab)}</span>`,
      footer: footer(components.SiteFooter, { page: 'styles', lang, langs: pageLangs, links }),
    }
  }
  return {
    theme: await themeScript(),
    script: await pageScript(),
    bars,
    searchSlot: SEARCH_SLOT,
    toolsSlot: TOOLS_SLOT,
  }
}

/** The static pages' top bar, About dialog and scripts, for the Knowledge site's pages. */
interface KnowledgeChrome {
  theme: string
  script: string
  /**
   * per page language: the top bar of a Knowledge page ("/ Knowledge" linking to the hub,
   * the Knowledge link current, no search), `hub` the same with the section current, both
   * with `#gladoffice-lang-<code>` language links for the page to fill in; the About dialog
   * rendered closed; the new-tab hint; and the site footer
   */
  bars: Record<string, { topbar: string; hub: string; about: string; hint: string; footer: string }>
}

/**
 * The main site's chrome for the Knowledge site (docs/spec/knowledge-site.md, Name): the
 * style site's chrome with the section "/ Knowledge" (the hub in the page's language), the
 * Knowledge link current and no search slot. `labels` gives the link labels of a language
 * without static pages.
 */
export async function knowledgeChrome(options: {
  version: string
  langs: readonly Lang[]
  labels: (lang: Lang) => NavLabels
  /** the accessible name of the logo and "/ Knowledge" link, "GladOffice Knowledge" */
  sectionName: (lang: Lang) => string
}): Promise<KnowledgeChrome> {
  const components = await loadShellComponents()
  const pageLangs = siteLangs()
  const bars: KnowledgeChrome['bars'] = {}
  for (const lang of options.langs) {
    const links = SITE_DICTIONARIES[lang] ?? options.labels(lang)
    const bar = (hub: boolean) =>
      topbar(components.TopBar, {
        page: 'knowledge',
        lang,
        langs: pageLangs,
        version: options.version,
        links,
        languages: options.langs.map((code) => ({ code, href: languagePlaceholder(code) })),
        section: {
          label: links.navKnowledge,
          name: options.sectionName(lang),
          href: `/${knowledgeSitePath(lang)}`,
          fileHref: `${lang === 'en' ? '' : '../'}${knowledgeSitePath(lang)}.html`,
          current: hub,
        },
      })
    bars[lang] = {
      topbar: bar(false),
      hub: bar(true),
      about: aboutDialog(components.AboutDialog, 'knowledge', lang, pageLangs, options.version),
      hint: `<span class="site-link-hint" id="site-external-link-hint">${escape(links.opensInNewTab)}</span>`,
      footer: footer(components.SiteFooter, { page: 'knowledge', lang, langs: pageLangs, links }),
    }
  }
  return { theme: await themeScript(), script: await pageScript(), bars }
}

/** Emits the pages into the build and serves them from the dev server. */
export function sitePages(options: SiteOptions): Plugin {
  return {
    name: 'gladoffice-site-pages',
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
