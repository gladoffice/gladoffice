// SPDX-License-Identifier: Apache-2.0
// The Music dialogs on the shared dialog frame (docs/spec/shell.md, UI consistency › One dialog
// frame; packages/ui/src/dialog-frame.css, which the shell loads). The Chord and Transpose
// popovers are the dialogs; the lists of problems and shortcuts and the bar menu are not, and
// keep the menu look. jsdom lays nothing out, so the rules are read from the styles.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const src = resolve(dirname(fileURLToPath(import.meta.url)), '../src')
const read = (file: string) => readFileSync(resolve(src, file), 'utf8')
const css = read('music.css')

/** the declarations of the rule whose selector list is exactly `selector` */
function rule(selector: string): string {
  const at = css.indexOf(`\n${selector} {`)
  expect(at, selector).toBeGreaterThanOrEqual(0)
  return css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at))
}

describe('Music dialog frame', () => {
  for (const file of ['ChordEditor.svelte', 'Transpose.svelte']) {
    it(`${file} takes the frame: a title bar with a close button, actions with the primary last`, () => {
      const source = read(file)
      expect(source).toMatch(/class="music-popover[^"]*\bgladoffice-dialog\b/)
      expect(source).toContain('class="gladoffice-dialog-header"')
      expect(source).toMatch(/<h2 class="gladoffice-dialog-title" id=\{titleId\}>/)
      expect(source).toMatch(/class="gladoffice-dialog-close"/)
      // named Close for screen readers and reachable from the keyboard
      expect(source).toMatch(/class="gladoffice-dialog-close"\s+aria-label=\{t\('close'\)\}/)
      expect(source).not.toMatch(/gladoffice-dialog-close"\s+aria-hidden/)
      const at = source.indexOf('class="gladoffice-dialog-actions"')
      expect(at).toBeGreaterThan(0)
      const actions = source.slice(at, source.indexOf('</div>', at))
      const primary = actions.lastIndexOf('gladoffice-dialog-primary')
      expect(primary).toBeGreaterThan(0)
      // the primary is the last button, so it sits at the end edge in both directions
      expect(actions.slice(primary)).not.toContain('<button')
      // the frame's buttons: none of the toolbar's look on the actions
      expect(actions).not.toMatch(/music-tool|music-primary/)
      expect(source).not.toContain('music-popover-actions')
    })
  }

  it('the popover rule carries the position and size, the frame the look', () => {
    expect(rule('.music-popover,\n.music-menu')).not.toMatch(
      /padding|border:|border-radius|background|box-shadow/,
    )
    // the menu and the two lists keep the menu look
    expect(rule('.music-menu,\n.music-list-popover')).toMatch(/border-radius: var\(--radius-lg\)/)
    for (const marker of ['music-issue-list', 'music-shortcuts'])
      expect(read('MusicEditor.svelte')).toMatch(
        new RegExp(`class="music-popover music-list-popover ${marker}"`),
      )
  })

  it('the Music root states the on-accent colour the frame reads', () => {
    expect(css).toMatch(/\.gladoffice-music \{[^}]*--on-accent: var\(--kind-music-on-accent\);/)
    // the touch screen's 44 px reaches the actions of a popover
    expect(css).toContain('.music-popover .gladoffice-dialog-actions button')
  })
})
