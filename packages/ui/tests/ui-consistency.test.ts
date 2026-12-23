// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: the shared focus ring, form controls, File trigger
// and UI font.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const tokens = read('../src/tokens.css')

/** a selector list split at its top-level commas */
function topLevel(list: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < list.length; i++) {
    if (list[i] === '(') depth++
    else if (list[i] === ')') depth--
    else if (list[i] === ',' && depth === 0) {
      parts.push(list.slice(start, i))
      start = i + 1
    }
  }
  parts.push(list.slice(start))
  return parts
}

it('the shared focus ring is 2px of the accent, offset 2', () => {
  const layer = tokens.slice(tokens.indexOf('@layer gladoffice-base'))
  const rule = layer.match(/:where\(([^{]*)\):focus-visible\s*\{([^}]*)\}/)
  expect(rule, 'a zero-specificity :focus-visible rule in the base layer').toBeTruthy()
  for (const control of ['button', 'a[href]', 'input', 'select', 'textarea', "[role='tab']"])
    expect(rule![1]).toContain(control)
  expect(rule![2]).toContain('outline: 2px solid var(--accent)')
  expect(rule![2]).toContain('outline-offset: 2px')
  // the shell's own variant is gone
  const shell = read('../../../apps/web/src/styles.css')
  expect(shell).not.toMatch(/button:focus-visible,\s*input:focus-visible/)
})

/** each rule's selectors, those inside a media query too */
const selectorsOf = (css: string) =>
  [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1]!.trim()).filter((s) => !s.startsWith('@media'))

it('the form controls carry zero specificity and inherit the font', () => {
  const css = read('../src/form-controls.css').replace(/\/\*[\s\S]*?\*\//g, '')
  const selectors = selectorsOf(css)
  expect(selectors.length).toBeGreaterThan(5)
  for (const selector of selectors)
    for (const part of topLevel(selector))
      expect(part.trim(), selector).toMatch(
        /^:where\(\.gladoffice-form\)(\s+:where\(|\s*$|\s*\{|$)/,
      )
  expect(css).toMatch(/font-family: inherit;\s*font-size: var\(--text-md\)/)
  // every select is the shared Select, which brings its own closed look (menu-select.css)
  expect(css).not.toMatch(/\bselect\b/)
  expect(css).toContain('::-webkit-inner-spin-button')
  expect(css).toContain('::-webkit-slider-thumb')
  expect(css).toContain('::-moz-range-thumb')
  expect(css).toMatch(/input\[type='radio'\]\)\s*\{[^}]*appearance: none/)
  expect(css).toContain('accent-color: var(--accent)')
  expect(read('../package.json')).toContain('"./form-controls.css": "./src/form-controls.css"')
  // the shell loads both for itself and every editor mounted in the page; Sheets, the one framed
  // editor with these controls, inlines form-controls.css (no request of their own)
  expect(read('../../../apps/web/src/main.ts')).toMatch(
    /import '@gladoffice\/ui\/form-controls\.css'\nimport '@gladoffice\/ui\/menu-select\.css'/,
  )
  expect(read('../../../apps/sheets/src/renderer/styles.css')).toContain(
    "@import '@gladoffice/ui/form-controls.css';",
  )
})

it('the File trigger outranks blanket button rules', () => {
  // a selector wrapped before its `>` reads as one line
  const css = read('../src/file-menu.css').replace(/\n\s*>/g, ' >')
  const doubled =
    '.gladoffice-file-menu.gladoffice-file-menu > .gladoffice-file-menu-trigger.gladoffice-file-menu-trigger'
  expect(css).toContain(`${doubled} {\n  background: var(--file-menu-background);`)
  expect(css).toContain(
    `${doubled}:is(:hover, .open) {\n  background: var(--file-menu-background-hover);`,
  )
  // Image's blanket hover rule leaves the trigger alone, and Image sets its kind colour.
  const image = read('../../image-editor/src/ImageEditor.svelte')
  // (and a dialog's primary, which takes the shared dialog frame's hover)
  expect(image).toMatch(
    /button:hover:not\(\s*:disabled,\s*\.gladoffice-file-menu-trigger,\s*\.gladoffice-quick-access-button,\s*\.gladoffice-dialog-primary\s*\)/,
  )
  expect(image).toContain('--accent: var(--kind-image-accent')
})

it('the UI font is one token', () => {
  expect(tokens).toContain('--gs-font-sans: var(--font-ui);')
  expect(read('../src/file-menu.css')).toContain('--file-menu-font: var(--font-ui);')
  expect(read('../../../apps/web/src/styles.css')).toContain('font-family: var(--font-ui);')
  expect(read('../../../apps/web/src/topbar.css')).toContain('font-family: var(--font-ui);')
})

it('the UI fonts ship with the app: Inter and JetBrains Mono before the system stacks', () => {
  expect(tokens).toMatch(/--font-ui:\s*'Inter', system-ui,/)
  expect(tokens).toMatch(/--font-mono:\s*'JetBrains Mono', ui-monospace,/)
  // the app's page and editor.html, and the sites after their tokens
  expect(read('../../../apps/web/src/main.ts')).toContain("import '@gladoffice/ui/fonts/ui.css'")
  expect(read('../../../apps/web/src/editor-runtime.ts')).toContain("import './editor-fonts.css'")
  expect(read('../../../apps/web/src/editor-fonts.css')).toContain(
    "@import '@gladoffice/ui/fonts/ui.css';",
  )
  for (const site of ['styles/site.css', 'docs/styles/docs.css'])
    expect(read(`../../../apps/styles-site/src/${site}`)).toContain(
      "@import '@gladoffice/ui/tokens.css';\n@import '@gladoffice/ui/fonts/ui.css';",
    )
  // the Help site's stylesheet is at its allow-listed size: its layout loads the faces
  expect(read('../../../apps/styles-site/src/help/layouts/HelpPage.astro')).toContain(
    "import '@gladoffice/ui/fonts/ui.css'",
  )
  const faces = [...read('../src/fonts/ui.css').matchAll(/@font-face \{([^}]*)\}/g)].map(
    ([, body]) => body!,
  )
  const files = faces.map((body) => /url\('\.\/([^']+)'\)/.exec(body)![1])
  expect(files).toEqual([
    'Inter-latin.woff2',
    'Inter-latin-ext.woff2',
    'Inter-vietnamese.woff2',
    'Inter-cyrillic.woff2',
    'Inter-greek.woff2',
    'JetBrainsMono-latin.woff2',
  ])
  for (const [i, body] of faces.entries()) {
    expect(body).toContain('font-style: normal;')
    expect(body).toContain('font-display: swap;')
    expect(body).toContain('unicode-range:')
    expect(
      readFileSync(new URL(`../src/fonts/${files[i]}`, import.meta.url)).length,
    ).toBeGreaterThan(0)
  }
})

it('app chrome names no monospace stack of its own but --font-mono', () => {
  // document content, outside pages and the extension, which has no tokens
  const own = new Set([
    'apps/docs/src/renderer/fonts/fonts.css',
    'apps/extension/src/popup.css',
    'apps/pdf/src/app/editor/components/TextRunOverlay.svelte',
    'apps/svg/src/components/ExportDialog/ExportDialog.svelte',
    'packages/ui/src/tokens.css',
  ])
  const root = new URL('../../../', import.meta.url)
  const listed = execFileSync(
    'git',
    [
      'grep',
      '-l',
      '-w',
      'monospace',
      '--',
      'apps/*.css',
      'apps/*.svelte',
      'packages/*.css',
      'packages/*.svelte',
    ],
    { cwd: root, encoding: 'utf8' },
  )
  expect(listed.split('\n').filter((file) => file && !own.has(file))).toEqual([])
})

/** the custom properties of the first rule that starts with `selector` */
function props(css: string, selector: string): Record<string, string> {
  const open = css.indexOf('{', css.indexOf(selector))
  const out: Record<string, string> = {}
  for (const [, name, value] of css
    .slice(open, css.indexOf('}', open))
    .matchAll(/(--[\w-]+):\s*([^;]+);/g))
    out[name!] = value!.trim()
  return out
}
function luminance(hex: string): number {
  const full = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, (c) => c + c) : hex
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

it('secondary text tokens reach 4.5:1 on every chrome surface in both themes', () => {
  const light = props(tokens, '\n:root {')
  const dark = { ...light, ...props(tokens, "\n[data-theme='dark'] {") }
  const text = [
    '--text-secondary',
    '--text-tertiary',
    '--text-muted',
    '--text-dim',
    '--color-text-secondary',
    '--color-text-tertiary',
  ]
  const surfaces = ['--surface', '--surface-subtle', '--chrome-bg', '--hover', '--bg-hover-subtle']
  for (const [theme, set] of [
    ['light', light],
    ['dark', dark],
  ] as const)
    for (const fg of text)
      for (const bg of surfaces)
        expect(ratio(set[fg]!, set[bg]!), `${theme} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
})

it('the dialog frame carries zero specificity and the shared values', () => {
  const css = read('../src/dialog-frame.css').replace(/\/\*[\s\S]*?\*\//g, '')
  const selectors = selectorsOf(css)
  expect(selectors.length).toBeGreaterThan(8)
  for (const selector of selectors)
    for (const part of topLevel(selector))
      expect(part.trim(), selector).toMatch(/^:where\(\.gladoffice-dialog[\w-]*\)/)
  const rule = (selector: string) => {
    const open = css.indexOf(`${selector} {`)
    expect(open, selector).toBeGreaterThanOrEqual(0)
    return css.slice(open, css.indexOf('}', open))
  }
  const frame = rule(':where(.gladoffice-dialog)')
  for (const value of [
    'padding: 20px',
    'border: 1px solid var(--border)',
    'border-radius: var(--radius-lg)',
    'box-shadow: var(--shadow-modal-strong)',
  ])
    expect(frame).toContain(value)
  expect(rule(':where(.gladoffice-dialog-title)')).toContain('font-size: var(--text-lg)')
  expect(rule(':where(.gladoffice-dialog-close)')).toContain('width: 28px')
  expect(rule(':where(.gladoffice-dialog-actions)')).toContain('justify-content: flex-end')
  expect(rule(':where(.gladoffice-dialog-actions) :where(button)')).toContain('min-height: 32px')
  expect(rule(':where(.gladoffice-dialog-actions) :where(.gladoffice-dialog-primary)')).toContain(
    'background: var(--accent)',
  )
  expect(read('../package.json')).toContain('"./dialog-frame.css": "./src/dialog-frame.css"')
  expect(read('../../../apps/web/src/main.ts')).toContain(
    "import '@gladoffice/ui/dialog-frame.css'",
  )
})

it('tooltips take one look and one timing', () => {
  expect(tokens).toContain('--tooltip-font: 12px/1.45 var(--font-ui);')
  expect(tokens).toContain('--tooltip-radius: var(--radius-md);')
  expect(tokens).toContain('--tooltip-max-width: 280px;')
  for (const path of ['../src/screentip.css', '../../../apps/web/src/home.css']) {
    const css = read(path)
    expect(css, path).toContain('font: var(--tooltip-font)')
    expect(css, path).toContain('border-radius: var(--tooltip-radius)')
    expect(css, path).toContain('var(--tooltip-max-width)')
  }
  const timing = read('../src/tooltip-timing.ts')
  expect(timing).toContain('export const TOOLTIP_DELAY_MS = 500')
  expect(timing).toContain('export const TOOLTIP_RESHOW_MS = 100')
  expect(read('../src/screentip.ts')).toContain("from './tooltip-timing'")
  expect(read('../src/screentip.ts')).not.toMatch(/const (INITIAL|RESHOW)_DELAY_MS = \d/)
})

it("a dialog's close button never takes the dialog's first focus", async () => {
  // the modal contract hands the first focus to the first control that is not [data-close]
  // (src/modal.ts); the frame's × is that kind of button (docs/spec/shell.md, UI consistency)
  const { readdirSync, statSync } = await import('node:fs')
  const { join } = await import('node:path')
  const root = new URL('../../../', import.meta.url).pathname
  const missing: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else if (name.endsWith('.svelte'))
        for (const tag of readFileSync(path, 'utf8').match(/<button\b[^>]*>/gs) ?? [])
          if (/\bgladoffice-dialog-close\b/.test(tag) && !/\bdata-close\b/.test(tag))
            missing.push(path.slice(root.length))
    }
  }
  for (const top of ['apps', 'packages']) walk(join(root, top))
  expect(missing).toEqual([])
})

// docs/spec/accessibility.md, Keyboard › No trap: aria-modal says the page behind is out of
// reach, so Tab must not go there
it('every modal dialog keeps Tab inside', () => {
  const root = new URL('../../../', import.meta.url)
  const files = execFileSync('git', ['ls-files', 'apps/**/*.svelte', 'packages/**/*.svelte'], {
    cwd: root,
    encoding: 'utf8',
  })
  const loose = files
    .trim()
    .split('\n')
    .filter((file) => {
      const source = readFileSync(new URL(file, root), 'utf8')
      return (
        /^\s*aria-modal=("true"|\{)/m.test(source) &&
        // the modal contract, or its Tab handling alone on a hand-made dialog
        !/use:modal|wrapTab\(/.test(source)
      )
    })
  // presenter views fill a window of their own
  expect(loose.filter((file) => !/dialogs\/Presenter(Panel|View)\.svelte$/.test(file))).toEqual([])
})

it("a chip's label and count are not dimmed", () => {
  const css = read('../src/svelte/GalleryFrame.svelte')
  const rule = (selector: string) =>
    css.match(new RegExp(`\\n  ${selector.replace(/\./g, '\\.')} \\{([^}]*)\\}`))![1]!
  expect(rule('.category-chip .category-count')).not.toMatch(/opacity/)
  expect(rule('.category-chip')).toMatch(/color: var\(--gallery-ink-700\)/)
})

it('the gallery filter select is the shared closed select, with the shared focus ring', () => {
  const svelte = read('../src/svelte/GalleryFilterSelect.svelte')
  // the shared Select brings the closed-select look and chevron (Selects are our own)
  expect(svelte).toMatch(/import Select from '\.\/Select\.svelte'/)
  expect(svelte).not.toMatch(/<select/)
  // the gallery chip look on its trigger, as the colour filter's
  const rule = svelte.match(
    /\n {2}\.gallery-filter-select :global\(\.filter-select\) \{([^}]*)\}/,
  )![1]!
  expect(rule).toMatch(/border-radius: 0\.75rem;/)
  expect(svelte).not.toMatch(/outline-style: none/)
})
