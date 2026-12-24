// SPDX-License-Identifier: Apache-2.0
/**
 * The static site pages' HTML helpers, split out of site-pages.ts: links, credit
 * links, the external-link treatment and the search and social head tags.
 */
import { htmlLang, type Lang } from '../../../packages/i18n/src/index'
import type { SiteStrings } from '../site'
import { escapeMarkup } from '../../../packages/platform/src/escape'

export const fileHref = (href: string) => ` data-file-href="${escapeMarkup(href)}"`
export const link = (href: string, text: string) => {
  const attrs = /^(https:|mailto:)/.test(href)
    ? ' target="_blank" rel="noopener noreferrer"'
    : /(?:about|privacy|licenses|connector)$/.test(href)
      ? fileHref(`${href}.html`)
      : ''
  return `<a href="${escapeMarkup(href)}"${attrs}>${escapeMarkup(text)}</a>`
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
      `<span class="site-link-hint" id="site-external-link-hint">${escapeMarkup(strings.opensInNewTab)}</span>\n</body>`,
    )
}

// Official homepages and sources from installed package metadata, NOTICE.md and upstream sites.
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
  'MI-GAN': 'https://github.com/Picsart-AI-Research/MI-GAN',
  'Real-ESRGAN': 'https://github.com/xinntao/Real-ESRGAN',
  Kokoro: 'https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh',
  LongMaoData: 'https://www.longmaosoft.com/',
  Whisper: 'https://github.com/openai/whisper',
  'Silero VAD': 'https://github.com/snakers4/silero-vad',
  OpenCC: 'https://github.com/BYVoid/OpenCC',
  CMUdict: 'https://github.com/cmusphinx/cmudict',
  jieba: 'https://github.com/fxsjy/jieba',
  pypinyin: 'https://github.com/mozillazg/python-pinyin',
  LibreOffice: 'https://www.libreoffice.org/',
  'MicroType Express': 'https://github.com/umanwizard/libeot',
  MTX: 'https://github.com/umanwizard/libeot',
  'Phosphor Icons': 'https://phosphoricons.com/',
  Octicons: 'https://primer.style/octicons/',
  'Fluent UI System Icons': 'https://github.com/microsoft/fluentui-system-icons',
  Lucide: 'https://lucide.dev/',
  'three.js': 'https://threejs.org/',
  Humaaans: 'https://www.humaaans.com/',
  'Open Peeps': 'https://www.openpeeps.com/',
  Kenney: 'https://kenney.nl/',
  OpenScore: 'https://github.com/OpenScore',
  PDMX: 'https://github.com/pnlong/PDMX',
  Mutopia: 'https://www.mutopiaproject.org/',
  MIT: 'https://opensource.org/license/mit/',
  ISC: 'https://opensource.org/license/isc-license-txt',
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
export function linkCredits(html: string): string {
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
  const title = escapeMarkup(options.title)
  const description = escapeMarkup(options.description)
  const image = escapeMarkup(OG_IMAGE.url(siteUrl))
  const meta = (attribute: 'name' | 'property', key: string, content: string | number) =>
    `<meta ${attribute}="${key}" content="${content}">`
  return [
    meta('name', 'description', description),
    `<link rel="canonical" href="${escapeMarkup(url)}">`,
    ...(alternate
      ? [
          ...langs.map(
            (other) =>
              `<link rel="alternate" hreflang="${hreflang(other)}" href="${escapeMarkup(siteUrl + alternate(other))}">`,
          ),
          `<link rel="alternate" hreflang="x-default" href="${escapeMarkup(siteUrl + (options.xDefault ?? path))}">`,
        ]
      : []),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:site_name', 'GladOffice'),
    meta('property', 'og:title', title),
    meta('property', 'og:description', description),
    meta('property', 'og:url', escapeMarkup(url)),
    meta('property', 'og:locale', ogLocale(lang)),
    ...langs
      .filter((other) => other !== lang)
      .map((other) => meta('property', 'og:locale:alternate', ogLocale(other))),
    meta('property', 'og:image', image),
    meta('property', 'og:image:width', OG_IMAGE.width),
    meta('property', 'og:image:height', OG_IMAGE.height),
    meta('property', 'og:image:alt', escapeMarkup(OG_IMAGE.alt)),
    meta('name', 'twitter:card', 'summary_large_image'),
    meta('name', 'twitter:title', title),
    meta('name', 'twitter:description', description),
    meta('name', 'twitter:image', image),
    meta('name', 'twitter:image:alt', escapeMarkup(OG_IMAGE.alt)),
  ].join('\n')
}
