// SPDX-License-Identifier: Apache-2.0
/**
 * The content origin (docs/spec/architecture.md, Outside content): every frame that shows
 * content the app did not write loads its page from a static site of its own, never from
 * the app's origin. This is the one place that names its origins, its pages and their
 * policies, for the build (`dist-usercontent/`), the local servers (the app's port + 10)
 * and the desktop app (the `gladoffice-content` scheme).
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import {
  CODE_PAGE_POLICY,
  CODE_PAGE_SHOW,
  CODE_SCRIPT_SOURCES,
  contentReceiver,
} from '@gladoffice/artboard/code/page-policy.mjs'
import { html2docxPageScripts } from './html2docx-extractor'
import { NO_ERROR_REPORTS, pagesAddress } from './static-headers'

const SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), '../usercontent')
const require = createRequire(import.meta.url)

/** a local content server listens this many ports above the app's */
export const LOCAL_PORT_OFFSET = 10
/** the desktop app's own origin (Electron) and the mobile app's (Tauri) */
export const DESKTOP_APP_ORIGINS = [
  'app://gladoffice',
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
]

/** the pages, by the name the app asks for */
export type ContentPage =
  'show' | 'embed' | 'present' | 'svg-run' | 'lottie' | 'measure-hyperframes' | 'code' | 'html2docx'

const write =
  'function (data) { document.open(); document.write(String(data.html)); document.close() }'
/**
 * the show page's: the app cannot see a key pressed in the frame, so the page tells it of F6,
 * the way out of the editor (docs/spec/accessibility.md, No trap; @gladoffice/ui/region-keys).
 * After the write: document.open takes the page's listeners off. What scrolls is a Tab stop,
 * so the keys scroll it (What only scrolls is a Tab stop); a page that fits its frame is none.
 * Not in Firefox, where the page of a frame takes Tab and the keys scroll it anyway: with a
 * tabindex on the root of a page without links, Shift+Tab never leaves it
 */
const showPage =
  `function (data) { (${write})(data); addEventListener('keydown', function (event) {` +
  " if (event.key !== 'F6' || event.altKey || event.metaKey) return; event.preventDefault();" +
  " parent.postMessage({ type: 'gladoffice-content-leave' }, '*') });" +
  " if (navigator.userAgent.includes('Firefox/')) return;" +
  ' var root = document.documentElement; function stop() {' +
  ' if (root.scrollHeight > root.clientHeight || root.scrollWidth > root.clientWidth) root.tabIndex = 0;' +
  " else root.removeAttribute('tabindex') }" +
  " new ResizeObserver(stop).observe(root); addEventListener('resize', stop) }"

/**
 * First in a page that runs a file's own script (docs/spec/architecture.md, A file's own
 * script): no CSP directive stops WebRTC, so its constructor goes, and Trusted Types refuse
 * every way to a frame with a script of its own, which would have a fresh one. The file's
 * script may replace any built-in function, so the policy calls only the ones kept here
 */
const GUARD = `(function () {
  delete window.RTCPeerConnection
  delete window.webkitRTCPeerConnection
  delete window.XSLTProcessor
  if (!window.trustedTypes) return
  var apply = Reflect.apply, lower = String.prototype.toLowerCase, indexOf = String.prototype.indexOf
  trustedTypes.createPolicy('default', {
    createHTML: function (text, type, sink) {
      if (sink !== 'Element innerHTML' && sink !== 'Element outerHTML' && sink !== 'ShadowRoot innerHTML' &&
        sink !== 'Element insertAdjacentHTML' && sink !== 'Range createContextualFragment') return null
      return apply(indexOf, apply(lower, text, []), ['srcdoc']) < 0 ? text : null
    },
    createScript: function (text, type, sink) { return sink === 'Location href' ? null : text }
  })
})()`
const GUARD_POLICY = "require-trusted-types-for 'script'; trusted-types default"
/**
 * Shows a file's own script one frame further in: a frame can navigate itself to any address
 * its parent's policy allows, and the app's allows https: for embeds, this page's nothing.
 * `content`: the inner page's HTML after `scripts`, an expression of `data`
 */
const showGuarded = (scripts: string[], content: string) =>
  `function (data) {
  if (window.trustedTypes) trustedTypes.createPolicy('default', { createHTML: function (text) { return text } })
  var frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0'
  frame.srcdoc = '<!doctype html>' + ${JSON.stringify(scripts.map((script) => `<script>${script}</script>`).join(''))} + ${content}
  document.body.append(frame)
}`
const lottieScripts = () => [
  inline(readFileSync(require.resolve('lottie-web/build/player/lottie.min.js'), 'utf8')),
  `${GUARD}
addEventListener('DOMContentLoaded', function () {
  document.body.style.margin = 0
  lottie.loadAnimation({ container: document.body, renderer: 'svg', loop: true, autoplay: true,
    animationData: JSON.parse(document.getElementById('animation').textContent) })
})`,
]
const lottieData = `'<script type="application/json" id="animation">' + JSON.stringify(data.animation).replace(/</g, '\\\\u003c') + '</script>'`

/** a module of ours as one script that defines `globalName`; built once per process */
const bundles = new Map<string, string>()
function bundle(
  module: string,
  globalName: string,
  extra: { define?: Record<string, string>; footer?: string } = {},
): string {
  let text = bundles.get(module)
  if (text === undefined) {
    text = buildSync({
      entryPoints: [require.resolve(module)],
      bundle: true,
      write: false,
      format: 'iife',
      globalName,
      platform: 'browser',
      target: 'es2022',
      minify: true,
      legalComments: 'none',
      logLevel: 'silent',
      define: extra.define,
      footer: extra.footer ? { js: extra.footer } : undefined,
    }).outputFiles[0]!.text.trim()
    bundles.set(module, text)
  }
  return text
}

/** the HyperFrames import's measuring script (packages/artboard, export/hyperframes/measure.ts) */
const measuringScript = () =>
  bundle('@gladoffice/artboard/export/hyperframes/measure', 'gladofficeMeasure')
const measure = 'function (data) { gladofficeMeasure.answerParent(data) }'

/**
 * The code page (docs/spec/code-layer.md, 2): its window's script, carrying as text the
 * worker that runs the author's script
 */
export const codeWorkerScript = () =>
  bundle('@gladoffice/artboard/code/bootstrap', 'gladofficeCode', {
    footer: 'gladofficeCode.listen(self)',
  })
const codePageScript = () =>
  bundle('@gladoffice/artboard/code/frame', 'gladofficeCode', {
    define: { GLADOFFICE_CODE_WORKER: JSON.stringify(codeWorkerScript()) },
  })

/**
 * the hash of an exported page's code frame script (docs/spec/code-layer.md, 7): Present
 * shows the exported pages, and their srcdoc code frames inherit its policy too
 */
export const codeFrameHash = () =>
  /^\/\/ frame script (sha256-[A-Za-z0-9+/]+=*)$/m.exec(
    readFileSync(
      resolve(dirname(require.resolve('@gladoffice/artboard/code/site')), 'site.gen.js'),
      'utf8',
    ),
  )![1]!

/** what may stay in every page's policy */
const COMMON = "base-uri 'none'; form-action 'none'"
const LOCAL_FILES =
  "img-src data: blob:; media-src data: blob:; font-src data: blob:; connect-src 'none'"

interface PageSource {
  /** the page's scripts, in order: each is inline and allowed by its hash */
  scripts: string[]
  /** the policy without script-src, frame-ancestors and sandbox */
  policy: string
  /** extra script sources ('unsafe-inline', https:, 'unsafe-eval') */
  scriptSources?: string
  sandbox: string
  /** not isolated: an embed loads other sites' scripts, which carry no CORP (Chromium frames it credentialless) */
  isolated: boolean
}

/** a library inlined into a page: nothing in it may close the script element */
const inline = (code: string) => code.replace(/<\/(script)/gi, '<\\/$1')

function pageSources(appOrigins: readonly string[]): Record<ContentPage, PageSource> {
  const present = readFileSync(resolve(SOURCE, 'present.html'), 'utf8').replace(
    '__GLADOFFICE_APP_ORIGINS__',
    JSON.stringify(appOrigins),
  )
  const presentScript = /<script>([\s\S]*?)<\/script>/.exec(present)![1]!
  return {
    // e-mail, HTML and Markdown previews, notebook outputs: no script but ours
    show: {
      scripts: [contentReceiver(appOrigins, showPage)],
      policy: `default-src 'none'; style-src 'unsafe-inline'; ${LOCAL_FILES}; ${COMMON}`,
      sandbox: 'allow-scripts allow-popups allow-popups-to-escape-sandbox',
      isolated: true,
    },
    // a script snippet the user added, after Preview (editors/design-objects.md, Embeds)
    embed: {
      scripts: [contentReceiver(appOrigins, write)],
      scriptSources: "https: 'unsafe-inline'",
      policy:
        "default-src 'none'; style-src https: 'unsafe-inline'; img-src https: data: blob:; " +
        'media-src https: data: blob:; font-src https: data:; connect-src https: wss:; ' +
        "frame-src https:; base-uri 'none'; form-action https:",
      sandbox: 'allow-scripts allow-popups allow-popups-to-escape-sandbox',
      isolated: false,
    },
    // Present for websites and apps: the export's pages, their scripts as blob: scripts; the
    // code frames' scripts too (a srcdoc frame inherits this policy)
    present: {
      scripts: [presentScript],
      scriptSources: `'${codeFrameHash()}' blob: ${CODE_SCRIPT_SOURCES}`,
      policy: `default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data: blob:; ${COMMON}`,
      sandbox: 'allow-scripts',
      isolated: true,
    },
    // an SVG's own scripts, on Run script preview (svg-editor.md, Import safety)
    'svg-run': {
      scripts: [
        inline(
          contentReceiver(
            appOrigins,
            showGuarded([GUARD], "String(data.html).replace(/srcdoc(?=\\s*=)/gi, '_srcdoc')"),
          ),
        ),
      ],
      scriptSources: "'unsafe-inline'",
      policy: `default-src 'none'; style-src 'unsafe-inline'; ${LOCAL_FILES}; ${COMMON}; ${GUARD_POLICY}`,
      sandbox: 'allow-scripts',
      isolated: true,
    },
    // an imported Lottie as lottie-web plays it, expressions included (svg-editor.md)
    lottie: {
      scripts: [inline(contentReceiver(appOrigins, showGuarded(lottieScripts(), lottieData)))],
      scriptSources: [
        ...lottieScripts().map((script) => `'sha256-${hash(script)}'`),
        "'unsafe-eval'",
      ].join(' '),
      policy: `default-src 'none'; style-src 'unsafe-inline'; ${LOCAL_FILES}; ${COMMON}; ${GUARD_POLICY}`,
      sandbox: 'allow-scripts',
      isolated: true,
    },
    // a HyperFrames composition laid out and measured for the import (video.md, 5): our
    // measuring script only; the composition, cleaned, becomes the page's own document and
    // runs nothing (a frame of this sandboxed page would get an origin our script cannot read)
    'measure-hyperframes': {
      scripts: [inline(measuringScript()), contentReceiver(appOrigins, measure)],
      policy: `default-src 'none'; style-src 'unsafe-inline'; ${LOCAL_FILES}; ${COMMON}`,
      sandbox: 'allow-scripts',
      isolated: true,
    },
    // a code element's script on the host's clock (docs/spec/code-layer.md, 2): our scripts
    // by hash; the worker and the author's script are data: scripts, which inherit this
    // policy; no network
    code: {
      scripts: [inline(codePageScript()), contentReceiver(appOrigins, CODE_PAGE_SHOW)],
      scriptSources: CODE_SCRIPT_SOURCES,
      policy: CODE_PAGE_POLICY,
      sandbox: 'allow-scripts',
      isolated: true,
    },
    // Code & Text's Export as Word of an .html file (editors/code-text.md, HTML to Word): the
    // sanitised page becomes this page's document and runs nothing; html2canvas and the
    // converter are ours, by hash
    html2docx: {
      scripts: [
        ...html2docxPageScripts().map(inline),
        contentReceiver(appOrigins, 'function (data) { gladofficeHtml2docx.answer(data) }'),
      ],
      policy: `default-src 'none'; style-src 'unsafe-inline'; ${LOCAL_FILES}; ${COMMON}`,
      // the one named exception (architecture.md, Outside content): html2canvas copies the
      // page into a child frame and reads it, which a page of another opaque origin refuses;
      // the page keeps the content origin, never the app's
      sandbox: 'allow-scripts allow-same-origin',
      isolated: true,
    },
  }
}

const hash = (text: string) => createHash('sha256').update(text).digest('base64')

interface ContentSite {
  /** file name → contents */
  files: Record<string, string>
  /** the page each name asks for → its file (content-named, cached for a year) */
  pages: Record<ContentPage, string>
  /** a page file's response headers, with the app origins that may frame it */
  headers(file: string, frameAncestors: readonly string[] | null): Record<string, string>
}

/**
 * The content site for the app at `appOrigins` (the production site's and the desktop
 * app's; a local app is recognised by its port). `named`: content-named files (a build);
 * else plain names (a dev server).
 */
export function contentSite(appOrigins: readonly string[], named = true): ContentSite {
  const sources = pageSources(appOrigins)
  const files: Record<string, string> = {}
  const pages = {} as Record<ContentPage, string>
  const byFile = new Map<string, PageSource>()
  const common: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': named ? 'public, max-age=31536000, immutable' : 'no-cache',
  }
  const pageHeaders = (source: PageSource, frameAncestors: readonly string[] | null) => {
    // a hash beside 'unsafe-inline' would turn it off: such a page lists no hash
    const inline = source.scriptSources?.includes("'unsafe-inline'")
    const scripts = [
      ...(inline ? [] : source.scripts.map((script) => `'sha256-${hash(script)}'`)),
      ...(source.scriptSources ? [source.scriptSources] : []),
    ].join(' ')
    const ancestors = frameAncestors ? `; frame-ancestors ${frameAncestors.join(' ')}` : ''
    return {
      ...common,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': `${source.policy}; script-src ${scripts}${ancestors}; sandbox ${source.sandbox}`,
      'Cross-Origin-Resource-Policy': 'cross-origin',
      ...(source.isolated ? { 'Cross-Origin-Embedder-Policy': 'require-corp' } : {}),
    }
  }
  for (const [page, source] of Object.entries(sources) as [ContentPage, PageSource][]) {
    const html =
      '<!doctype html>\n<!-- SPDX-License-Identifier: Apache-2.0 -->\n<html lang="en"><head><meta charset="utf-8">' +
      '<meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>GladOffice</title></head><body>' +
      source.scripts.map((script) => `<script>${script}</script>`).join('') +
      '</body></html>\n'
    // the headers too: a page whose policy changes with the same markup (present, when the
    // code frame's script does) must not come from a cache that keeps the old one for a year
    const file = named
      ? `${page}.${hash(html + JSON.stringify(pageHeaders(source, null)))
          .replace(/[^a-z0-9]/gi, '')
          .slice(0, 12)}.html`
      : `${page}.html`
    files[file] = html
    pages[page] = file
    byFile.set(file, source)
  }
  return {
    files,
    pages,
    headers(file, frameAncestors) {
      const source = byFile.get(file)
      return source ? pageHeaders(source, frameAncestors) : common
    },
  }
}

/** the production app's origins: the site's, as GLADOFFICE_SITE_URL names it */
export function productionAppOrigins(siteUrl: string): string[] {
  return [new URL(siteUrl).origin]
}

/**
 * Writes the content site into `dir`: its pages, `_headers` for the static host (framed by
 * the production app only) and `desktop-headers.json` for the desktop app's scheme.
 */
export function writeContentSite(dir: string, siteUrl: string): ContentSite {
  const app = productionAppOrigins(siteUrl)
  const site = contentSite([...app, ...DESKTOP_APP_ORIGINS])
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const everywhere: Record<string, string> = {
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
  }
  const rules: string[] = [
    '# SPDX-License-Identifier: Apache-2.0',
    '# The content origin (docs/spec/architecture.md, Outside content), written by',
    '# apps/web/config/usercontent.ts. Nothing here but these pages.',
    '/*',
    ...Object.entries(everywhere).map(([name, value]) => `  ${name}: ${value}`),
    NO_ERROR_REPORTS.trimEnd(),
  ]
  const desktop: Record<string, Record<string, string>> = {}
  const own: Record<string, string[]> = {}
  for (const [file, html] of Object.entries(site.files)) {
    writeFileSync(resolve(dir, file), html)
    // the host joins a header two matching rules set: a page's rule sets all of its own
    own[file] = [
      ...Object.keys(everywhere).map((name) => `! ${name}`),
      ...Object.entries(site.headers(file, app)).map(([name, value]) => `${name}: ${value}`),
    ]
    // Pages sends /page.html to /page: the frame gets the rules of the second address, and a
    // host that serves the file as named those of the first
    for (const address of [`/${file}`, pagesAddress(`/${file}`)])
      rules.push(address, ...own[file].map((line) => `  ${line}`))
    desktop[file] = site.headers(file, null)
  }
  writeFileSync(resolve(dir, '_headers'), `${rules.join('\n')}\n`)
  // the next release's deploy keeps this release's pages for windows still open on it, and
  // gives them these rules again (tools/release-manifest.mjs --carry-over); named by content so
  // a deploy that stops halfway leaves the previous list on the site for its retry
  const list = `${JSON.stringify(own, null, 2)}\n`
  const listName = hash(list)
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 12)
    .toLowerCase()
  writeFileSync(resolve(dir, `page-headers.${listName}.json`), list)
  writeFileSync(resolve(dir, 'desktop-headers.json'), `${JSON.stringify(desktop, null, 2)}\n`)
  return site
}
