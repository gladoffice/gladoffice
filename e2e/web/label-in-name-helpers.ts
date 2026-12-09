// SPDX-License-Identifier: Apache-2.0
// Label in name (WCAG 2.5.3; docs/spec/accessibility.md, Names, roles and states): the check that
// a control's accessible name starts with the text it shows, shared by the push-tier spec
// (label-in-name.spec.ts) and the release scan (e2e/a11y/scan.spec.ts), and the controls both
// leave out.
import type { Frame, Page } from '@playwright/test'

/**
 * Buttons whose letters are a picture of what they do, not a label (WCAG 2.5.3, Understanding:
 * symbolic text): their name need not contain "ab" or "1 2 3". Each selector says which.
 */
export const pictographs = [
  // Docs and Sheets: Bold B, Italic I, Underline U, Strikethrough ab
  '[data-command="home.bold"]',
  '[data-command="home.italic"]',
  '[data-command="home.underline"]',
  '[data-command="home.strike"]',
  // Docs: the Numbering button's 1 2 3
  '[data-command="home.numbering"]',
  // Sheets: Orientation's slanted ab, Increase and Decrease decimal's .0 and .00
  'button[data-tip="Orientation"]',
  'button[data-tip="Increase decimal"]',
  'button[data-tip="Decrease decimal"]',
  // Sheets: Font color's A over its colour bar
  '[data-command="ribbon.widget:font-color"]',
  // Music: the Triplet button's 3
  '[data-command="music.triplet"]',
  // Image: Layer style's fx, the effects symbol
  '[data-command="image.layers.style"]',
  // a button that shows its current value, not a label, as a select does: Sheets' font and
  // number format boxes, SVG Vector's paint buttons (the colour's code and opacity)
  '.select-like',
  '.paint-trigger',
  // any combobox: it shows the value chosen, as a native select does (Home's recent sort, the
  // image's Blend mode, Music's pickers; packages/ui LazySelect and MenuSelect)
  '[role="combobox"]',
  // a template card shows the template itself, its own text included (document content); its
  // name is the template's title
  '.template-card',
  '.strip-item a',
]

/** a control whose name does not contain its visible text */
interface Mismatch {
  name: string
  text: string
  html: string
}

/**
 * The controls under `root` (in `scope`, the page or an editor's frame) that are named by
 * `aria-label` or `aria-labelledby` and show text their name does not start with (a number
 * shown, a value, need only be in it). Text in an
 * `aria-hidden` part counts only when it is all the control shows (Home's format bubbles);
 * letters and digits are compared, case and punctuation aside, as speech input does.
 * Document content (an editable page, a canvas, a sandboxed frame) is left out.
 */
export function nameMismatches(scope: Page | Frame, root = 'body'): Promise<Mismatch[]> {
  return scope.evaluate(
    ({ root, skip }) => {
      const roles = [
        'button',
        'link',
        'menuitem',
        'menuitemcheckbox',
        'menuitemradio',
        'tab',
        'checkbox',
        'radio',
        'switch',
        'option',
        'treeitem',
      ]
      const controls = [
        'a[href]',
        'button',
        'summary',
        ...roles.map((role) => `[role="${role}"]`),
      ].join(',')
      const norm = (text: string) =>
        text
          .normalize('NFKC')
          .toLocaleLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, '')
      const shown = (node: Element) =>
        node instanceof HTMLElement || node instanceof SVGElement
          ? node.checkVisibility({ opacityProperty: true, visibilityProperty: true })
          : false
      /** the text the control shows; `hidden` also reads its aria-hidden parts */
      const textOf = (control: Element, hidden: boolean): string => {
        let out = ''
        const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const parent = node.parentElement
          if (!parent || !shown(parent)) continue
          if (
            !hidden &&
            parent.closest('[aria-hidden="true"]') !== control.closest('[aria-hidden="true"]')
          )
            continue
          if (parent.closest('style, script, svg title')) continue
          out += ` ${node.textContent ?? ''}`
        }
        return out.trim()
      }
      const nameOf = (control: Element): string | undefined => {
        const ids = control.getAttribute('aria-labelledby')
        if (ids)
          return ids
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent ?? '')
            .join(' ')
        return control.getAttribute('aria-label') ?? undefined
      }
      const out: { name: string; text: string; html: string }[] = []
      for (const base of document.querySelectorAll(root))
        for (const control of base.querySelectorAll(controls)) {
          if (!shown(control) || control.matches(skip)) continue
          if (control.closest('[contenteditable="true"], iframe[sandbox], [inert]')) continue
          const name = nameOf(control)
          if (name === undefined) continue
          const text = textOf(control, false) || textOf(control, true)
          const shows = norm(text)
          // a number shown (a zoom percentage, a bar, voice or scene number) is a value: the
          // name says what it is first ("Zoom level 100%", "Bar 3"); any other text starts it
          if (
            !shows ||
            (/^\p{N}+$/u.test(shows) ? norm(name).includes(shows) : norm(name).startsWith(shows))
          )
            continue
          out.push({ name, text, html: control.outerHTML.slice(0, 200) })
        }
      return out
    },
    { root, skip: pictographs.join(',') },
  )
}
