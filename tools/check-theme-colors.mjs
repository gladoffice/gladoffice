// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Rejects raw colors in UI chrome: every stylesheet and Svelte <style> block under
// apps/ and packages/ must take its colors from the design tokens in
// packages/ui/src/tokens.css (see AGENTS.md). Raw values are allowed only on
// custom-property definition lines (token/accent definitions) and in comments.
// Engine packages, fonts and the files in ALLOWED are not checked.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

if (process.argv.length > 2) {
  console.error(`Unexpected argument: ${process.argv[2]}`)
  process.exit(2)
}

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
const ALLOWED = new Map([
  [
    'packages/artboard/src/components/pickers/HexAlphaPicker.svelte',
    'a color picker: its hue, saturation and alpha gradients are the colors themselves',
  ],
])

const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/
const TOKEN_DEF = /^\s*--[\w-]+:/
const COMMENT_LINE = /^\s*(\/\*|\*)/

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

const repoRoot = git(['rev-parse', '--show-toplevel']).trim()
const listed = git(['ls-files', '-co', '--exclude-standard', '--', 'apps', 'packages']).split('\n')
const files = listed.filter(
  (file) => /\.(?:css|svelte)$/.test(file) && !SKIP.test(file) && !ALLOWED.has(file),
)

const violations = []
for (const file of files) {
  const path = join(repoRoot, file)
  if (!existsSync(path)) continue
  // A stylesheet is all style; a Svelte file only inside its <style> blocks.
  let inStyle = file.endsWith('.css')
  readFileSync(path, 'utf8')
    .split('\n')
    .forEach((text, i) => {
      if (!file.endsWith('.css')) {
        if (/<style\b/.test(text)) inStyle = true
        if (/<\/style>/.test(text)) inStyle = false
        if (/<\/?style\b/.test(text)) return
      }
      if (!inStyle || !RAW_COLOR.test(text)) return
      if (TOKEN_DEF.test(text) || COMMENT_LINE.test(text)) return
      violations.push(`${file}:${i + 1}  ${text.trim()}`)
    })
}

if (violations.length === 0) {
  console.log(`No raw colors in UI chrome (${files.length} stylesheets and Svelte files).`)
  process.exit(0)
}
console.error(
  'Raw colors in UI chrome. Use the design tokens from packages/ui/src/tokens.css\n' +
    '(raw values are only allowed when defining a custom property).\n' +
    'Document content that must keep fixed colors goes in ALLOWED\n' +
    'in tools/check-theme-colors.mjs.\n',
)
for (const violation of violations) console.error(`  ${violation}`)
process.exit(1)
