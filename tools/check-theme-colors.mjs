// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Rejects raw colors in UI chrome: every stylesheet and Svelte <style> block under
// apps/ and packages/ must take its colors from the design tokens in
// packages/ui/src/tokens.css (see AGENTS.md). Raw values are allowed only in
// custom-property definitions (token/accent definitions) and in comments.
// Engine packages, fonts and the files in ALLOWED are not checked.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/** Upstream engine packages (AGENTS.md): kept as close to GenOffice as possible. */
const ENGINES = [
  'docx-engine',
  'pptx-engine',
  'pptx-render',
  'pptx-ops',
  'xlsx-gateway',
  'xlsx-wasm',
  'pdf2docx',
  'html2docx',
  'file-parse',
  'font-metrics',
  'zip-gate',
]
// font asset folders, but not the @gladoffice/fonts sources (its picker is chrome)
const SKIP = new RegExp(`^packages/(?:${ENGINES.join('|')})/|/fonts/(?!src/)|/vendor/`)

/** Files whose raw colors are intended, with the reason. */
const ALLOWED = new Map()

const RAW_COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab|color)\(/gi
const NAMED_COLOR = new RegExp(
  `(?<![\\w-])(?:${(
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown ' +
    'burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan ' +
    'darkgoldenrod darkgr[ae]y darkgreen darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred ' +
    'darksalmon darkseagreen darkslateblue darkslategr[ae]y darkturquoise darkviolet deeppink deepskyblue ' +
    'dimgr[ae]y dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod ' +
    'gr[ae]y green greenyellow honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen ' +
    'lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgr[ae]y lightgreen lightpink ' +
    'lightsalmon lightseagreen lightskyblue lightslategr[ae]y lightsteelblue lightyellow lime limegreen linen ' +
    'magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue ' +
    'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite ' +
    'navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred ' +
    'papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown ' +
    'salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategr[ae]y snow springgreen ' +
    'steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
  ).replaceAll(' ', '|')})(?![\\w(.-])`,
  'gi',
)
// a selector such as `a:hover` ends at a brace, so it is no declaration
const DECLARATION = /(?<=^|[;{}])\s*([\w-]+)\s*:((?:"[^"]*"|'[^']*'|[^;{}"'])*)(?=[;}]|$)/g

const blank = (text) => text.replace(/[^\n]/g, ' ')

/** The lines (1-based) of a stylesheet or a Svelte file with a raw color outside a token's definition. */
export function rawColors(file, source) {
  const lines = new Set()
  // A stylesheet is all style; a Svelte file only inside its <style> blocks.
  const styles = file.endsWith('.css')
    ? [{ css: source, at: 0 }]
    : [...source.matchAll(/^([ \t]*<style\b[^>]*>)([\s\S]*?)<\/style>/gm)].map((m) => ({
        css: m[2],
        at: m.index + m[1].length,
      }))
  for (const { css, at } of styles)
    for (const m of css.replace(/\/\*[\s\S]*?\*\//g, blank).matchAll(DECLARATION)) {
      const [whole, property, value] = m
      if (property.startsWith('--')) continue
      const start = at + m.index + whole.length - value.length
      for (const color of [
        ...value.matchAll(RAW_COLOR),
        ...value.replace(/"[^"]*"|'[^']*'/g, blank).matchAll(NAMED_COLOR),
      ])
        lines.add(source.slice(0, start + color.index).split('\n').length)
    }
  return [...lines].sort((a, b) => a - b)
}

function git(args) {
  const result = spawnSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    // the repository's file lists outgrow spawnSync's 1 MiB default buffer
    maxBuffer: 256 * 1024 * 1024,
  })
  if (result.error) console.error(result.error.message)
  if (result.status !== 0) process.exit(result.status ?? 1)
  return result.stdout
}

function main() {
  if (process.argv.length > 2) {
    console.error(`Unexpected argument: ${process.argv[2]}`)
    process.exit(2)
  }
  const repoRoot = git(['rev-parse', '--show-toplevel']).trim()
  const files = git(['ls-files', '-co', '--exclude-standard', '--', 'apps', 'packages'])
    .split('\n')
    .filter((file) => /\.(?:css|svelte)$/.test(file) && !SKIP.test(file) && !ALLOWED.has(file))
  const violations = []
  for (const file of files) {
    const path = join(repoRoot, file)
    if (!existsSync(path)) continue
    const source = readFileSync(path, 'utf8')
    for (const line of rawColors(file, source))
      violations.push(`${file}:${line}  ${source.split('\n')[line - 1].trim()}`)
  }
  if (violations.length === 0) {
    console.log(`No raw colors in UI chrome (${files.length} stylesheets and Svelte files).`)
    return
  }
  console.error(
    'Raw colors in UI chrome. Use the design tokens from packages/ui/src/tokens.css\n' +
      '(raw values are only allowed when defining a custom property).\n' +
      'Document content that must keep fixed colors goes in ALLOWED\n' +
      'in tools/check-theme-colors.mjs.\n',
  )
  for (const violation of violations) console.error(`  ${violation}`)
  process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
