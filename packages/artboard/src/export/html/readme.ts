// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { tableTexts } from '../../utils/table'
import type { ArtboardDocument, CanvasElement, DocKind } from '../../types'
import { pageHeight } from '../../utils/pages'
import { effectsOf } from '../../animation/effects'
import { hasAutoLayout } from '../../components/responsive/ops'

const KIND_LABEL: Record<DocKind, string> = {
  deck: 'a presentation (one self-playing HTML file)',
  site: 'a multi-page website (one HTML file per page)',
  app: 'a clickable app prototype (one HTML file per screen)',
  design: 'static pages (one HTML file per page)',
  video: 'static pages (one HTML file per scene)',
}

interface ReadmeInput {
  doc: ArtboardDocument
  kind: DocKind
  /** file of each page, in page order */
  pageFiles: string[]
  colors: string[]
  fonts: { family: string; weights: number[] }[]
  /** the families the export does not carry */
  missingFonts?: string[]
  assets: string[]
  /** exported at its exact size: auto layout does not reflow */
  exact?: boolean
}

/**
 * Text from the document, written into Markdown: its markup characters as entities, so a
 * name or text holding HTML stays text where the README is shown as Markdown (a code host
 * passes HTML in Markdown through)
 */
const md = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function texts(els: CanvasElement[], out: string[] = []): string[] {
  for (const el of els) {
    if (el.hidden) continue
    if (el.type === 'text' && el.text.trim()) out.push(el.text.replace(/\s+/g, ' ').trim())
    if (el.type === 'group') texts(el.children, out)
    if (el.type === 'table') texts(tableTexts(el), out)
  }
  return out
}

function walk(els: CanvasElement[], fn: (el: CanvasElement) => void) {
  for (const el of els) {
    if (el.hidden) continue
    fn(el)
    if (el.type === 'group') walk(el.children, fn)
  }
}

/** README.md: what the export is, its files, pages, links, design tokens and notes for whoever rebuilds it */
export function buildReadme({
  doc,
  kind,
  pageFiles,
  colors,
  fonts,
  missingFonts = [],
  assets,
  exact,
}: ReadmeInput): string {
  const target = new Map(
    doc.pages.map((p, i) => [p.id, kind === 'deck' ? `slide ${i + 1}` : `\`${pageFiles[i]}\``]),
  )
  const lines: string[] = []
  lines.push(`# ${md(doc.name)}`, '')
  lines.push(
    `Exported from [GladOffice](https://gladoffice.com/) as ${KIND_LABEL[kind]}. Open \`index.html\` in a browser.`,
    '',
  )

  lines.push('## Files', '')
  lines.push('| File | Contents |', '| --- | --- |')
  if (kind === 'deck')
    lines.push(
      '| `index.html` | every slide; → / Space / click for next, ← for back, F for full screen |',
    )
  else {
    if (kind === 'app') lines.push('| `index.html` | overview of every screen |')
    for (const [i, p] of doc.pages.entries())
      lines.push(
        `| \`${pageFiles[i]}\` | ${kind === 'app' ? 'screen' : 'page'} ${i + 1}${p.name ? ` · ${md(p.name)}` : ''} |`,
      )
  }
  lines.push('| `tokens.css` | colors and fonts as CSS custom properties |')
  if (assets.length)
    lines.push(`| \`assets/\` | ${assets.length} image${assets.length > 1 ? 's' : ''} |`)
  lines.push('')

  lines.push('## Pages', '')
  doc.pages.forEach((p, i) => {
    const links = new Set<string>()
    const animated: string[] = []
    walk(p.elements, (el) => {
      if (el.link && 'page' in el.link) {
        const destination = target.get(el.link.page)
        if (destination) links.add(destination)
      } else if (el.link && 'url' in el.link) links.add(md(el.link.url))
      for (const a of effectsOf(el))
        animated.push(`${a.effect}${a.trigger === 'click' ? ' (on click)' : ''}`)
    })
    const words = texts(p.elements)
    lines.push(`### Page ${i + 1}${p.name ? ` · ${md(p.name)}` : ''}`, '')
    lines.push(`- Size: ${doc.width} × ${pageHeight(doc, p)} px`)
    if (kind !== 'deck') lines.push(`- File: \`${pageFiles[i]}\``)
    if (links.size) lines.push(`- Links to: ${[...links].join(', ')}`)
    if (p.transition)
      lines.push(`- Transition: ${p.transition.effect}, ${p.transition.duration} ms`)
    if (animated.length) {
      const counts = new Map<string, number>()
      for (const a of animated) counts.set(a, (counts.get(a) ?? 0) + 1)
      const summary = [...counts].map(([a, c]) => (c > 1 ? `${a} ×${c}` : a)).join(', ')
      lines.push(`- Entrance animations: ${summary}`)
    }
    if (words.length)
      lines.push(
        `- Text: ${words
          .slice(0, 6)
          .map((w) => `“${md(w.slice(0, 80))}”`)
          .join(' · ')}${words.length > 6 ? ' …' : ''}`,
      )
    lines.push('')
  })

  lines.push('## Colors', '')
  for (const [i, c] of colors.entries()) lines.push(`- \`${c}\` — \`var(--color-${i + 1})\``)
  lines.push('', '## Fonts', '')
  const missing = new Set(missingFonts)
  for (const [i, f] of fonts.entries())
    lines.push(
      `- ${md(f.family)} — weights ${f.weights.join(', ')} — \`var(--font-${i + 1})\`${missing.has(f.family) ? ' — not in this export: install it, or another font shows' : ''}`,
    )
  lines.push('')

  lines.push('## Notes for developers and AI agents', '')
  lines.push(
    ...(!exact && doc.pages.some(hasAutoLayout)
      ? [
          `- Pages with auto layout reflow to the window's width. Their boxes are flex and grid, sized in design pixels of a ${doc.width}-px-wide page (\`--s\` is one of them).`,
        ]
      : [
          `- This export is a pixel-faithful **visual reference**. Every element is absolutely positioned in design pixels inside a ${doc.width}-px-wide page, and the page is scaled to fit the window.`,
        ]),
    '- To build a real site or app from it, rebuild the layout with semantic HTML (header, nav, main, section, footer), flex/grid and responsive units. Keep the colors and fonts from `tokens.css`, the text from the pages and the images from `assets/`.',
    '- Each element carries `data-name` (its layer name), `data-el-id`, `data-el-type` and the classes `artboard-el artboard-<type>`; linked elements are `<a>` tags pointing at the target page file.',
    "- Entrance animations are plain CSS keyframes (`artboard-fade`, `artboard-fly-up`, …) started by the page's script (`js/` in a website, inline in a single file).",
    '',
  )
  return lines.join('\n')
}
