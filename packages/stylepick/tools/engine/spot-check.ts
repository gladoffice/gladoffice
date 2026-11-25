// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/engine/spot-check.ts — the apply engine's spot-check sheet (docs/spec/stylepick.md
 * 5.8.13, step 3): five templates (a deck, a site, a poster, a card, a document), each as
 * designed and in the 20 styles templates name most, first page, drawn with the artboard's SVG
 * export. Written to packages/stylepick/review/spot-check.html (not committed); template
 * pictures load from packages/templates/assets/img and fonts from packages/fonts/hosted.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ArtboardDocument, DocKind } from '@gladoffice/artboard/model'
import { resolveStyle, restyle } from '../../src/engine/resolve'
import { ROOT, readJson } from '../lib/data'

const TEMPLATES = join(ROOT, '../templates/templates')
const ASSETS = join(ROOT, '../templates/assets/img')
const FONTS = join(ROOT, '../fonts/hosted')
const SAMPLES: [string, DocKind, string][] = [
  ['Deck', 'deck', 'presentation-abuja-bird-sketch-trip-g8101'],
  ['Site', 'site', 'website-after-hours-supper-g6518'],
  ['Poster', 'design', 'busan-ocean-film-astra150'],
  ['Card', 'design', 'card-aikawa-indigo-wrap-g5022'],
  ['Document', 'design', 'doc-bandung-location-folio-g4167'],
]

/** The catalogue styles templates name most, ties by id (their own vocabulary ids aside). */
function mostUsed(n: number): string[] {
  const catalogue = new Set(Object.keys(readJson<Record<string, unknown>>('data/defaults.json')))
  const count = new Map<string, number>()
  for (const f of readdirSync(TEMPLATES).filter((f) => f.endsWith('.json')))
    for (const s of (JSON.parse(readFileSync(join(TEMPLATES, f), 'utf8')) as { styles?: string[] })
      .styles ?? [])
      if (catalogue.has(s)) count.set(s, (count.get(s) ?? 0) + 1)
  return [...count]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([s]) => s)
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** @font-face rules for the hosted families the sheet uses, from their own faces.json. */
function fontFaces(html: string): string {
  const hosted = readJson<{ families: Record<string, { slug: string }> }>(
    '../fonts/hosted/manifest.json',
  ).families
  const used = new Set([...html.matchAll(/font-family="(?:'|&#39;)?([^',"&]+)/g)].map((m) => m[1]!.trim()))
  return [...used]
    .filter((family) => hosted[family])
    .flatMap((family) => {
      const slug = hosted[family]!.slug
      const { ranges, faces } = JSON.parse(
        readFileSync(join(FONTS, slug, 'faces.json'), 'utf8'),
      ) as {
        ranges: string[]
        faces: { weight: [number, number]; file: string; r?: number }[]
      }
      return faces.map(
        ({ weight: [lo, hi], file, r }) =>
          `@font-face{font-family:${JSON.stringify(family)};font-weight:${lo === hi ? lo : `${lo} ${hi}`};src:url("file://${FONTS}/${slug}/${file}") format("woff2");${r === undefined ? '' : `unicode-range:${ranges[r]};`}}`,
      )
    })
    .join('\n')
}

if (import.meta.main) {
  // the SVG export needs no DOM; tools may reach into artboard (the engine never does). Loaded
  // by a computed path so this package's typecheck stays out of artboard's DOM code.
  const svgModule = '../../../artboard/src/export/svg'
  const { pageToSvg } = (await import(svgModule)) as {
    pageToSvg: (doc: ArtboardDocument, page: number) => string
  }
  const cell = (doc: ArtboardDocument, label: string) => {
    const svg = pageToSvg(doc, 0).replace(/(href=")asset:/g, `$1file://${ASSETS}/`)
    return `<figure><div class="page">${svg}</div><figcaption>${esc(label)}</figcaption></figure>`
  }
  const styles = mostUsed(20)
  const sections = SAMPLES.map(([title, kind, id]) => {
    const t = JSON.parse(readFileSync(join(TEMPLATES, `${id}.json`), 'utf8'))
    const doc = {
      schema: 6,
      id,
      name: t.name,
      width: t.width,
      height: t.height,
      pages: t.pages,
      kind,
      createdAt: 0,
      updatedAt: 0,
    } as ArtboardDocument
    const cells = [
      cell(doc, 'As designed'),
      ...styles.map((s) => cell(restyle(doc, resolveStyle(s)).doc, s)),
    ]
    return `<section id="${kind}-${title.toLowerCase()}"><h2>${title} · ${esc(id)}</h2><div class="grid">${cells.join('')}</div></section>`
  })
  mkdirSync(join(ROOT, 'review'), { recursive: true })
  const body = sections.join('')
  writeFileSync(
    join(ROOT, 'review/spot-check.html'),
    `<!doctype html><meta charset="utf-8"><title>Apply engine spot check</title><style>body{font:13px system-ui;margin:16px;background:#f4f4f2}section{margin-bottom:32px}.grid{display:grid;grid-template-columns:repeat(7,1fr);gap:10px}figure{margin:0}.page{aspect-ratio:3/4;overflow:hidden;background:#fff;box-shadow:0 1px 3px #0003}.page svg{width:100%;height:auto;display:block}figcaption{margin-top:4px}</style>${body}<style>${fontFaces(body)}</style>`,
  )
  console.log(`wrote review/spot-check.html: ${SAMPLES.length} templates × ${styles.length + 1}`)
}
