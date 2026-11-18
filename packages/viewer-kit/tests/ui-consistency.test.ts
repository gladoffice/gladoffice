// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// docs/spec/shell.md, UI consistency, for the viewers and the SVG family's media editors
// (Audio, Music, Code & Text, SVG): one UI font, 16 px toolbar icons, the shared focus ring,
// and no blanket button rule that reaches the shared File button or Quick access.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const repo = fileURLToPath(new URL('../../../', import.meta.url))
const read = (path: string) => readFileSync(join(repo, path), 'utf8')

/** the CSS and Svelte files under `dir`, without vendored code and tests */
function sources(dir: string): string[] {
  return readdirSync(join(repo, dir), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(css|svelte)$/.test(file) && !/(^|\/)vendor\//.test(file))
    .map((file) => `${dir}/${file}`)
}

const viewerDirs = readdirSync(join(repo, 'packages'))
  .filter((name) => name.startsWith('viewer-'))
  .map((name) => `packages/${name}/src`)
const areas = ['apps/audio/src', 'apps/music/src', 'apps/code/src', 'apps/svg/src']
const files = [...viewerDirs, 'packages/ebook/src', ...areas].flatMap(sources)

/**
 * The containers that hold an editor's or a viewer's File row: a `button` rule under only
 * these reaches the File button and Quick access.
 */
const OUTER = new Set([
  'au-editor',
  'au-file-row',
  'gladoffice-music',
  'music-toolbar',
  'gladoffice-code',
  'code-toolbar',
  'gladoffice-svg',
  'menu-bar',
  'vk-tab',
  'vk-file-row',
  'vk-actions',
  'gladoffice-file-row',
])
const PAINT =
  /(?:^|[;{\s])(?:background|color|border|padding|font|box-shadow|height|min-height)[\w-]*\s*:/

/** a list split at its top-level separators (commas, or combinators with `combinators`) */
function split(text: string, combinators = false): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ''
  for (const char of text) {
    if (char === '(' || char === '[') depth++
    else if (char === ')' || char === ']') depth--
    const cut = depth === 0 && (char === ',' || (combinators && /[\s>+~]/.test(char)))
    if (cut) {
      if (current.trim()) parts.push(current.trim())
      current = ''
    } else current += char
  }
  if (current.trim()) parts.push(current.trim())
  return parts
}

/** the selectors in `css` whose blanket `button` rule paints the File button or Quick access */
function reaching(css: string, svelte: boolean): string[] {
  let style = css
  if (svelte) style = css.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? ''
  style = style.replace(/\/\*[\s\S]*?\*\//g, '')
  const found: string[] = []
  for (const [, list, body] of style.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!PAINT.test(body!)) continue
    for (let selector of split(list!)) {
      // a scoped Svelte selector cannot reach another component's buttons
      if (svelte && !selector.includes(':global(')) continue
      selector = selector.replace(/:global\(((?:[^()]|\([^()]*\))*)\)/g, '$1')
      const compounds = split(selector, true)
      const subject = compounds.at(-1)!
      const bare = subject.replace(/\((?:[^()]|\([^()]*\))*\)/g, '()')
      if (!/^(button|\*)(:[\w-]+(\(\))?)*$/.test(bare)) continue
      if (
        subject.includes('.gladoffice-file-menu-trigger') &&
        subject.includes('.gladoffice-quick-access-button')
      )
        continue
      const classes = compounds
        .slice(0, -1)
        .flatMap((compound) => [...compound.matchAll(/\.([\w-]+)/g)].map((m) => m[1]!))
      if (classes.every((name) => OUTER.has(name))) found.push(selector)
    }
  }
  return found
}

it('finds a blanket button rule and lets an excluding or contained one pass', () => {
  expect(reaching('.au-editor button:hover { background: red }', false)).toEqual([
    '.au-editor button:hover',
  ])
  expect(reaching('<style>.vk-tab :global(button) { color: red }</style>', true)).toEqual([
    '.vk-tab button',
  ])
  expect(reaching('<style>.vk-tab button { color: red }</style>', true)).toEqual([])
  expect(
    reaching(
      '.gladoffice-svg button:where(:not(.gladoffice-file-menu-trigger, .gladoffice-quick-access-button)) { color: inherit }',
      false,
    ),
  ).toEqual([])
  expect(reaching('.gladoffice-svg .menu-popover button { color: red }', false)).toEqual([])
  expect(reaching('.au-editor button:disabled { opacity: 0.5 }', false)).toEqual([])
})

it('no blanket button rule of a media editor or viewer reaches the File button', () => {
  // docs/spec/shell.md, UI consistency: the File button is the kind colour at rest and on hover
  expect(files.length).toBeGreaterThan(40)
  const found = files.flatMap((file) =>
    reaching(read(file), file.endsWith('.svelte')).map((selector) => `${file}: ${selector}`),
  )
  expect(found).toEqual([])
})

it('the media editors and viewers draw no focus ring of their own beside the shared one', () => {
  // the shared ring: 2 px of the accent, offset 2; a full-bleed surface draws it inset
  const offsets = files.flatMap((file) =>
    [...read(file).matchAll(/outline-offset:\s*(-?\d+)px/g)]
      .map((m) => Number(m[1]))
      .filter((offset) => offset !== 2 && offset !== -2 && offset !== 0)
      .map((offset) => `${file}: ${offset}px`),
  )
  expect(offsets).toEqual([])
  for (const file of files)
    expect(read(file), file).not.toMatch(/:focus-visible[^{]*\{[^}]*box-shadow:\s*inset/)
})

it("a viewer's tab uses the one UI font and its toolbars 16 px icons", () => {
  const tab = read('packages/viewer-kit/src/ViewerTab.svelte')
  expect(tab).toMatch(
    /\.vk-tab \{[^}]*font-family: var\(--font-ui\);[^}]*font-size: var\(--text-md\);/,
  )
  expect(read('packages/viewer-video/src/VideoView.svelte')).not.toMatch(/size=\{(?!16\})\d+\}/)
  expect(read('packages/ebook/src/EbookViewer.svelte')).toMatch(/ {2}svg \{\n {4}width: 16px;/)
})

it('the video player and the Audio dialogs take the shared form controls', () => {
  for (const file of [
    'packages/viewer-video/src/VideoView.svelte',
    'apps/audio/src/EffectDialog.svelte',
    'apps/audio/src/BitrateDialog.svelte',
  ]) {
    const source = read(file)
    // the stylesheet itself comes with the shell's tokens (apps/web/src/main.ts)
    expect(source, file).toContain('gladoffice-form')
  }
  // the frame itself (border, radius, padding, shadow) is the shared dialog frame's
  for (const file of ['apps/audio/src/EffectDialog.svelte', 'apps/audio/src/BitrateDialog.svelte']) {
    expect(read(file), file).toContain('class="au-dialog gladoffice-dialog gladoffice-form"')
    expect(read(file), file).not.toMatch(/\.au-dialog \{[^}]*(border|padding|box-shadow)/)
  }
})

it('native controls of the media editors and viewers sit in gladoffice-form containers', () => {
  // UI sweep 2026-11-17: no select, range or number field keeps the browser's own look
  const containers: [string, string][] = [
    ['apps/audio/src/AudioEditor.svelte', 'class="au-editor gladoffice-form"'],
    ['apps/music/src/MusicEditor.svelte', 'class="gladoffice-music gladoffice-form"'],
    ['apps/code/src/CodeEditor.svelte', 'class="code-toolbar gladoffice-file-row gladoffice-form"'],
    ['packages/ebook/src/EbookViewer.svelte', 'class="eb-appearance gladoffice-form"'],
    ['packages/ebook/src/EbookViewer.svelte', 'class="eb-foot gladoffice-form"'],
    ['apps/svg/src/components/PropertiesPanel/NumericProperty.svelte', "'gladoffice-form'"],
  ]
  for (const [file, container] of containers) expect(read(file), file).toContain(container)
  // no local rule draws those selects again; Code's syntax is a shared menu now
  expect(read('apps/code/src/code.css')).toMatch(
    /\.code-syntax-bar \{\s*margin-inline-start: auto;\s*\}/,
  )
  expect(read('packages/ebook/src/EbookViewer.svelte')).toMatch(
    /\.eb-row select \{\s*cursor: pointer;\s*\}/,
  )
})

it('SVG secondary text reaches 4.5:1 on its own backgrounds', () => {
  // UI sweep 2026-11-17: the artboard label on the canvas grey, the layers hint, the
  // segmented controls on the --bg-hover-strong track in dark (secondary text is 4.29:1 there)
  const css = read('apps/svg/src/styles/global.css')
  const rule = (selector: string) => {
    const at = css.lastIndexOf(`${selector} {`)
    return css.slice(at, css.indexOf('}', at))
  }
  expect(rule('.gladoffice-svg .artboard-label')).toContain('color: var(--text-secondary)')
  expect(css).not.toMatch(/\.layers-heading span:last-child \{\s*opacity/)
  for (const selector of ['mode-switch', 'segmented-control', 'paint-kind-tabs'])
    expect(rule(`.gladoffice-svg .${selector} button`), selector).not.toContain('--text-secondary')
})
