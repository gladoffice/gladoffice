// SPDX-License-Identifier: Apache-2.0
// The Audio dialogs on the shared dialog frame (docs/spec/shell.md, UI consistency › One dialog
// frame; packages/ui/src/dialog-frame.css, which the shell loads): their markup takes the
// frame's classes and no local rule draws the frame again. jsdom lays nothing out, so the
// rules are read from the styles.
import { flushSync } from 'svelte'
import { describe, expect, it } from 'vitest'
import editor from '../src/AudioEditor.svelte?raw'
import bitrate from '../src/BitrateDialog.svelte?raw'
import effect from '../src/EffectDialog.svelte?raw'
import { click, open, setup, sine, soundFile, ui } from './harness'

setup()

const style = (source: string) => source.slice(source.indexOf('<style>'))
/** the declarations of the first rule whose selector contains `selector` */
function rule(source: string, selector: string): string {
  const at = source.indexOf(selector)
  expect(at, selector).toBeGreaterThanOrEqual(0)
  const brace = source.indexOf('{', at)
  return source.slice(brace + 1, source.indexOf('}', brace))
}

describe('Audio dialog frame', () => {
  for (const [name, source] of Object.entries({ effect, bitrate })) {
    it(`the ${name} dialog takes the frame: a title bar with a close button, actions with the primary last`, () => {
      expect(source).toMatch(/class="au-dialog gladoffice-dialog gladoffice-form"/)
      expect(source).toContain('class="gladoffice-dialog-header"')
      expect(source).toMatch(/<h2 class="gladoffice-dialog-title"/)
      expect(source).toMatch(/class="gladoffice-dialog-close"/)
      // named Close for screen readers and reachable from the keyboard
      expect(source).toMatch(/class="gladoffice-dialog-close"\s+aria-label=\{/)
      expect(source).not.toMatch(/gladoffice-dialog-close"\s+aria-hidden/)
      const at = source.indexOf('class="gladoffice-dialog-actions"')
      expect(at).toBeGreaterThan(0)
      const actions = source.slice(at, source.indexOf('</div>', at))
      // the primary is the last button of the row, so it sits at the end edge
      const primary = actions.lastIndexOf('gladoffice-dialog-primary')
      expect(primary).toBeGreaterThan(0)
      expect(actions.slice(primary)).not.toContain('<button')
      // no look of the editor's own buttons on the actions
      expect(actions).not.toMatch(/au-button|au-primary/)
    })

    it(`the ${name} dialog carries no rule that fights the frame`, () => {
      const css = style(source)
      expect(rule(css, '.au-dialog {')).not.toMatch(
        /padding|border|background|box-shadow|color:|display|gap/,
      )
      // no title size, no footer row and no spacer of its own
      expect(css).not.toMatch(/\bh2 \{|\.au-actions|\.au-spacer|\.au-form/)
    })
  }

  it('the effect dialog orders Preview, Cancel and the primary Apply', () => {
    const actions = effect.slice(effect.indexOf('class="gladoffice-dialog-actions"'))
    const order = ['dialog.effect.preview', 'dialog.effect.cancel', 'dialog.effect.apply'].map(
      (command) => actions.indexOf(command),
    )
    expect(order.every((at) => at > 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('the editor draws no primary button of its own, and the coarse rule reaches the actions', () => {
    expect(style(editor)).not.toContain('au-primary')
    expect(style(editor)).toContain('.au-editor :global(.gladoffice-dialog-actions button),')
  })

  it("the effect dialog's close button is Cancel: the sound stays as it was", async () => {
    const ctx = await open(soundFile([sine(440, 2, 0.2)]))
    click('effect.gain')
    const dialog = ui.host.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.classList.contains('gladoffice-dialog')).toBe(true)
    // the title bar: the effect's name, then the close button, both before the body
    const header = dialog.querySelector('.gladoffice-dialog-header')!
    expect(header.querySelector('h2')!.textContent).toBe('Gain')
    expect(header.lastElementChild!.classList.contains('gladoffice-dialog-close')).toBe(true)
    dialog.querySelector<HTMLButtonElement>('.gladoffice-dialog-close')!.click()
    flushSync()
    expect(ui.host.querySelector('[role="dialog"]')).toBeNull()
    expect(ctx.onDirty).not.toHaveBeenCalled()
  })
})
