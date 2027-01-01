// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: One dialog frame. The artboard island does not load
// packages/ui/src/dialog-frame.css (Slides' first-open CSS has a byte budget), so its dialog
// wrappers (Modal.svelte, ChoiceDialog.svelte) state the same values themselves.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const read = (p: string) => readFileSync(path(p), 'utf8')
const style = (source: string) => source.slice(source.indexOf('<style>') + 7)

/** every innermost rule as selector → declarations; `:where()`, `:global()` and the wrapper
 * class (`.artboard-modal `, `.artboard-choice `) are dropped from the selector */
function rules(css: string, wrapper = ''): Map<string, Record<string, string>> {
  const map = new Map<string, Record<string, string>>()
  for (const [, selector, body] of css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    let key = selector!.trim().replace(/\s+/g, ' ')
    for (let i = 0; i < 3; i++)
      key = key.replace(/:(?:where|global)\(([^()]*(?:\([^()]*\))?[^()]*)\)/g, '$1')
    if (wrapper && key.startsWith(`${wrapper} `)) key = key.slice(wrapper.length + 1)
    const decls: Record<string, string> = { ...map.get(key) }
    for (const decl of body!.split(';')) {
      const at = decl.indexOf(':')
      if (at > 0)
        decls[decl.slice(0, at).trim()] = decl
          .slice(at + 1)
          .trim()
          .replace(/\s+/g, ' ')
    }
    map.set(key, decls)
  }
  return map
}

const shared = rules(read('../../../../ui/src/dialog-frame.css'))
const modalSource = read('./Modal.svelte')
const modal = rules(style(modalSource), '.artboard-modal')

/** the declarations of `selector` in `local` equal the shared frame's, for `props` */
function same(
  local: Map<string, Record<string, string>>,
  localSel: string,
  sharedSel: string,
  props: string[],
) {
  const mine = local.get(localSel)
  const theirs = shared.get(sharedSel)
  expect(mine, localSel).toBeTruthy()
  expect(theirs, sharedSel).toBeTruthy()
  for (const prop of props)
    expect(`${localSel} ${prop}: ${mine![prop]}`).toBe(`${localSel} ${prop}: ${theirs![prop]}`)
}

it('the artboard modal states the shared dialog frame: radius, border, padding, surface, shadow', () => {
  same(modal, '.artboard-modal', '.gladoffice-dialog', [
    'box-sizing',
    'max-width',
    'padding',
    'border',
    'border-radius',
    'background',
    'color',
    'box-shadow',
  ])
  same(modal, '.artboard-modal::backdrop', '.gladoffice-dialog::backdrop', ['background'])
})

it('the artboard modal title bar: the 15px title at the start, a 28px close at the inline end', () => {
  same(modal, '.gladoffice-dialog-header', '.gladoffice-dialog-header', [
    'display',
    'align-items',
    'gap',
    'margin',
  ])
  same(modal, '.gladoffice-dialog-title', '.gladoffice-dialog-title', [
    'flex',
    'min-width',
    'font-size',
    'font-weight',
    'line-height',
  ])
  same(modal, '.gladoffice-dialog-close', '.gladoffice-dialog-close', [
    'position',
    'flex',
    'width',
    'height',
    'border-radius',
    'color',
  ])
  expect(modal.get('.gladoffice-dialog-close')!.width).toBe('28px')
  // the × is drawn in CSS: the button has no content, and it follows the title
  const header = modalSource.match(/<div class="gladoffice-dialog-header">([\s\S]*?)<\/div>/)![1]!
  expect(header.indexOf('gladoffice-dialog-title')).toBeLessThan(
    header.indexOf('gladoffice-dialog-close'),
  )
  expect(header).toMatch(/class="gladoffice-dialog-close"[^>]*><\/button>/)
  same(modal, '.gladoffice-dialog-close::after', '.gladoffice-dialog-close::after', ['transform'])
  // in high contrast the × is a system colour, which forced colours keep
  expect(style(modalSource)).toMatch(
    /@media \(forced-colors: active\) \{\s*\.gladoffice-dialog-close::before,\s*\.gladoffice-dialog-close::after \{\s*background: ButtonText;/,
  )
})

it('the artboard modal actions sit at the end, 32px buttons, the primary in the kind colour', () => {
  same(modal, '.gladoffice-dialog-actions', '.gladoffice-dialog-actions', [
    'display',
    'flex-wrap',
    'justify-content',
    'gap',
    'margin',
  ])
  same(modal, '.gladoffice-dialog-actions button', '.gladoffice-dialog-actions button', [
    'min-height',
    'padding',
    'border',
    'border-radius',
    'background',
    'color',
    'font-size',
    'font-weight',
  ])
  same(
    modal,
    '.gladoffice-dialog-actions .gladoffice-dialog-primary',
    '.gladoffice-dialog-actions .gladoffice-dialog-primary',
    ['border-color', 'background', 'color', 'font-weight'],
  )
  expect(modal.get('.gladoffice-dialog-actions .gladoffice-dialog-primary')!.background).toBe(
    'var(--accent)',
  )
})

/** the artboard's dialogs built on Modal */
const dir = path('..')
const dialogs = ['dialogs', 'panels', 'print', 'toolbar'].flatMap((sub) =>
  readdirSync(`${dir}/${sub}`)
    .filter((f) => f.endsWith('.svelte'))
    .map((f) => `${sub}/${f}`)
    .filter((f) => read(`../${f}`).includes("from '../ui/Modal.svelte'")),
)

it('the artboard dialogs put their primary last in the shared actions row and draw no frame of their own', () => {
  expect(dialogs.length).toBeGreaterThanOrEqual(12)
  for (const file of [...dialogs, 'dialogs/ExportFooter.svelte']) {
    const source = read(`../${file}`)
    const markup = source.slice(0, source.indexOf('<style>'))
    for (const at of markup.matchAll(/gladoffice-dialog-primary/g)) {
      // no other button between the primary and the end of its row; the other branches of
      // its {#if} are never shown beside it
      const rest = markup
        .slice(at.index!)
        .replace(/^((?:(?!\{[#:/])[^])*)\{:else[^]*?\{\/if\}/, '$1')
      expect(rest.slice(0, rest.indexOf('</div>')), file).not.toContain('<button')
      expect(
        markup.slice(0, at.index!).lastIndexOf('gladoffice-dialog-actions'),
        file,
      ).toBeGreaterThan(-1)
    }
    // the old filled buttons and footers that fought the frame are gone
    const css = style(source)
    expect(css, file).not.toMatch(
      /background-color: var\(--color-brand-600\);[^}]*color: var\(--color-on-brand\)/,
    )
    expect(css, file).not.toMatch(/\.actions \{/)
  }
})

it('the choice dialog states the shared frame and title', () => {
  const overlay = rules(style(read('../dialogs/ChoiceDialog.svelte')), '.artboard-choice')
  same(overlay, '.artboard-choice', '.gladoffice-dialog', [
    'padding',
    'border',
    'border-radius',
    'background',
    'box-shadow',
  ])
  same(overlay, '.choice-title', '.gladoffice-dialog-title', [
    'font-size',
    'font-weight',
    'line-height',
  ])
  same(overlay, '.choice-head', '.gladoffice-dialog-header', ['display', 'align-items', 'gap'])
  // the close is the editor's 28px icon button (no CSS of its own in the first-open bundle)
  expect(read('../dialogs/ChoiceDialog.svelte')).toMatch(
    /<IconBtn\s+small\s+class="gladoffice-dialog-close"/,
  )
  same(overlay, '.choices', '.gladoffice-dialog-actions', [
    'display',
    'flex-wrap',
    'justify-content',
    'gap',
  ])
  const choice = overlay.get('.choice')!
  expect(choice['min-height']).toBe('32px')
  expect(choice['border-radius']).toBe('var(--radius-md)')
  expect(overlay.get('.choice.primary')!.background).toBe('var(--accent)')
})

it("the large artboard modal is the gallery frame's size", () => {
  const gallery = rules(read('../../../../ui/src/gallery-dialog.css')).get('dialog.gallery-dialog')!
  // the rule lives in the lazy Resize dialog, not in Modal's first-open CSS
  expect(modal.has('.modal-large')).toBe(false)
  const large = rules(style(read('../dialogs/ResizeDialog.svelte'))).get(
    '.artboard-modal.modal-large',
  )
  expect(large).toBeTruthy()
  expect(large!.width).toBe(gallery.width)
  expect(large!.height).toBe(gallery.height)
})
