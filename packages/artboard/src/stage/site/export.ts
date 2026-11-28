// SPDX-License-Identifier: Apache-2.0
/**
 * The continuous stage in the HTML export (docs/spec/slides-stage.md, 5): the stage's data as
 * `<script type="application/json" id="gladoffice-stage">` and its kind's runtime,
 * `js/stage-<kind>.js` (inlined in a single file), written only for a deck or website page
 * with a stage. A deck's slides carry their stills already (`stageStillsFor`, drawn behind
 * each slide by PageRenderer); a website page gets a sticky backdrop with its first
 * section's still, and every section's still for reduced motion. Loaded only on export.
 */
import type { ArtboardDocument, CanvasElement, DocKind } from '../../types'
import { staysVisible } from '../reveal'
import type { Stage } from '../../types-stage'
import { needsLayersRuntime, stageRuntime, type StageRuntime } from '../space/needs'
import { stageOf, stageStops } from '../edit'
import { pageShot, type StageShot } from '../shot'
import { withStill } from '../still'
import type { StageData } from './runtime'
import { dataUrlBytes } from '../../sound/sounds'
import { fillToCss } from '../../utils/fills'

/** the CSS of a page with a stage: the live layer replaces the slides' stills and fills */
const STAGE_CSS =
  '.gladoffice-stage-live [data-stage-still]{display:none}' +
  '.gladoffice-stage-live [data-artboard-page]{background:transparent!important}' +
  '.gladoffice-stage-backdrop{position:sticky;top:0;height:100vh;margin-bottom:-100vh;z-index:-1;overflow:hidden;pointer-events:none}' +
  // a website page's fill goes under its stage (the backdrop carries it), its page box clear
  '.gladoffice-stage-backdrop~* [data-artboard-page],.gladoffice-stage-backdrop~[data-artboard-page]{background:transparent!important}' +
  '.gladoffice-stage-backdrop>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}'

/** a space's body maps for the runtime (`./space-assets`, loaded only for a space) */
async function assetsOf(stage: Stage, single: boolean, out: Map<string, string | Uint8Array>) {
  if (stage.kind !== 'space' || !stage.objects?.some((o) => o.body)) return {}
  const assets = await (await import('./space-assets')).spaceAssets(stage, single, out)
  return assets ? { assets } : {}
}

/** a canvas's decorations or a fixed camera's looks as markup for the runtime (10.4, 13.4) */
async function artData(stage: Stage): Promise<Pick<StageData, 'art'>> {
  if (stage.kind === 'canvas' && stage.decorations?.length)
    return { art: (await import('../canvas/art')).canvasArtData(stage) }
  if (stage.kind !== 'fixed' || !stage.objects?.length) return {}
  const [{ decorationSvg }, { stageLooks }] = await Promise.all([
    import('../canvas/art'),
    import('../fixed/paint'),
  ])
  const looks = stageLooks(stage)
  return { art: Object.fromEntries(looks.map((l) => [l.key, decorationSvg(l, l.key)])) }
}

/**
 * Zoom reveal's elements for the runtime (11.3): by stop index, the ids of the elements of each
 * revealing stop that do not stay (a deck's slide's elements, a website section's children)
 */
function revealData(
  stage: Stage,
  stops: readonly { id: string }[],
  content: (id: string) => readonly CanvasElement[] | undefined,
): Pick<StageData, 'reveal'> {
  const reveal: Record<string, string[]> = {}
  for (const [i, s] of stops.entries()) {
    if (!stage.stops?.[s.id]?.reveal) continue
    const ids = (content(s.id) ?? []).filter((el) => !staysVisible(el)).map((el) => el.id)
    if (ids.length) reveal[i] = ids
  }
  return Object.keys(reveal).length ? { reveal } : {}
}

/** JSON safe inside a script element */
const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')

/**
 * every slide's or scene's stage with its still made, by page id (a deck or a video with a
 * stage; else empty)
 */
export async function stageStillsFor(
  doc: ArtboardDocument,
  kind: DocKind,
): Promise<Map<string, StageShot>> {
  const out = new Map<string, StageShot>()
  if ((kind !== 'deck' && kind !== 'video') || !stageOf(doc)) return out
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

/** a page's stage data: the page's own (`id`), or one of a single file's pages (an attribute) */
const dataScript = (data: StageData, own = true) =>
  `<script type="application/json" ${own ? 'id="gladoffice-stage"' : 'data-gladoffice-stage'}>${scriptJson(data)}</script>`

/** the data and runtime markup to put before `</body>` (the layers' runtime first, 12.6) */
function tail(data: StageData, scripts: ({ inline: string } | { src: string })[]): string {
  return `<style>${STAGE_CSS}</style>${dataScript(data)}${scripts.map(runScript).join('')}`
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
 * The export's files with the stage: each page with a stage gets its data and runtime, and
 * `js/stage-<kind>.js` is written once per kind used (a single file inlines it). `files` is
 * the folder's files, or `index.html` alone for a single file. `script` loads a runtime.
 */
export async function withStage(
  files: Map<string, string | Uint8Array>,
  doc: ArtboardDocument,
  kind: DocKind,
  single: boolean,
  pageFiles: string[],
  script: (runtime: StageRuntime) => Promise<string>,
): Promise<Map<string, string | Uint8Array>> {
  const out = new Map(files)
  const used = new Set<StageRuntime>()
  const runtime = async (k: StageRuntime) => {
    used.add(k)
    return single ? { inline: await script(k) } : { src: `js/stage-${k}.js` }
  }
  /** a stage's runtimes in order: the layers' code (only with layers), then its kind's */
  const runtimesOf = (stage: Stage): StageRuntime[] => [
    ...(needsLayersRuntime(stage) ? (['layers'] as const) : []),
    stageRuntime(stage),
  ]
  const scriptsOf = (stage: Stage) => Promise.all(runtimesOf(stage).map(runtime))
  if (kind === 'deck' && doc.stage) {
    const html = out.get('index.html')
    if (typeof html === 'string') {
      const data: StageData = {
        host: 'deck',
        stage: doc.stage,
        stops: stageStops(doc),
        width: doc.width,
        height: doc.height,
        // the slides' fills, painted under the live layer (their own turn transparent)
        fills: stageStops(doc).map((s) =>
          fillToCss(doc.pages.find((p) => p.id === s.id)!.background),
        ),
        ...(await assetsOf(doc.stage, single, out)),
        ...(await artData(doc.stage)),
        ...revealData(
          doc.stage,
          stageStops(doc),
          (id) => doc.pages.find((p) => p.id === id)?.elements,
        ),
      }
      out.set('index.html', before(html, /<\/body>/i, tail(data, await scriptsOf(doc.stage))))
    }
  }
  // a single file of several pages holds each page in its own root (present.ts singleHtmlFile)
  const merged = kind === 'site' && single && doc.pages.length > 1
  const scripts = new Map<StageRuntime, string>()
  if (kind === 'site')
    for (const [i, page] of doc.pages.entries()) {
      const stage = stageOf(doc, { page: page.id })
      const path = single ? 'index.html' : pageFiles[i]
      const html = path ? out.get(path) : undefined
      if (!stage || !path || typeof html !== 'string') continue
      const rest = pageShot(doc, page, 'still')
      if (!rest) continue
      const size = { width: doc.width, height: doc.height }
      const stills: string[] = []
      for (const [n] of rest.stops.entries()) {
        const url = (await withStill({ ...rest, t: n }, size)).still!
        const ext = stillExt(url)
        if (single || !ext) stills.push(url)
        else {
          const file = `assets/stage-${i + 1}-${n + 1}.${ext}`
          out.set(file, dataUrlBytes(url))
          stills.push(file)
        }
      }
      const data: StageData = {
        host: 'site',
        stage,
        stops: rest.stops,
        ...size,
        stills,
        ...(await assetsOf(stage, single, out)),
        ...(await artData(stage)),
        ...revealData(stage, rest.stops, (id) => {
          const section = page.elements.find((el) => el.id === id)
          return section?.type === 'group' ? section.children : undefined
        }),
      }
      // the page's fill under the stage (page fill, stage, content, as in the editor)
      const fill = fillToCss(page.background).replace(/"/g, '&quot;')
      const backdrop = `<div class="gladoffice-stage-backdrop" aria-hidden="true" style="background:${fill}"><img alt="" src="${stills[0]}"></div>`
      if (merged) {
        // the page's backdrop and data first in its root; each kind's runtime once at the end
        const root = new RegExp(`<section id="html-page-${i + 1}"[^>]*>`, 'i').exec(html)
        if (!root) continue
        const at = root.index + root[0].length
        out.set(path, html.slice(0, at) + backdrop + dataScript(data, false) + html.slice(at))
        for (const name of runtimesOf(stage))
          if (!scripts.has(name)) scripts.set(name, runScript(await runtime(name)))
        continue
      }
      out.set(
        path,
        before(afterBody(html, backdrop), /<\/body>/i, tail(data, await scriptsOf(stage))),
      )
    }
  if (scripts.size) {
    const html = out.get('index.html') as string
    out.set(
      'index.html',
      before(
        html,
        /<\/body>/i,
        // the layers' code before every kind's runtime that takes it
        `<style>${STAGE_CSS}</style>${[...scripts]
          .sort(([a], [b]) => Number(b === 'layers') - Number(a === 'layers'))
          .map(([, s]) => s)
          .join('')}`,
      ),
    )
  }
  if (!single) for (const k of used) out.set(`js/stage-${k}.js`, await script(k))
  return out
}
