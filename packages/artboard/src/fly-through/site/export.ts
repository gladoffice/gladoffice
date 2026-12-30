// SPDX-License-Identifier: Apache-2.0
/**
 * The fly-through in the HTML export (docs/spec/fly-through.md, 5): the fly-through's data as
 * `<script type="application/json" id="gladoffice-fly-through">` and its kind's runtime,
 * `js/fly-through-<kind>.js` (inlined in a single file), written only for a deck or website page
 * with a fly-through. A deck's slides carry their stills already (`flyThroughStillsFor`, drawn behind
 * each slide by PageRenderer); a website page gets a sticky backdrop with its first
 * section's still, and every section's still for reduced motion. Loaded only on export.
 */
import type { ArtboardDocument, CanvasElement, DocKind } from '../../types'
import { revealing } from '../reveal'
import type { FlyThrough } from '../../types-fly-through'
import { flyThroughRuntimeOrder, flyThroughRuntimes, type FlyThroughRuntime } from '../space/needs'
import { canvasOf } from '../slides'
import { flyThroughOf, flyThroughStops } from '../edit'
import { pageShot, type FlyThroughShot } from '../shot'
import { withStill } from '../still'
import type { FlyThroughData } from './runtime'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { fillToCss } from '../../utils/fills'
import { stripTheme } from '../strip/themes'
import { roadTheme } from '../road/themes'

/** the CSS of a page with a fly-through: the live layer replaces the slides' stills and fills */
const FLY_THROUGH_CSS =
  '.gladoffice-fly-through-live [data-fly-through-still]{display:none}' +
  '.gladoffice-fly-through-live [data-artboard-page]{background:transparent!important}' +
  '.gladoffice-fly-through-backdrop{position:sticky;top:0;height:100vh;margin-bottom:-100vh;z-index:-1;overflow:hidden;pointer-events:none}' +
  // a website page's fill goes under its fly-through (the backdrop carries it), its page box clear
  '.gladoffice-fly-through-backdrop~* [data-artboard-page],.gladoffice-fly-through-backdrop~[data-artboard-page]{background:transparent!important}' +
  '.gladoffice-fly-through-backdrop>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}'

/** a space's body maps for the runtime (`./space-assets`, loaded only for a space) */
async function assetsOf(
  flyThrough: FlyThrough,
  single: boolean,
  out: Map<string, string | Uint8Array>,
) {
  if (flyThrough.kind !== 'space' || !flyThrough.objects?.some((o) => o.body)) return {}
  const assets = await (await import('./space-assets')).spaceAssets(flyThrough, single, out)
  return assets ? { assets } : {}
}

/** a canvas's decorations or a fixed camera's looks as markup for the runtime (10.4, 13.4) */
async function artData(flyThrough: FlyThrough): Promise<Pick<FlyThroughData, 'art'>> {
  const canvas = canvasOf(flyThrough)
  const art = canvas?.decorations?.length
    ? (await import('../canvas/art')).canvasArtData(canvas)
    : undefined
  if (flyThrough.kind !== 'fixed' || !flyThrough.objects?.length) return art ? { art } : {}
  const [{ decorationSvg }, { flyThroughLooks }] = await Promise.all([
    import('../canvas/art'),
    import('../fixed/paint'),
  ])
  const looks = flyThroughLooks(flyThrough)
  return {
    art: { ...Object.fromEntries(looks.map((l) => [l.key, decorationSvg(l, l.key)])), ...art },
  }
}

/** the one strip or road theme the fly-through draws, under the id it asks for it by */
export function themesData(flyThrough: FlyThrough): Pick<FlyThroughData, 'themes'> {
  if (flyThrough.kind === 'strip')
    return { themes: { strip: { ...stripTheme(flyThrough.theme), id: flyThrough.theme } } }
  // a space's environment draws its road theme's light field and landscape (`themeField`)
  const env = flyThrough.kind === 'space' ? flyThrough.environment : undefined
  const road = flyThrough.kind === 'road' ? flyThrough.theme : env && (env.theme ?? '')
  return road === undefined ? {} : { themes: { road: { ...roadTheme(road), id: road } } }
}

/**
 * Zoom reveal's elements for the runtime (11.3): by stop index, the ids of the elements of each
 * revealing stop that do not stay (a deck's slide's elements, a website section's children)
 */
function revealData(
  flyThrough: FlyThrough,
  stops: readonly { id: string }[],
  content: (id: string) => readonly CanvasElement[] | undefined,
): Pick<FlyThroughData, 'reveal'> {
  const reveal: Record<string, string[]> = {}
  for (const [i, s] of stops.entries()) {
    if (!flyThrough.stops?.[s.id]?.reveal) continue
    const ids = revealing(content(s.id) ?? []).map((el) => el.id)
    if (ids.length) reveal[i] = ids
  }
  return Object.keys(reveal).length ? { reveal } : {}
}

/** JSON safe inside a script element */
const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')

/**
 * every slide's or scene's fly-through with its still made, by page id (a deck or a video with a
 * fly-through; else empty)
 */
export async function flyThroughStillsFor(
  doc: ArtboardDocument,
  kind: DocKind,
): Promise<Map<string, FlyThroughShot>> {
  const out = new Map<string, FlyThroughShot>()
  if ((kind !== 'deck' && kind !== 'video') || !flyThroughOf(doc)) return out
  const size = { width: doc.width, height: doc.height }
  for (const page of doc.pages) {
    const shot = pageShot(doc, page, 'still')
    if (shot) out.set(page.id, await withStill(shot, size))
  }
  return out
}

/** a runtime's script element */
const runScript = (script: { inline: string } | { src: string }) =>
  'inline' in script
    ? `<script type="module">${script.inline.replace(/<\/script/gi, '<\\/script')}</script>`
    : `<script type="module" src="${script.src}"></script>`

/** a page's fly-through data: the page's own (`id`), or one of a single file's pages (an attribute) */
const dataScript = (data: FlyThroughData, own = true) =>
  `<script type="application/json" ${own ? 'id="gladoffice-fly-through"' : 'data-gladoffice-fly-through'}>${scriptJson(data)}</script>`

/** the data and runtime markup to put before `</body>` (the layers' runtime first, 12.6) */
function tail(data: FlyThroughData, scripts: ({ inline: string } | { src: string })[]): string {
  return `<style>${FLY_THROUGH_CSS}</style>${dataScript(data)}${scripts.map(runScript).join('')}`
}

const before = (html: string, mark: RegExp, insert: string) => {
  const at = html.search(mark)
  return at < 0 ? html + insert : html.slice(0, at) + insert + html.slice(at)
}
const afterBody = (html: string, insert: string) => {
  const m = /<body[^>]*>/i.exec(html)
  return m
    ? html.slice(0, m.index + m[0].length) + insert + html.slice(m.index + m[0].length)
    : html
}

/** a still's extension, or null for an SVG (it stays a data URL in its `<img>`) */
const stillExt = (url: string) =>
  /^data:image\/(png|jpeg|webp);/i.exec(url)?.[1]?.replace('jpeg', 'jpg')

/**
 * The export's files with the fly-through: each page with a fly-through gets its data and runtime, and
 * `js/fly-through-<kind>.js` is written once per kind used (a single file inlines it). `files` is
 * the folder's files, or `index.html` alone for a single file. `script` loads a runtime.
 */
export async function withFlyThrough(
  files: Map<string, string | Uint8Array>,
  doc: ArtboardDocument,
  kind: DocKind,
  single: boolean,
  pageFiles: string[],
  script: (runtime: FlyThroughRuntime) => Promise<string>,
): Promise<Map<string, string | Uint8Array>> {
  const out = new Map(files)
  const used = new Set<FlyThroughRuntime>()
  const runtime = async (k: FlyThroughRuntime) => {
    used.add(k)
    return single ? { inline: await script(k) } : { src: `js/fly-through-${k}.js` }
  }
  const scriptsOf = (flyThrough: FlyThrough) =>
    Promise.all(flyThroughRuntimes(flyThrough).map(runtime))
  if (kind === 'deck' && doc.flyThrough) {
    const html = out.get('index.html')
    if (typeof html === 'string') {
      const data: FlyThroughData = {
        host: 'deck',
        flyThrough: doc.flyThrough,
        stops: flyThroughStops(doc),
        width: doc.width,
        height: doc.height,
        // the slides' fills, painted under the live layer (their own turn transparent)
        fills: flyThroughStops(doc).map((s) =>
          fillToCss(doc.pages.find((p) => p.id === s.id)!.background),
        ),
        ...(await assetsOf(doc.flyThrough, single, out)),
        ...(await artData(doc.flyThrough)),
        ...themesData(doc.flyThrough),
        ...revealData(
          doc.flyThrough,
          flyThroughStops(doc),
          (id) => doc.pages.find((p) => p.id === id)?.elements,
        ),
      }
      out.set('index.html', before(html, /<\/body>/i, tail(data, await scriptsOf(doc.flyThrough))))
    }
  }
  // a single file of several pages holds each page in its own root (present.ts singleHtmlFile)
  const merged = kind === 'site' && single && doc.pages.length > 1
  const scripts = new Map<FlyThroughRuntime, string>()
  if (kind === 'site')
    for (const [i, page] of doc.pages.entries()) {
      const flyThrough = flyThroughOf(doc, { page: page.id })
      const path = single ? 'index.html' : pageFiles[i]
      const html = path ? out.get(path) : undefined
      if (!flyThrough || !path || typeof html !== 'string') continue
      const rest = pageShot(doc, page, 'still')
      if (!rest) continue
      const size = { width: doc.width, height: doc.height }
      const stills: string[] = []
      for (const [n] of rest.stops.entries()) {
        const url = (await withStill({ ...rest, t: n }, size)).still!
        const ext = stillExt(url)
        if (single || !ext) stills.push(url)
        else {
          const file = `assets/fly-through-${i + 1}-${n + 1}.${ext}`
          out.set(file, dataUrlBytes(url))
          stills.push(file)
        }
      }
      const data: FlyThroughData = {
        host: 'site',
        flyThrough,
        stops: rest.stops,
        ...size,
        stills,
        ...(await assetsOf(flyThrough, single, out)),
        ...(await artData(flyThrough)),
        ...themesData(flyThrough),
        ...revealData(flyThrough, rest.stops, (id) => {
          const section = page.elements.find((el) => el.id === id)
          return section?.type === 'group' ? section.children : undefined
        }),
      }
      // the page's fill under the fly-through (page fill, fly-through, content, as in the editor)
      const fill = fillToCss(page.background).replace(/"/g, '&quot;')
      const backdrop = `<div class="gladoffice-fly-through-backdrop" aria-hidden="true" style="background:${fill}"><img alt="" src="${stills[0]}"></div>`
      if (merged) {
        // the page's backdrop and data first in its root; each kind's runtime once at the end
        const root = new RegExp(`<section id="html-page-${i + 1}"[^>]*>`, 'i').exec(html)
        if (!root) continue
        const at = root.index + root[0].length
        out.set(path, html.slice(0, at) + backdrop + dataScript(data, false) + html.slice(at))
        for (const name of flyThroughRuntimes(flyThrough))
          if (!scripts.has(name)) scripts.set(name, runScript(await runtime(name)))
        continue
      }
      out.set(
        path,
        before(afterBody(html, backdrop), /<\/body>/i, tail(data, await scriptsOf(flyThrough))),
      )
    }
  if (scripts.size) {
    const html = out.get('index.html') as string
    out.set(
      'index.html',
      before(
        html,
        /<\/body>/i,
        // Register the layers and the canvas before the worlds that use them.
        `<style>${FLY_THROUGH_CSS}</style>${[...scripts]
          .sort(([a], [b]) => flyThroughRuntimeOrder(a) - flyThroughRuntimeOrder(b))
          .map(([, s]) => s)
          .join('')}`,
      ),
    )
  }
  if (!single) for (const k of used) out.set(`js/fly-through-${k}.js`, await script(k))
  return out
}
