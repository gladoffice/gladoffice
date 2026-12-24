// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { isFontFamilyName, isPlainColor } from '../../text/runs'
import { tableTexts } from '../../utils/table'
import { hasChart, loadChartRenderer } from '../../chart/render'
import { strToU8 } from 'fflate'
import { atOnce, inSlices } from '@gladoffice/platform/slices'
import { transitionAnimation } from '../../animation/keyframes'
import { arrivalQuery } from '../../animation/arrive'
import { buildTimeline, pageContext } from '../../animation/timeline'
import { boundLoops, endlessMotion } from '../../animation/bounded'
import { documentSeed } from '../../animation/random'
import { revealPlan } from '../../animation/reveal'
import { stillPolicy } from '../../animation/reduce'
import { drawableDocument } from '../../media/unknown-appearance'
import { t, textIn } from '../../i18n'
import { collectFonts, embeddedFontCss, type ExportFonts } from '../../fonts/embed'
import { decorationPages } from '../../fly-through/edit'
import type { ArtboardDocument, CanvasElement, ColorScheme, DocKind, Page } from '../../types'
import { slidesOf } from '../../fly-through/slides'
import type { FlyThroughShot } from '../../fly-through/shot'
import { overrideAt } from '../../layout/breakpoints'
import { fillToCss } from '../../utils/fills'
import { forEachElement, pageHeight } from '../../utils/pages'
import { designPalette } from '../../utils/recolor'
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { extractAssets, pageSlugs, uniqueSlug } from './assets'
import { buildReadme } from './readme'
import { formMarkup, renderPageMarkup } from './render'
import { resolveKind } from './kind'
import { appOverviewHtml, deckHtml, pageHtml } from './shells'
import { responsiveMarkup } from './responsive/emit'
import { FLOW_CSS, FLOW_REDUCED_MOTION_CSS, flowMarkup } from './flow'
import { hiveMarkup } from './hive'
import { linkCss, paintGrounds, retargetTimeline, semanticMarkup } from './semantic'
import { semanticTags, semanticTagsCss, type SemanticLabels } from './semantic-tags'
import { postsOf, taxonomiesOf } from '../../site/posts'
import {
  SchemeVars,
  otherColourOf,
  schemeCss,
  schemeExport,
  schemeMarkup,
  schemeRow,
  schemeRowStyle,
  schemeShaders,
  schemeTextures,
  type SchemeExport,
} from './scheme'
import {
  hoverReadable,
  isPanel,
  keptElements,
  pageInScheme,
  schemePairs,
  shownSet,
  storedPairs,
  withStoredPairs,
} from '../../utils/scheme'
import { documentLanguage } from '../../template-rules/detect-lang.mjs'
import { documentText } from '../../layout/direction'
import { sfxWav } from '@gladoffice/music-core/sfx'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { documentSounds, soundKey } from '../../sound/sounds'
import { siteFileName, siteHeadTags, sitePageTitle } from '../../site/settings'
import { standardExportDoc, taxonomySlugs } from '../../site/standard-export'
import type { EffectSound } from '../../types'
import { escapeMarkup } from '@gladoffice/platform/escape'
import type { FontEmbedScope } from '@gladoffice/platform/font-embed'
import { hasResults } from '../../calc/model'
import { loadCalc } from '../../calc/load'
import { hasLightField, loadLightFieldRuntime } from '../../lightfield/runtime-text'
import { codeToRun } from '../../code/site-text'

export { resolveKind }

function usedFonts(doc: ArtboardDocument): { family: string; weights: number[] }[] {
  const byFamily = new Map<string, Set<number>>()
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if ((el.type === 'text' || el.type === 'form') && el.fontFamily) {
        const set = byFamily.get(el.fontFamily) ?? new Set<number>()
        set.add(el.fontWeight)
        byFamily.set(el.fontFamily, set)
      }
      if (el.type === 'group') visit(el.children)
      if (el.type === 'table') visit(tableTexts(el))
    }
  }
  for (const p of doc.pages) visit(p.elements)
  return [...byFamily]
    .map(([family, w]) => ({ family, weights: [...w].sort((a, b) => a - b) }))
    .sort((a, b) => a.family.localeCompare(b.family))
}

function tokensCss(doc: ArtboardDocument, colors: string[], fonts: { family: string }[]): string {
  const lines = [
    '/* Design tokens exported from GladOffice */',
    ':root {',
    `  --page-width: ${doc.width}px;`,
    `  --page-height: ${doc.height}px;`,
    ...colors.map((c, i) => `  --color-${i + 1}: ${c};`),
    ...fonts
      .filter((f) => isFontFamilyName(f.family))
      .map((f, i) => `  --font-${i + 1}: '${f.family}', system-ui, sans-serif;`),
    '}',
    '',
  ]
  return lines.join('\n')
}

/** the ids of the page's cards and grounds (their fills are panels') */
function panelIds(page: Page): Set<string> {
  const out = new Set<string>()
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (isPanel(el)) out.add(el.id)
      if (el.type === 'group') visit(el.children)
    }
  }
  visit(page.elements)
  return out
}

/** where a sound goes in the export: `sounds/<id>.wav`, an imported one `sounds/file-<hash>.<ext>` */
function soundPath(key: string, sound: EffectSound): string {
  if (typeof sound === 'string') return `sounds/${sound}.wav`
  const type = /^data:audio\/([a-z0-9.+-]+)/i.exec(sound.src)?.[1]?.toLowerCase() ?? 'wav'
  const ext =
    { mpeg: 'mp3', 'x-wav': 'wav', wave: 'wav', ogg: 'ogg', mp4: 'm4a' }[type] ??
    (/^[a-z0-9]+$/.test(type) ? type : 'wav')
  return `sounds/${key.replace(':', '-')}.${ext}`
}

/**
 * The file each page is exported to, in page order. Sites give posts and standard pages
 * their own paths; a deck is one `index.html`, and an app has `screen-<n>-<name>.html`.
 */
export function htmlPageFiles(doc: Pick<ArtboardDocument, 'pages'>, kind: DocKind): string[] {
  if (kind === 'deck') return doc.pages.map(() => 'index.html')
  return kind === 'app'
    ? pageSlugs(doc, { firstIsIndex: false }).map((s, i) => `screen-${i + 1}-${s}.html`)
    : pageSlugs(doc, { site: kind === 'site' }).map((s) => `${s}.html`)
}

/**
 * Every file of the HTML export, by path (text files as strings, pictures as bytes).
 * `embedded` are the font files the pages use (see `collectFonts`); they go into
 * `fonts/` with their licenses, so the export makes no request to anyone. The pages
 * declare the language of the document's text, else `uiLang` (docs/spec/editors.md, HTML
 * export language).
 */
/** the page with each element hidden on desktop but shown at a breakpoint drawn (not hidden) */
function shownSomewhere(page: Page): Page {
  const shown = (el: CanvasElement) =>
    overrideAt(el.responsive, 'tablet').hidden === false ||
    overrideAt(el.responsive, 'phone').hidden === false
  let changed = false
  const visit = (els: CanvasElement[]): CanvasElement[] =>
    els.map((el) => {
      let out = el
      if (el.hidden && shown(el)) {
        out = { ...el }
        delete out.hidden
        changed = true
      }
      if (out.type === 'group') {
        const kids = visit(out.children)
        if (kids !== out.children) out = { ...out, children: kids }
      }
      return out
    })
  const elements = visit(page.elements)
  return changed ? { ...page, elements } : page
}

export const buildHtmlFiles = (...args: Parameters<typeof htmlFilesSteps>) =>
  atOnce(htmlFilesSteps(...args))

/** `buildHtmlFiles`, a page at a time */
function* htmlFilesSteps(
  source: ArtboardDocument,
  kind = resolveKind(source),
  embedded: ExportFonts = { fonts: [], licenses: [], missing: [] },
  uiLang = 'en',
  /** the pause toggle's label in the document's language (docs/spec/motion.md, 9.7) */
  pause = 'Pause',
  /** a website laid out by CSS (docs/spec/responsive-web.md); its menu button's label */
  responsive?: { menu: string },
  /** "Exact layout": the fixed export even for pages with auto layout (docs/spec/auto-layout.md) */
  exact = false,
  /** the menu button's label in the document's language (any auto-layout page's menu) */
  menu = responsive?.menu,
  /** a website's or app's two colour schemes (docs/spec/editors.md, Light and dark colours) */
  scheme?: SchemeExport,
  /** a deck's or a video's fly-through with each page's still, by page id (`flyThroughStillsFor`) */
  stills?: Map<string, FlyThroughShot>,
  semanticLabels?: SemanticLabels,
  /** the code that runs: each element's `data-code-run` by id (`codeToRun`) */
  code?: ReadonlyMap<string, string>,
): Generator<void, Map<string, string | Uint8Array>> {
  source = drawableDocument(source, t('Needs a newer GladOffice'), t('Code'))
  const { doc, files: assets, fileFor } = extractAssets(source)
  const files = new Map<string, string | Uint8Array>()
  const fonts = usedFonts(doc)
  const withFonts = embedded.fonts.length > 0
  // a website's settings (website-app.md, Website settings): title, language, head tags
  const site = kind === 'site' ? (doc.site ?? {}) : undefined
  const language = site?.lang
    ? documentLanguage('', site.lang)
    : documentLanguage(documentText(doc), uiLang)
  const siteTitle = site?.title ?? doc.name
  const sitePictures: { share?: string; favicon?: string } = {}
  for (const [key, src] of [
    ['share', site?.shareImage],
    ['favicon', site?.favicon],
  ] as const) {
    if (!src) continue
    // an SVG opened by its address would run its own script in the site's origin: the
    // favicon stays a data URL, and no social site draws an SVG share picture
    if (/^data:image\/svg\+xml[;,]/i.test(src)) {
      if (key === 'favicon') sitePictures.favicon = src
      continue
    }
    files.set((sitePictures[key] = siteFileName(key, src)), dataUrlBytes(src))
  }
  const colors = designPalette(doc)
  // loops play a few periods and rest (docs/spec/motion.md, 1.5)
  const timelines = doc.pages.map((p) => boundLoops(buildTimeline(p, pageContext(doc, p))))
  const title = (i: number) => {
    const name = doc.pages[i].name
    if (site) return sitePageTitle(siteTitle, name)
    return name && kind !== 'deck' ? `${name} · ${doc.name}` : doc.name
  }

  const pageFiles = htmlPageFiles(doc, kind)
  if (kind === 'deck') {
    // hidden slides stay out of the talk (a link to one goes nowhere)
    const shown = doc.pages.some((p) => !p.hidden)
      ? doc.pages.flatMap((p, i) => (p.hidden ? [] : [i]))
      : doc.pages.map((_, i) => i)
    const index = new Map(shown.map((i, n) => [doc.pages[i].id, `#${n + 1}`]))
    // the sounds the shown slides play, each written once (docs/spec/sound-effects.md)
    const sounds: Record<string, string> = {}
    for (const [key, sound] of documentSounds({ pages: shown.map((i) => doc.pages[i]) })) {
      const path = soundPath(key, sound)
      files.set(path, typeof sound === 'string' ? sfxWav(sound) : dataUrlBytes(sound.src))
      sounds[key] = path
    }
    const markups: string[] = []
    for (const [n, i] of shown.entries()) {
      const still = stillShot(stills?.get(doc.pages[i].id), n, files)
      markups.push(renderPageMarkup(source, i, (id) => index.get(id) ?? null, fileFor, still, code))
      yield
    }
    files.set(
      'index.html',
      deckHtml({
        title: doc.name,
        ...language,
        fonts: withFonts,
        css: '',
        width: doc.width,
        pause,
        ...(doc.motion?.policy ? { policy: doc.motion.policy } : {}),
        ...(Object.keys(sounds).length ? { sounds } : {}),
        timelines: shown.map((i) => timelines[i]),
        slides: shown.map((i, n) => {
          const p = doc.pages[i]
          return {
            markup: markups[n]!,
            height: pageHeight(doc, p),
            ...(p.transitionSound ? { sound: soundKey(p.transitionSound) } : {}),
            // a fly-through's move replaces the slides' transitions (fly-through.md, 2.4)
            transition:
              p.transition && (!stills?.size || slidesOf(doc.flyThrough) === 'flat')
                ? transitionAnimation(
                    p.transition.effect,
                    p.transition.duration,
                    'full',
                    `${documentSeed(doc)}:${p.id}`,
                    p.transition.params,
                  )
                : undefined,
          }
        }),
      }),
    )
  } else {
    const fileOf = new Map(doc.pages.map((p, i) => [p.id, pageFiles[i]]))
    const indexOf = new Map(doc.pages.map((p, i) => [p.id, i]))
    const posts = site ? postsOf(doc) : []
    const postIds = new Set(posts.map((post) => post.id))
    // a tag links to its tag page when the export writes one (List pages; website-app.md)
    const tagSlugs = taxonomySlugs(taxonomiesOf(posts).tags)
    const tagFiles = new Map(doc.pages.map((p) => [p.generated, fileOf.get(p.id)]))
    const tagHref = (tag: string) => tagFiles.get(`tag/${tagSlugs.get(tag)}`)
    // an app's links carry the transition the next screen arrives with (docs/spec/motion.md,
    // 9.12); each screen's CSS has the forms its links bring
    const arrivals = doc.pages.map(() => new Set<string>())
    // a page laid out by CSS draws what any breakpoint shows: an element hidden on desktop
    // and shown below it is in its markup (its CSS hides it on desktop)
    const flowing = (p: (typeof doc.pages)[number]) =>
      !exact && (kind === 'site' || kind === 'app') && !!p.autoLayout
    const drawn = source.pages.some(flowing)
      ? { ...source, pages: source.pages.map((p) => (flowing(p) ? shownSomewhere(p) : p)) }
      : source
    const markups: string[] = []
    for (const i of doc.pages.keys()) {
      const linkTo: Parameters<typeof renderPageMarkup>[2] = (id, via) => {
        const file = fileOf.get(id)
        if (!file || kind !== 'app') return file ?? null
        const query = arrivalQuery(doc, i, indexOf.get(id)!, via)
        const form = /^\?tr=([a-z0-9-]+)/.exec(query)?.[1]
        if (form) arrivals[indexOf.get(id)!]!.add(form)
        return file + query
      }
      // a video's scene: its stop's still behind it (fly-through.md, 2.7)
      const still = stillShot(stills?.get(doc.pages[i]!.id), i, files)
      markups.push(renderPageMarkup(drawn, i, linkTo, fileFor, still, code))
      yield
    }
    const flow = kind === 'site' && responsive
    const css: string[] = doc.pages.map(() => '')
    doc.pages.forEach((p, i) => {
      // role colours as variables of both schemes, every other colour that differs as a
      // variable of its own
      const roles = scheme?.roles
      const both = scheme?.scheme
      const kept = both ? keptElements(p, both) : new Set<string>()
      // the other set's colours as written out in the scheme (`map`), over those worked out
      // now (a colour the map does not hold: an element added or recoloured since)
      const other = both && (shownSet(both) === 'light' ? 'dark' : 'light')
      const there = both && other ? pageInScheme(p, both, other) : undefined
      const pairs = both
        ? withStoredPairs(storedPairs(both.map?.[p.id]), schemePairs(p, there!))
        : undefined
      // a shader background draws on a canvas: its plan carries the other scheme's colours
      if (there && other) schemeShaders(timelines[i]!, p, there, other)
      const panels = panelIds(p)
      // auto layout exports as flexbox; other pages, behind the flag, through the prototype
      if (!exact && (kind === 'site' || kind === 'app') && p.autoLayout) {
        // grounds, plain shapes and buttons as the web writes them (docs/spec/editors.md,
        // Semantic boxes and links); the ground's effects play on its frame
        const sem = semanticMarkup(p, markups[i]!, timelines[i]!)
        markups[i] = sem.markup
        timelines[i] = retargetTimeline(timelines[i]!, sem.moved, sem.listen, sem.press, sem.apart)
        const t = timelines[i]!
        // laid out with its buttons' labels centred
        const f = flowMarkup(sem.page, doc.width, markups[i]!, {
          rtl: language.dir === 'rtl',
          menu,
          app: kind === 'app',
          ...(both
            ? { scheme: { colours: both, other: otherColourOf(both, pairs!, kept, panels) } }
            : {}),
          motion: stillPolicy(doc.motion?.policy)
            ? undefined
            : {
                pins: (t.pins ?? []).map((q) => ({ id: q.id, d: q.d, dv: q.dv })),
                sticks: (t.scrub ?? [])
                  .filter((s) => s.stick)
                  .map((s) => ({ id: s.id, from: s.stick![0] })),
              },
        })
        // a hive's cells as a CSS grid (docs/spec/auto-layout.md, Honeycomb)
        const hive = hiveMarkup(sem.page, f.markup, { app: kind === 'app' })
        markups[i] = hive.markup
        css[i] =
          FLOW_CSS +
          (doc.motion?.policy === 'always' ? '' : FLOW_REDUCED_MOTION_CSS) +
          f.css +
          (hive.css ? `\n${hive.css}` : '') +
          linkCss(doc.motion?.policy, doc.design?.states)
      } else if (flow)
        markups[i] = responsiveMarkup(p, doc.width, pageHeight(doc, p), markups[i]!, {
          rtl: language.dir === 'rtl',
          menu: responsive.menu,
        }).markup
      const background =
        (kind === 'site' || (kind === 'app' && p.autoLayout && !exact)) &&
        isPlainColor(p.background)
          ? fillToCss(p.background)
          : undefined
      const vars = both ? new SchemeVars(both, pairs!) : undefined
      const schemed = roles
        ? schemeTextures(schemeMarkup(markups[i]!, roles, kept, panels, vars), p, both!)
        : markups[i]!
      // a frame's ground and a button's hover tint in the element's own colours (as
      // `schemeMarkup` writes them)
      const markup = paintGrounds(schemed, p, (text, id) =>
        roles && !kept.has(id)
          ? schemeCss(text, roles, undefined, panels.has(id) ? 'panel' : 'fill', vars?.lookup(id))
          : text,
      )
      const ground =
        roles && background
          ? schemeCss(background, roles, 'background', 'panel', vars?.lookup(null))
          : background
      const row = scheme
        ? schemeRow(
            scheme.toggle,
            schemeRowStyle(p, doc.width, pageHeight(doc, p), scheme, kept, vars),
          )
        : ''
      const finalMarkup = site
        ? semanticTags(drawn.pages[i]!, markup, {
            lang: language.lang,
            labels: semanticLabels,
            viewport: doc.height,
            title: siteTitle,
            pageName: (id) => doc.pages[indexOf.get(id) ?? -1]?.name || siteTitle,
            postIds,
            tagHref,
          })
        : markup
      if (site) css[i] += semanticTagsCss(flowing(p))
      files.set(
        pageFiles[i],
        pageHtml({
          title: title(i),
          ...language,
          ...(site
            ? {
                meta: siteHeadTags(
                  site,
                  title(i),
                  sitePictures,
                  pageFiles[i],
                  p.role === 'article' && !p.generated ? p.post : undefined,
                ),
              }
            : {}),
          fonts: withFonts,
          css: roles
            ? schemeCss(css[i]!, roles) +
              vars!.css() +
              (kind === 'app' && (exact || !p.autoLayout) ? 'body{flex-wrap:wrap}' : '')
            : css[i]!,
          background: ground,
          // a video's scenes export as a design's pages (docs/spec/video.md, 1)
          mode: kind === 'video' ? 'design' : kind,
          width: doc.width,
          height: pageHeight(doc, p),
          markup: formMarkup(finalMarkup, p, site?.form),
          timeline: timelines[i],
          ...(arrivals[i]!.size ? { arrivals: [...arrivals[i]!] } : {}),
          ...(kind === 'site' ? { reveal: revealPlan(p, timelines[i], doc.width) } : {}),
          pause,
          // the document's motion policy (docs/spec/motion.md, 9.27)
          ...(doc.motion?.policy ? { policy: doc.motion.policy } : {}),
          ...(flow || (!exact && (kind === 'site' || kind === 'app') && p.autoLayout)
            ? { responsive: true }
            : {}),
          ...(scheme ? { scheme: { ...scheme, toggle: row } } : {}),
        }),
      )
    })
    if (kind === 'app')
      files.set(
        'index.html',
        appOverviewHtml({
          title: doc.name,
          ...language,
          fonts: false,
          css: '',
          width: doc.width,
          screens: doc.pages.map((p, i) => ({
            file: pageFiles[i],
            name: p.name ?? `Screen ${i + 1}`,
            height: pageHeight(doc, p),
          })),
        }),
      )
  }

  if (withFonts) {
    files.set('fonts/fonts.css', `${embeddedFontCss(embedded.fonts, (f) => f.path)}\n`)
    for (const f of embedded.fonts) files.set(`fonts/${f.path}`, f.bytes)
    for (const l of embedded.licenses) files.set(`fonts/${l.path}`, l.bytes)
  }
  files.set('tokens.css', tokensCss(doc, colors, fonts))
  files.set(
    'README.md',
    buildReadme({
      doc,
      kind,
      pageFiles,
      colors,
      fonts,
      missingFonts: embedded.missing,
      assets: [...assets.keys()],
    }),
  )
  for (const [path, bytes] of assets) files.set(path, bytes)
  return files
}

/** what `inlineBlobImages` returned: a later step of the same export takes it as it is */
const inlined = new WeakSet<ArtboardDocument>()

/**
 * The document an export writes: blob: pictures and clips (just added, not yet saved) become
 * data URLs, and no picture keeps its camera data (docs/spec/office-hidden-data.md)
 */
export async function inlineBlobImages(doc: ArtboardDocument): Promise<ArtboardDocument> {
  if (inlined.has(doc)) return doc
  const out = structuredClone(doc)
  const jobs: Promise<void>[] = []
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'group') visit(el.children)
      const inline = (src: string, set: (url: string) => void) =>
        jobs.push(
          fetch(src)
            .then((r) => r.blob())
            .then(blobToDataUrl)
            .then(set)
            .catch(() => undefined),
        )
      if (el.type === 'image' && el.src.startsWith('blob:')) inline(el.src, (url) => (el.src = url))
      if (el.type === 'media') {
        if (el.src.startsWith('blob:')) inline(el.src, (url) => (el.src = url))
        if (el.poster?.startsWith('blob:')) inline(el.poster, (url) => (el.poster = url))
      }
    }
  }
  for (const p of out.pages) visit(p.elements)
  await Promise.all(jobs)
  await (await import('../picture-metadata')).stripPictures(out)
  inlined.add(out)
  return out
}

interface HtmlExportOptions {
  /** websites/apps default to a folder; designs/slides to one HTML file */
  format?: 'folder' | 'single'
  /** hears the families the export does not carry (docs/spec/fonts.md, Exports) */
  onMissingFonts?: (families: string[]) => void
  /** the interface language (a BCP 47 tag), when the text cannot tell its own */
  uiLang?: string
  /** websites laid out by CSS (docs/spec/responsive-web.md; a prototype, off by default) */
  responsive?: boolean
  /** "Exact layout": pages with auto layout export fixed too (docs/spec/auto-layout.md) */
  exact?: boolean
  /**
   * a website's or app's two colour schemes (docs/spec/editors.md, Light and dark colours);
   * absent: the document's own, else one scheme as designed
   */
  scheme?: ColorScheme
  /** how much of each font goes in (docs/spec/font-embedding.md, 7); default Used slices */
  fontScope?: FontEmbedScope
}

/** a website as its HTML export and Present show it: with the standard pages that are on
 * (docs/spec/editors/website-app.md, Standard pages) */
export function exportedSite(doc: ArtboardDocument, uiLang = 'en'): Promise<ArtboardDocument> {
  return standardExportDoc(doc, doc.site?.lang ?? documentLanguage(documentText(doc), uiLang).lang)
}

/**
 * Every file of the HTML export, ready to write: charts drawn, new pictures inlined, the
 * fonts the pages use carried. The zip (`exportHtml`) and Present for websites and apps
 * (`./present`) are made from it.
 */
export async function exportHtmlFiles(
  doc: ArtboardDocument,
  kind = resolveKind(doc),
  { onMissingFonts, uiLang, responsive, exact, scheme, fontScope }: HtmlExportOptions = {},
): Promise<Map<string, string | Uint8Array>> {
  if (doc.pages.some((page) => hasChart(page.elements))) await loadChartRenderer()
  // calculated results carry their formulas (render.ts); the evaluator loads only for them
  if (hasResults(doc)) await loadCalc()
  // a light field plays through a runtime of its own; its text loads only for one
  // (docs/spec/editors/design-objects.md, Light fields)
  if (hasLightField(doc)) await loadLightFieldRuntime()
  // trusted code runs in the pages (docs/spec/code-layer.md, 7)
  const code = await codeToRun(doc)
  const own = await inlineBlobImages(doc)
  // a website's or app's hovers never make a text less readable (docs/spec/motion.md, 9.32)
  const ready =
    kind === 'site' || kind === 'app'
      ? { ...own, pages: own.pages.map((p) => hoverReadable(p)) }
      : own
  // a canvas fly-through's decorations draw text too: their fonts go with the pages' (fly-through.md, 10.4)
  const embedded = await collectFonts([...ready.pages, ...decorationPages(ready)], fontScope)
  onMissingFonts?.(embedded.missing)
  // the pause toggle speaks the document's language; only motion that never ends needs it
  // (docs/spec/motion.md, 1.5)
  const long = ready.pages.some((p) =>
    endlessMotion(boundLoops(buildTimeline(p, pageContext(ready, p)))),
  )
  const lang =
    kind === 'site' && ready.site?.lang
      ? documentLanguage('', ready.site.lang).lang
      : documentLanguage(documentText(ready), uiLang ?? 'en').lang
  const pause = long ? await textIn(lang, 'Pause') : undefined
  // the menu button of any page laid out by CSS (an auto-layout site or app, the prototype)
  const css =
    (kind === 'site' || kind === 'app') &&
    (responsive || (!exact && ready.pages.some((p) => p.autoLayout)))
  const menu = css ? await textIn(lang, 'Menu|site navigation') : undefined
  const flow = responsive && kind === 'site' ? { menu: menu! } : undefined
  // websites and apps carry both colour schemes
  const both = kind === 'site' || kind === 'app' ? (scheme ?? ready.colorScheme) : undefined
  const schemes = both
    ? schemeExport(both, await textIn(lang, 'Switch between light and dark'))
    : undefined
  // a deck's or a video's fly-through: each slide's or scene's still behind it (fly-through.md, 5)
  const stills = ready.flyThrough
    ? await (await import('../../fly-through/site/export')).flyThroughStillsFor(ready, kind)
    : undefined
  const labels =
    kind === 'site'
      ? await Promise.all([
          textIn(lang, 'Skip to content'),
          textIn(lang, 'Main|website export navigation'),
          textIn(lang, 'Footer'),
        ]).then(([skip, main, footer]) => ({ skip, main, footer }))
      : undefined
  return inSlices(
    htmlFilesSteps(
      ready,
      kind,
      embedded,
      uiLang,
      pause,
      flow,
      exact,
      menu,
      schemes,
      stills,
      labels,
      code,
    ),
  )
}

/** a slide's fly-through shot with its still written as a file of the export (an SVG stays inline) */
function stillShot(
  shot: FlyThroughShot | undefined,
  n: number,
  files: Map<string, string | Uint8Array>,
): FlyThroughShot | undefined {
  const ext = shot?.still && /^data:image\/(png|jpeg|webp);/i.exec(shot.still)?.[1]
  if (!shot || !ext) return shot
  const path = `assets/fly-through-${n + 1}.${ext === 'jpeg' ? 'jpg' : ext}`
  files.set(path, dataUrlBytes(shot.still!))
  return { ...shot, still: path }
}

/** the export with its fly-through's data and runtime (a deck or website page with a fly-through) */
async function withFlyThroughRuntime(
  files: Map<string, string | Uint8Array>,
  doc: ArtboardDocument,
  kind: DocKind,
  single: boolean,
): Promise<Map<string, string | Uint8Array>> {
  if (!doc.flyThrough && !doc.pages.some((p) => p.flyThrough)) return files
  const { withFlyThrough } = await import('../../fly-through/site/export')
  const { flyThroughScript } = await import('../../fly-through/site/asset')
  return withFlyThrough(files, doc, kind, single, htmlPageFiles(doc, kind), flyThroughScript)
}

/**
 * The export's pages as Present plays them (editors/website-app.md): with the fly-through's data
 * and runtime and the live 3D models, as the folder has them
 */
export async function playedHtmlFiles(
  doc: ArtboardDocument,
  kind: DocKind,
  options: HtmlExportOptions = {},
): Promise<Map<string, string | Uint8Array>> {
  const files = await withLiveModels(await exportHtmlFiles(doc, kind, options), doc)
  return withFlyThroughRuntime(files, doc, kind, false)
}

/**
 * The HTML export as a website folder or one self-contained file. `onMissingFonts`
 * hears the families it does not carry (docs/spec/fonts.md, Exports), for the export notice.
 */
export async function exportHtml(
  doc: ArtboardDocument,
  kind = resolveKind(doc),
  options: HtmlExportOptions = {},
): Promise<Blob> {
  if ((options.format ?? (kind === 'site' || kind === 'app' ? 'folder' : 'single')) === 'single') {
    doc = await inlineBlobImages(await siteAsExported(doc, kind, options.uiLang))
    const files = await exportHtmlFiles(doc, kind, options)
    const { singleHtmlFile } = await import('./present')
    const html = singleHtmlFile(await withLiveModels(files, doc), htmlPageFiles(doc, kind))
    const page = (
      await withFlyThroughRuntime(
        await withVideoClips(new Map([['index.html', html]]), doc, true),
        doc,
        kind,
        true,
      )
    ).get('index.html') as string
    return new Blob([page], { type: 'text/html' })
  }
  return zipFiles(nestedPages(await htmlFolder(doc, kind, options)))
}

/** the zip's pages in folders (blog/<post>/index.html) reach the folder's files from there */
function nestedPages(files: Map<string, string | Uint8Array>): Map<string, string | Uint8Array> {
  const out = new Map(files)
  for (const [path, contents] of files) {
    const depth = path.split('/').length - 1
    if (depth && path.endsWith('.html') && typeof contents === 'string')
      out.set(path, nestedPageHtml(contents, '../'.repeat(depth)))
  }
  return out
}

/**
 * a website as its export writes it: with the standard pages that are on (`standard`;
 * the Astro project makes its own) and its link preview, its first page's top unless it has
 * a share picture of its own
 */
const siteAsExported = async (
  doc: ArtboardDocument,
  kind: DocKind,
  uiLang?: string,
  standard = true,
) =>
  kind === 'site'
    ? (await import('../../site/share')).withShareImage(
        standard ? await exportedSite(doc, uiLang) : doc,
      )
    : doc

/**
 * The website folder's files, as its zip holds them: pages, CSS and scripts as files, the
 * fly-through runtime, live 3D models and fonts. The Astro project (./astro) re-packages them.
 */
export async function htmlFolder(
  doc: ArtboardDocument,
  kind = resolveKind(doc),
  options: HtmlExportOptions = {},
  /** with the standard pages that are on (the Astro project writes its own) */
  standard = true,
): Promise<Map<string, string | Uint8Array>> {
  // the later steps (fly-through, live models) write from the document too
  doc = await inlineBlobImages(await siteAsExported(doc, kind, options.uiLang, standard))
  const files = await exportHtmlFiles(doc, kind, options)
  return withFlyThroughRuntime(
    folderHtmlFiles(await withVideoClips(await withLiveModels(files, doc), doc, false)),
    doc,
    kind,
    false,
  )
}

export async function zipFiles(files: Map<string, string | Uint8Array>): Promise<Blob> {
  const entries: Record<string, Uint8Array> = {}
  for (const [path, data] of files) entries[path] = typeof data === 'string' ? strToU8(data) : data
  return (await import('../glad-package')).zipOffPage(entries)
}

/**
 * The folder's interactive 3D models turn (docs/spec/scene3d-embed.md, Live 3D on exported
 * websites); the viewer and its exporter load only when there is one.
 */
async function withLiveModels(
  files: Map<string, string | Uint8Array>,
  doc: ArtboardDocument,
): Promise<Map<string, string | Uint8Array>> {
  const { interactiveModels, withModelViewer } = await import('../../model3d/site/export')
  if (!interactiveModels(doc).length) return files
  const { viewerScript } = await import('../../model3d/site/asset')
  return withModelViewer(files, doc, {
    script: await viewerScript(),
    label: (lang) => textIn(lang, '3D model'),
  })
}

/**
 * A video's moving 3D models play live on its pages (docs/spec/video.md, 12): the viewer's
 * script and the GLBs as files of the folder, or inlined into the single file. The clips'
 * code and the viewer load only when the video has a 3D model.
 */
async function withVideoClips(
  files: Map<string, string | Uint8Array>,
  doc: ArtboardDocument,
  single: boolean,
): Promise<Map<string, string | Uint8Array>> {
  if (doc.kind !== 'video') return files
  let any = false
  for (const page of doc.pages) forEachElement(page, (el) => void (any ||= el.type === 'model3d'))
  if (!any) return files
  const { glbFiles, movingClips, withModelClips } = await import('../../model3d/site/clips')
  const clips = movingClips(doc).flat()
  if (!clips.length) return files
  const { viewerScript } = await import('../../model3d/site/asset')
  const script = await viewerScript()
  const glbs = single ? null : glbFiles(clips, 'assets')
  const out = new Map(files)
  let used = false
  for (const [path, html] of files) {
    if (!path.endsWith('.html') || typeof html !== 'string') continue
    const live = withModelClips(html, clips, {
      src: (el) => (glbs ? glbs.src(el) : el.src),
      // in a deck the clock starts with the scene
      delay: (clip) => clip.clock,
      script: single ? { inline: script } : { src: 'js/model-viewer.js' },
    })
    if (!live) continue
    out.set(path, live)
    used = true
  }
  if (used && glbs) {
    for (const [path, bytes] of glbs.files) out.set(path, bytes)
    out.set('js/model-viewer.js', script)
  }
  return out
}

/** External styles and scripts for the downloadable website folder. */
export function folderHtmlFiles(
  source: Map<string, string | Uint8Array>,
): Map<string, string | Uint8Array> {
  const files = new Map(source)
  const common = new Set<string>()
  const scripts: string[] = []
  const stylesheets = new Set(['site'])
  const cssUrls = (css: string) =>
    css.replace(/url\((["']?)(assets\/[^)'"\s]+)\1\)/g, 'url($1../$2$1)')
  for (const [path, value] of source) {
    if (!path.endsWith('.html') || typeof value !== 'string') continue
    const doc = new DOMParser().parseFromString(trustedHtml(value), 'text/html')
    const styles = [...doc.querySelectorAll('style')]
    common.add(cssUrls(styles.shift()?.textContent ?? ''))
    const stem = path.slice(0, -'.html'.length).replaceAll('/', '-')
    const css = `css/${uniqueSlug(stem, stylesheets)}.css`
    files.set(css, styles.map((style) => cssUrls(style.textContent ?? '')).join('\n'))
    for (const style of doc.querySelectorAll('style')) style.remove()
    for (const href of ['css/site.css', css]) {
      const link = doc.createElement('link')
      link.rel = 'stylesheet'
      link.href = href
      doc.head.appendChild(link)
    }
    // each inline script becomes a marker and then, as text, a reference to js/site.js:
    // a script element's src and text are Trusted Types sinks even in this inert page
    // (the marker carries a random part, so no text from the document can stand for one)
    const refs: string[] = []
    const mark = `glad-script-${crypto.randomUUID()}-`
    for (const script of doc.querySelectorAll('script:not([src])')) {
      const text = script.textContent ?? ''
      let index = scripts.indexOf(text)
      if (index < 0) index = scripts.push(text) - 1
      const attrs = [...script.attributes]
        .map((a) => ` ${a.name}="${escapeMarkup(a.value)}"`)
        .join('')
      script.replaceWith(doc.createComment(`${mark}${refs.length}`))
      refs.push(`<script${attrs} src="js/site.js" data-script="${index}"></script>`)
    }
    const html = doc.documentElement.outerHTML.replace(
      new RegExp(`<!--${mark}(\\d+)-->`, 'g'),
      (_, i: string) => refs[Number(i)]!,
    )
    files.set(path, `<!doctype html>\n${html}`)
  }
  files.set('css/site.css', [...common].join('\n'))
  files.set(
    'js/site.js',
    `switch(document.currentScript.dataset.script){\n${scripts.map((script, i) => `case '${i}':(function(){\n${script}\n})();break;`).join('\n')}\n}`,
  )
  return files
}

/** In the zip, a nested page resolves links and assets from its own folder. */
function nestedPageHtml(html: string, parent: string): string {
  const doc = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
  const fromHere = (url: string) => {
    const value = url.trimStart()
    return !value || /^(?:[#/]|[a-z][a-z0-9+.-]*:)/i.test(value)
      ? url
      : `${url.slice(0, url.length - value.length)}${parent}${value}`
  }
  const cssUrls = (css: string) =>
    css.replace(
      /(url\(\s*)(["']?)(.*?)\2(\s*\))/gi,
      (_, open, quote, url, close) => `${open}${quote}${fromHere(url)}${quote}${close}`,
    )
  const attrs = ['href', 'src', 'poster', 'data-src', 'data-href', 'data-model3d-src']
  for (const attr of attrs)
    for (const el of doc.querySelectorAll(`[${attr}]`)) {
      if (attr !== 'src' || el.localName !== 'script')
        el.setAttribute(attr, fromHere(el.getAttribute(attr)!))
    }
  // A URL can contain commas (including a data URL). The trailing commas or the comma
  // after its descriptor separate candidates.
  for (const el of doc.querySelectorAll('[srcset]'))
    el.setAttribute(
      'srcset',
      el
        .getAttribute('srcset')!
        .replace(
          /([^\s,]\S*?)(?:(,+)(?=\s|$)|(?=\s|$)(\s+[^,]*)?)/g,
          (_, url: string, commas?: string, descriptor?: string) =>
            fromHere(url) + (commas ?? descriptor ?? ''),
        ),
    )
  for (const el of doc.querySelectorAll('[style]'))
    el.setAttribute('style', cssUrls(el.getAttribute('style')!))
  for (const style of doc.querySelectorAll('style'))
    style.textContent = cssUrls(style.textContent ?? '')

  const canonical = doc.head.querySelector('link[rel="canonical"][href]')
  if (canonical)
    canonical.setAttribute('href', canonical.getAttribute('href')!.replace(/\/index\.html$/, '/'))
  const ogUrl = doc.head.querySelector('meta[property="og:url"][content]')
  if (ogUrl)
    ogUrl.setAttribute('content', ogUrl.getAttribute('content')!.replace(/\/index\.html$/, '/'))
  const share = doc.head.querySelector('meta[property="og:image"][content]')
  if (share) share.setAttribute('content', fromHere(share.getAttribute('content')!))

  // Serialize script changes as text to keep them out of the DOM's Trusted Types sinks.
  const refs: string[] = []
  const mark = `glad-path-${crypto.randomUUID()}-`
  const replaceScript = (script: Element, markup: string) => {
    script.replaceWith(doc.createComment(`${mark}${refs.length}`))
    refs.push(markup)
  }
  for (const script of doc.querySelectorAll('script[src]')) {
    const ref = script.getAttribute('src')!
    const url = fromHere(ref)
    if (url !== ref)
      replaceScript(
        script,
        script.outerHTML.replace(/\ssrc="[^"]*"/, () => ` src="${escapeMarkup(url)}"`),
      )
  }
  const flyThrough = doc.querySelector('script#gladoffice-fly-through')
  if (flyThrough) {
    const data = JSON.parse(flyThrough.textContent!) as { stills?: string[] }
    if (data.stills) {
      data.stills = data.stills.map(fromHere)
      const json = JSON.stringify(data).replace(/</g, '\\u003c')
      replaceScript(
        flyThrough,
        flyThrough.outerHTML.replace(/>[\s\S]*<\/script>$/, () => `>${json}</script>`),
      )
    }
  }
  const out = doc.documentElement.outerHTML.replace(
    new RegExp(`<!--${mark}(\\d+)-->`, 'g'),
    (_, i: string) => refs[Number(i)]!,
  )
  return `<!doctype html>\n${out}`
}
