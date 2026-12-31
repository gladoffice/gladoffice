// SPDX-License-Identifier: Apache-2.0
// Mermaid and WaveDrom diagrams, drawn in a browser page: the Code & Text preview and
// Word export, and the CLI's headless Chrome. Mermaid needs a live DOM to measure text,
// so it renders in the page (loaded on the first diagram, strict security level, plain
// SVG labels); WaveDrom draws from its JSON5 source, parsed as data and never run.
// Every drawing is sanitised. Diagrams are document content: they keep their own
// default palette in both themes.
import { cleanLibraryHtml, htmlPolicy } from '@gladoffice/platform/trusted-types'
import DOMPurify, { type Config } from 'dompurify'
import type { NewImage } from '@gladoffice/docx-engine'
import type { DiagramBlock, DiagramRenderer } from './diagrams-core'
import { toBase64 } from '@gladoffice/platform/base64'
import { cssLoads } from '@gladoffice/platform/css-loads'

export * from './diagrams-core'

type DrawSource = (source: string) => Promise<string>

let mermaid: Promise<DrawSource> | undefined
let wavedrom: Promise<DrawSource> | undefined
let next = 0

/** WaveDrom's renderer and a JSON5 parser, loaded once: the source is data, never code. */
function loadWaveDrom(): Promise<DrawSource> {
  wavedrom ??= Promise.all([
    import('wavedrom/render-any'),
    import('wavedrom/skins/default.js'),
    import('onml/stringify.js'),
    import('json5'),
  ]).then(([render, skin, onml, json5]) => {
    const renderAny = render.default
    const waveSkin = skin.default
    const stringify = onml.default
    const JSON5 = json5.default
    return async (source: string) => {
      const parsed = JSON5.parse(source)
      if (!parsed || typeof parsed !== 'object') throw new Error('Not a WaveDrom diagram')
      const drawing = renderAny(0, parsed, waveSkin)
      if (drawing[0] !== 'svg') throw new Error('Not a WaveDrom diagram')
      return stringify(drawing)
    }
  })
  return wavedrom
}

/** Mermaid itself, loaded and configured once. */
function loadMermaid(): Promise<DrawSource> {
  mermaid ??= import('mermaid').then(({ default: api }) => {
    // it writes its labels' markup into the page while it draws
    cleanLibraryHtml((html) => DOMPurify.sanitize(html))
    api.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'default',
      htmlLabels: false,
      flowchart: { htmlLabels: false },
    })
    return async (source: string) => (await api.render(`gladoffice-diagram-${++next}`, source)).svg
  })
  return mermaid
}

/** A Mermaid source that would load something while it draws: refused, never drawn. */
export class RemoteDiagramError extends Error {
  constructor() {
    super('The diagram loads content from another site.')
    this.name = 'RemoteDiagramError'
  }
}

// where a Mermaid source holds CSS: style lines, and the config of an init directive or
// front matter (themeCSS, fontFamily…)
const CSS_PARTS =
  /(?:^|;)[ \t]*(?:style|classDef|linkStyle)\b.*$|%%\{[\s\S]*?\}%%|^---\r?\n[\s\S]*?\n---/gim

// a node's metadata, whose quoted strings may hold a brace
const NODE_METADATA = /@\{(?:"[^"]*"|[^"}])*/g
// a sequence diagram's `properties A: {"icon": …}` becomes an image, except Mermaid's own `@name`
// icons; the JSON may hide the key behind an escape, markup or an entity Mermaid takes out first
const REMOTE_ICON = /\bproperties\s[^:]*:[^\n]*?\{[^\n]*(?:[\\<&]|"icon"\s*:\s*"(?!\s*@))/i

/**
 * Mermaid draws on the app's own page, before any sanitising, and fetches an image node's
 * `img` there; its styles, `classDef`s and `themeCSS` become CSS on that page. Quotes in
 * those parts are read as plain text, so a `url(` inside a JSON or YAML string counts too,
 * and a node's metadata with an escape is refused (YAML could spell `img` with one). Node
 * names such as `src(…)` are not CSS and stay drawable.
 */
const loadsWhileDrawn = (source: string) =>
  (source.match(NODE_METADATA) ?? []).some((data) => /img|\\/i.test(data)) ||
  REMOTE_ICON.test(source) ||
  (source.match(CSS_PARTS) ?? []).some((part) => cssLoads(part.replace(/["'`]/g, ' ')))

/** The diagram's SVG, unsanitised (callers sanitise every drawing with `sanitizeSvg`). */
export async function drawDiagram({ lang, source }: DiagramBlock): Promise<string> {
  if (lang === 'wavedrom') return (await loadWaveDrom())(source)
  if (loadsWhileDrawn(source)) throw new RemoteDiagramError()
  return (await loadMermaid())(source)
}

let purifier: ReturnType<typeof DOMPurify> | undefined

/**
 * Sanitise a drawing. WaveDrom draws its waves as `<use>` of its own `<defs>`, so `use`
 * stays, but only pointing inside the drawing (`#id`): never at another file.
 */
export function sanitizeSvg(svg: string): string {
  if (!purifier) {
    // an instance of its own: the hook must not reach other DOMPurify users in the page
    purifier = DOMPurify(window)
    purifier.addHook('afterSanitizeAttributes', (node) => {
      if (node.nodeName.toLowerCase() !== 'use') return
      for (const name of ['href', 'xlink:href'])
        if (!(node.getAttribute(name) ?? '#').startsWith('#')) node.removeAttribute(name)
    })
  }
  return purifier.sanitize(svg, {
    // our one policy, not a second 'dompurify' policy beside the shared instance's
    TRUSTED_TYPES_POLICY: htmlPolicy() as Config['TRUSTED_TYPES_POLICY'],
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: ['use'],
  })
}

/** Word page content width in CSS pixels (A4 or Letter less 2.5 cm margins, rounded down). */
export const DIAGRAM_MAX_WIDTH_PX = 620
/** The PNG has twice the picture's pixels, at most this many on a side. */
const MAX_CANVAS_SIDE = 4096

/**
 * A drawn diagram as a Word picture: its viewBox decides the size (at most the page
 * width), the PNG is drawn at twice that, and the SVG goes beside it for Word 2016 and
 * later. Null when it cannot be drawn (no viewBox, an image the browser will not
 * decode or a canvas it will not read back): the caller keeps the source.
 */
export async function diagramImage(
  svg: string,
  maxWidthPx = DIAGRAM_MAX_WIDTH_PX,
): Promise<NewImage | null> {
  const box =
    /<svg\b[^>]*?\bviewBox\s*=\s*["']\s*-?[\d.]+[\s,]+-?[\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/.exec(
      svg,
    )
  const width = Number(box?.[1])
  const height = Number(box?.[2])
  if (!(width > 0 && height > 0)) return null
  // Mermaid writes width="100%": an image would decode at the 300×150 default
  const sized = svg.replace(/<svg\b[^>]*>/, (tag) =>
    tag
      .replace(/\s(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/g, '')
      .replace(/^<svg\b/, `<svg width="${width}" height="${height}"`),
  )
  const widthPx = Math.max(1, Math.min(Math.round(width), maxWidthPx))
  const heightPx = Math.max(1, Math.round((height * widthPx) / width))
  const fit = Math.min(1, MAX_CANVAS_SIDE / (2 * Math.max(widthPx, heightPx)))
  const url = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(2 * widthPx * fit))
    canvas.height = Math.max(1, Math.round(2 * heightPx * fit))
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const png = canvas.toDataURL('image/png').split(',')[1]
    if (!png) return null
    return {
      base64: png,
      mime: 'image/png',
      svgBase64: toBase64(new TextEncoder().encode(sized)),
      widthPx,
      heightPx,
    }
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Draw, sanitise and picture a diagram; null when it does not parse or draw. */
export const renderDiagramImage: DiagramRenderer = async (block) => {
  try {
    return await diagramImage(sanitizeSvg(await drawDiagram(block)))
  } catch {
    return null
  }
}
