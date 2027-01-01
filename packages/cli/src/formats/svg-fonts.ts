// SPDX-License-Identifier: Apache-2.0
/**
 * The fonts of an SVG drawing's text in the CLI's exports (docs/spec/svg-editor.md, Samples,
 * (f)): the GladOffice fonts the text layers name (and the script fallbacks their text
 * needs), from the hosted fonts folder, as the export's own font code takes them: font
 * files for the PDF's outlines (`textOutlines`) and data-URL @font-face rules for the
 * frames of a video, GIF or frame sequence.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EmbeddedFont } from '@gladoffice/artboard/export-fonts'
import type { HostedFaces, HostedFamily } from '@gladoffice/fonts/hosted'
import type { Project, TextNode } from '@gladoffice/svg/model/types'
import type { optimizedSvg } from '@gladoffice/svg/io/svg-optimize'
import { hostedFontsDir } from '../resources'
import { CliError, EXIT } from '../result'
import { codePoints, hostedFaceRules, parseRanges } from './design-fonts'

const textLayers = (project: Project): TextNode[] =>
  Object.values(project.nodes).filter((node): node is TextNode => node.type === 'text')

const firstFamily = (stack: string) =>
  (stack.split(',')[0] ?? '').trim().replace(/^(['"])(.*)\1$/, '$2')

/** The families the text layers draw in, fallbacks for their scripts included. */
async function familiesOf(nodes: TextNode[]): Promise<string[]> {
  const { fallbackRuns } = await import('@gladoffice/fonts/fallback')
  const families = new Set<string>()
  for (const node of nodes)
    for (const run of fallbackRuns(firstFamily(node.fontFamily), node.text))
      families.add(run.family)
  return [...families]
}

/** The text's GladOffice font files, only the slices its characters need. */
export function fontFiles(dir: string, families: string[], chars: Set<number>): EmbeddedFont[] {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as {
    families: Record<string, HostedFamily>
  }
  const files: EmbeddedFont[] = []
  for (const family of families) {
    const info = manifest.families[family]
    const facesPath = info && join(dir, info.slug, 'faces.json')
    if (!facesPath || !existsSync(facesPath)) continue
    const faces = JSON.parse(readFileSync(facesPath, 'utf8')) as HostedFaces
    for (const face of faces.faces) {
      const range = face.r === undefined ? undefined : faces.ranges[face.r]
      if (
        range &&
        !parseRanges(range).some(([lo, hi]) => [...chars].some((c) => c >= lo && c <= hi))
      )
        continue
      const file = join(dir, info.slug, face.file)
      if (!existsSync(file)) continue
      files.push({
        family,
        path: face.file,
        weight: face.weight,
        ...(face.italic ? { italic: true } : {}),
        ...(face.stretch ? { stretch: face.stretch } : {}),
        ...(range ? { range } : {}),
        mime: 'font/woff2',
        bytes: new Uint8Array(readFileSync(file)),
      })
    }
  }
  return files
}

/** Outlines of the text layers a GladOffice font draws (the PDF export's `text`). */
export async function svgTextOutlines(
  project: Project,
  env: NodeJS.ProcessEnv,
): Promise<{ outlines?: Map<string, string> }> {
  const nodes = textLayers(project)
  const dir = hostedFontsDir(env)
  if (!nodes.length || !dir) return {}
  const fonts = fontFiles(
    dir,
    await familiesOf(nodes),
    codePoints(nodes.map((n) => n.text).join('')),
  )
  if (!fonts.length) return {}
  const { textOutlines } = await import('@gladoffice/svg/io/text-outlines')
  const { outlines } = await textOutlines(nodes, fonts)
  return { outlines }
}

/** an exported SVG's text, as the SVG editor's serializer takes it */
export type SvgText = NonNullable<Parameters<typeof optimizedSvg>[2]>

const TEXT_MODES = ['embed', 'outline', 'names']

/**
 * `--text`, the Export dialog's Text: the fonts embedded, the text as outlines, or (absent,
 * `names`) the font names only; `missing`, the families of the text left with its font name
 * (no GladOffice font draws it), as the dialog's notice names them.
 */
export async function svgText(
  project: Project,
  mode: string | undefined,
  env: NodeJS.ProcessEnv,
): Promise<{ text?: SvgText; missing: string[] }> {
  if (mode !== undefined && !TEXT_MODES.includes(mode))
    throw new CliError(EXIT.usage, `--text ${mode} is not ${TEXT_MODES.join(', ')}`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'try --text outline',
    })
  if (mode !== 'outline' && mode !== 'embed') return { missing: [] }
  const nodes = textLayers(project)
  const families = (list: TextNode[]) => [...new Set(list.map((n) => firstFamily(n.fontFamily)))]
  if (mode === 'outline') {
    const text = await svgTextOutlines(project, env)
    return { text, missing: families(nodes.filter((node) => !text.outlines?.has(node.id))) }
  }
  // the script fallbacks count too: Latin Inter embedded leaves Chinese text on a device font
  const needed = await familiesOf(nodes)
  const { css, declared } = await fontRules(nodes, needed, env)
  return { text: { fontCss: css }, missing: needed.filter((f) => !declared.includes(f)) }
}

async function fontRules(nodes: TextNode[], families: string[], env: NodeJS.ProcessEnv) {
  const dir = hostedFontsDir(env)
  if (!nodes.length || !dir) return { css: '', declared: [] as string[] }
  return hostedFaceRules(dir, families, codePoints(nodes.map((n) => n.text).join('')))
}

/** The families the drawing's own stylesheets have a face of, in lower case. */
function ownFamilies(project: Project): Set<string> {
  const markup = [...(project.preserved?.head ?? []), project.preserved?.defs ?? ''].join('\n')
  const rules = markup.matchAll(/@font-face\s*\{[^}]*?font-family\s*:\s*([^;}]+)/gi)
  return new Set([...rules].map(([, name]) => firstFamily(name!).toLowerCase()))
}

/**
 * The drawing as its frames are drawn, and the @font-face rules they embed (empty without text
 * or hosted fonts): each text names the fallbacks of its scripts after its font, and a family
 * the drawing has a face of gets none of ours, which would win over it.
 */
export async function withFrameFonts(
  project: Project,
  env: NodeJS.ProcessEnv,
): Promise<{ project: Project; fontCss: string }> {
  const { cssFamily, fallbackFamilies } = await import('@gladoffice/fonts/fallback')
  const texts = textLayers(project)
  const own = ownFamilies(project)
  const families = (await familiesOf(texts)).filter((name) => !own.has(name.toLowerCase()))
  const nodes = { ...project.nodes }
  for (const node of texts) {
    const [first = '', ...rest] = node.fontFamily.split(',')
    const fallbacks = fallbackFamilies(firstFamily(first), node.text).map(cssFamily)
    if (fallbacks.length)
      nodes[node.id] = {
        ...node,
        fontFamily: [first, ...fallbacks, ...rest].map((name) => name.trim()).join(', '),
      }
  }
  return { project: { ...project, nodes }, fontCss: (await fontRules(texts, families, env)).css }
}
