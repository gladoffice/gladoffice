// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Trusted Types: every HTML sink in our shipped code takes its
// value through trustedHtml (the svelte-html policy), every service worker URL through
// trustedScriptUrl. A new bare sink fails here before it fails under enforcement.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

/**
 * Not our shipped browser code: upstream engine packages (AGENTS.md), vendored libraries,
 * the style site (its own plan), the Node CLI, tests and dev harnesses.
 */
const SKIP =
  /^packages\/(?:docx-engine|pptx-engine|pptx-render|pptx-ops|xlsx-gateway|xlsx-wasm|pdf2docx|html2docx|file-parse|font-metrics|zip-gate|cli)\/|^apps\/styles-site\/|\/vendor\/|\/(?:tests?|__tests__|dev)\/|\.test\.[cm]?[jt]s$/

/** Files where a match is not a sink in our page, with the reason. */
const NOT_SINKS: Record<string, string> = {
  // the pause button script of an exported website, written as text into the file
  'packages/artboard/src/export/html/shells.ts': 'script text of the exported site',
  // the code elements' runner of an exported site, bundled into site.gen.js; its sandboxed
  // frame is the only sink (docs/spec/code-layer.md, 7, Websites)
  'packages/artboard/src/code/site.ts': 'runs in the exported site, not in our app page',
  'packages/artboard/src/code/site.gen.js': 'the bundle of site.ts written into exported sites',
  // script text of the content origin's guarded pages, which have a Trusted Types policy of their
  // own; the frame is sandboxed without allow-same-origin (docs/spec/architecture.md, A file's
  // own script)
  'packages/artboard/src/code/page-policy.mjs': 'runs in the content page, not in our app page',
}

/** Sinks whose value must start with `trustedHtml(`: the text right after each match. */
const HTML_SINKS = [
  /\{@html\s+/g,
  /\.(?:inner|outer)HTML\s*=(?!=)\s*/g,
  /\.srcdoc\s*=(?!=)\s*/g,
  /\bsrcdoc=\{\s*/g,
  /\binsertAdjacentHTML\(\s*[^,]+,\s*/g,
  // document.write, also on a frame's document held in a variable (docEl, doc, …)
  /\b(?:document|doc\w*)\.write(?:ln)?\(\s*/g,
  /\.parseFromString\(\s*/g,
  /\bcreateContextualFragment\(\s*/g,
  /\bsetHTMLUnsafe\(\s*/g,
]

/** A word every pattern above (and the service worker check) contains. */
const SINK_WORDS =
  /@html|HTML|srcdoc|\.write|parseFromString|createContextualFragment|serviceWorker/

/**
 * Our source files that contain `words` (or match git grep's own pattern arguments): git's
 * grep picks them, as reading every file of the repository (about 15,000) timed out under load
 */
function ownFiles(words: RegExp | string[]): string[] {
  const pattern = words instanceof RegExp ? ['-E', words.source] : words
  const args = ['grep', '-l', ...pattern, '--', 'apps/*/src/*', 'packages/*/src/*']
  let found = ''
  try {
    found = execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  } catch (error) {
    // git grep exits with 1 when no file matches
    if ((error as { status?: number }).status !== 1) throw error
  }
  return found
    .split('\n')
    .filter((file) => /\.(?:[cm]?[jt]s|svelte|tsx)$/.test(file) && !SKIP.test(file))
    .filter((file) => !(file in NOT_SINKS))
}

/** The source without comments, so a sink named in a comment is not a finding. */
const code = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/^\s*\/\/.*$/gm, '')

/**
 * For the tests that grep the repository: the first git grep of a fresh checkout took 15 s on
 * GitHub's macOS runner (2026-12-21), over vitest's 5 s default
 */
const SCAN = { timeout: 60_000 }

it('every HTML sink in our code goes through the svelte-html policy', SCAN, () => {
  const bare: string[] = []
  for (const file of ownFiles(SINK_WORDS)) {
    const source = code(readFileSync(resolve(root, file), 'utf8'))
    for (const sink of HTML_SINKS)
      for (const match of source.matchAll(sink)) {
        const after = source.slice(match.index! + match[0].length)
        if (!after.startsWith('trustedHtml(')) {
          const line = source.slice(0, match.index).split('\n').length
          bare.push(`${file}:${line}: ${match[0].trim()} ${after.slice(0, 40).split('\n')[0]}`)
        }
      }
    for (const match of source.matchAll(/serviceWorker\s*\.register\(\s*/g))
      if (!source.slice(match.index! + match[0].length).startsWith('trustedScriptUrl('))
        bare.push(`${file}: serviceWorker.register without trustedScriptUrl`)
  }
  expect(bare).toEqual([])
})

/**
 * Our own pictures and styles, constants of the build, as the whole value: nothing of a document
 * is in them, and nothing is added to them.
 */
const OWN_MARKUP =
  /^(?:(?:icon|movingIcon|lucideIcon|fileTile|githubMark|swatchIcon)\((?:[^()]|\([^()]*\))*\)|(?:\w+_SVG|LIBRARY_ICON|ICONS\.\w+|gladofficeLogo|starIcon|chevron)|GLYPHS\[\w+\]|`<style>\$\{ANIMATION_CSS\}<\/style>`)$/

const MATHML = 'KaTeX and ommlToMathML write the MathML, trust off; the text is escaped'
const ARTBOARD = 'packages/artboard/src/utils/html-makers.test.ts'
const OWN_ICON = 'an icon the caller names from our own set'

/**
 * Every other {@html} value, and where its markup is made safe: `file value`, the value by its
 * first name. The policy cleans nothing (docs/spec/architecture.md, Trusted Types, step 4), so
 * a new value is read first, then written down here.
 */
const MADE_SAFE: Record<string, string> = {
  'apps/docs/src/web-svelte/Docs.svelte vm.splitHtml': "a copy of the editor's own page",
  'apps/docs/src/web-svelte/InsertEquation.svelte preview.mathml': MATHML,
  'apps/docs/src/web-svelte/InsertEquationGallery.svelte preview.mathml': MATHML,
  'apps/docs/src/web-svelte/PagePreview.svelte cloneKids': "a copy of the editor's own page",
  'apps/docs/src/web-svelte/PreviewFloatImage.svelte wordArtSvgMarkup': 'escapes its text',
  'apps/sheets/src/chrome/RibbonItem.svelte item.markup': OWN_ICON,
  'apps/sheets/src/chrome/dialogs/EquationDialog.svelte preset.rendered.mathml': MATHML,
  'apps/sheets/src/chrome/dialogs/EquationDialog.svelte preview.mathml': MATHML,
  'apps/sheets/src/chrome/dialogs/IconsDialog.svelte svgOf': OWN_ICON,
  'apps/sheets/src/chrome/dialogs/RecommendedChartsDialog.svelte chartPreviewSvg':
    'numbers only, no text of the sheet',
  'packages/ai-web/src/AgentComposer.svelte action.icon': OWN_ICON,
  'packages/artboard/src/components/canvas/ChartBody.svelte svg': 'the chart maker escapes',
  'packages/artboard/src/components/canvas/EmbedBody.svelte embedPlaceholderSvg': ARTBOARD,
  'packages/artboard/src/components/canvas/GrainLayer.svelte grainSvg': ARTBOARD,
  'packages/artboard/src/components/canvas/ImageBody.svelte recolor': ARTBOARD,
  'packages/artboard/src/components/canvas/LineBody.svelte connectorSvg': ARTBOARD,
  'packages/artboard/src/components/canvas/LineBody.svelte drawn': ARTBOARD,
  'packages/artboard/src/components/canvas/LineBody.svelte lineCapSvg': ARTBOARD,
  'packages/artboard/src/components/canvas/ShapeBody.svelte sketch': ARTBOARD,
  'packages/artboard/src/components/canvas/ShapeBody.svelte fadeMask': ARTBOARD,
  'packages/artboard/src/components/canvas/ShapeBody.svelte drawn': ARTBOARD,
  'packages/artboard/src/components/dialogs/EquationDialog.svelte p.rendered.mathml': MATHML,
  'packages/artboard/src/components/dialogs/EquationDialog.svelte preview.mathml': MATHML,
  'packages/artboard/src/components/panels/IconsSection.svelte preview': OWN_ICON,
  'packages/artboard/src/components/pickers/SketchFillPicker.svelte preview': ARTBOARD,
  'packages/artboard/src/components/toolbar/ChartControls.svelte chartSvgNow':
    'the chart maker escapes',
  'packages/artboard/src/components/video/PreviewStage.svelte bloomSvg': 'numbers only',
  'packages/ui/src/svelte/GalleryFrame.svelte icon': OWN_ICON,
  'packages/ui/src/svelte/MenuSelect.svelte option.icon': OWN_ICON,
  'packages/viewer-cad/src/CadView.svelte layers': 'svgLayers escapes the drawing',
  'packages/viewer-notebook/src/NotebookView.svelte html':
    'escaped, and rich outputs shown in frames of the content origin',
}

/** The whole argument of a call, from just after its opening bracket. */
function argument(source: string): string {
  let depth = 1
  let end = 0
  for (; end < source.length; end++) {
    if (source[end] === '(') depth++
    else if (source[end] === ')' && --depth === 0) break
  }
  return source.slice(0, end).trim().replace(/,$/, '')
}

it('a value is our own only when nothing is added to it', () => {
  const own = ["icon('close'))}", 'fileTile(tileKind(tab.kind, tab.docKind)))}', 'CARET_SVG)}']
  const added = ["icon('close') + name)}", 'CARET_SVG + name)}', "icon('a') || name)}"]
  expect(own.filter((value) => OWN_MARKUP.test(argument(value)))).toEqual(own)
  expect(added.filter((value) => OWN_MARKUP.test(argument(value)))).toEqual([])
})

it('every {@html} value is our own constant or is made safe where it is written', SCAN, () => {
  const values = new Set<string>()
  for (const file of ownFiles(/@html/)) {
    const source = code(readFileSync(resolve(root, file), 'utf8'))
    for (const match of source.matchAll(/\{@html\s+trustedHtml\(\s*/g)) {
      const value = argument(source.slice(match.index! + match[0].length))
      if (!OWN_MARKUP.test(value)) values.add(`${file} ${/^[\w.]*/.exec(value)![0]}`)
    }
  }
  expect([...values].sort()).toEqual(Object.keys(MADE_SAFE).sort())
})

/** A script element's text setter, by the variable's name (`script`, `runtimeScript`, …). */
const SCRIPT_TEXT_SINK = /\b(?:script|\w*Script)\w*\.(?:text|textContent|innerText)\s*\+?=(?!=)/g

it('no script text is set through a TrustedScript sink', SCAN, () => {
  const bare: string[] = []
  // fixed strings on one line: a pattern that starts with a class is slow in git grep
  const words = ['-i', '-F', '-e', 'script', '--and', '(', '-e', '.text', '-e', '.innerText', ')']
  for (const file of ownFiles(words)) {
    const source = code(readFileSync(resolve(root, file), 'utf8'))
    for (const match of source.matchAll(SCRIPT_TEXT_SINK))
      bare.push(`${file}:${source.slice(0, match.index).split('\n').length}: ${match[0]}`)
  }
  expect(bare).toEqual([])
  const sample = [
    'script.textContent = a',
    'script.textContent == b',
    'runtimeScript.text += c',
    'el.text = d',
    'transcript.text = e',
  ].join('\n')
  expect([...sample.matchAll(SCRIPT_TEXT_SINK)].map((m) => m[0])).toEqual([
    'script.textContent =',
    'runtimeScript.text +=',
  ])
})

it('the guard sees the sinks it is meant to catch', () => {
  const sample = code(
    [
      'el.innerHTML = markup',
      '{@html icon}',
      'new DOMParser().parseFromString(text, "text/html")',
      'frame.srcdoc = page',
      '// el.innerHTML = in a comment',
      'el.innerHTML = trustedHtml(markup)',
    ].join('\n'),
  )
  const found = HTML_SINKS.flatMap((sink) =>
    [...sample.matchAll(sink)].filter(
      (m) => !sample.slice(m.index! + m[0].length).startsWith('trustedHtml('),
    ),
  )
  expect(found).toHaveLength(4)
})

it('no tiptap editor writes its own stylesheet; Docs ships it as a file', SCAN, () => {
  // tiptap's injectCSS writes a <style> with innerHTML, an HTML sink in a library
  // (architecture.md, Trusted Types step 4): every editor turns it off, and the rules
  // come from apps/docs/src/renderer/tiptap.css
  const missing: string[] = []
  for (const file of ownFiles(/Editor\(\{/)) {
    const source = code(readFileSync(resolve(root, file), 'utf8'))
    for (const match of source.matchAll(/new\s+(?:\w+\.)?Editor\(\{/g)) {
      let depth = 0
      let end = match.index! + match[0].length - 1
      for (; end < source.length; end++) {
        if (source[end] === '{') depth++
        else if (source[end] === '}' && --depth === 0) break
      }
      if (!/\binjectCSS:\s*false\b/.test(source.slice(match.index, end)))
        missing.push(`${file}:${source.slice(0, match.index).split('\n').length}`)
    }
  }
  expect(missing).toEqual([])
  const mount = readFileSync(resolve(root, 'apps/docs/src/web/mount.ts'), 'utf8')
  expect(mount).toContain("import '../renderer/tiptap.css'")
  const css = readFileSync(resolve(root, 'apps/docs/src/renderer/tiptap.css'), 'utf8')
  expect(css).toContain('.ProseMirror-gapcursor')
})
