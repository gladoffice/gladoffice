// SPDX-License-Identifier: Apache-2.0
// The dialog's look (docs/spec/shell.md, UI consistency): the shared dialog frame.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const source = readFileSync(
  new URL('../src/RemoveBackgroundDialog.svelte', import.meta.url),
  'utf8',
)
const markup = source.slice(source.indexOf('</script>'), source.indexOf('<style>'))
const css = source.slice(source.indexOf('<style>'))

it('cutout: Remove background uses the shared dialog frame', () => {
  expect(markup).toMatch(/class="gladoffice-dialog cutout-panel"/)
  expect(markup).toMatch(/class="gladoffice-dialog-header[^"]*"/)
  expect(markup).toMatch(/<h2[^>]*class="gladoffice-dialog-title"/)
  // the close button: labelled, the × drawn by the frame
  expect(markup).toMatch(
    /class="gladoffice-dialog-close"[^>]*aria-label=\{t\('close'\)\}[^>]*><\/button>/,
  )
  // the actions: Cancel first, Apply (the primary, in the host's kind colour) last
  const actions = markup.slice(markup.indexOf('gladoffice-dialog-actions'))
  expect(actions.indexOf('cutout-secondary')).toBeLessThan(
    actions.indexOf('gladoffice-dialog-primary'),
  )
})

it('cutout: no local rule fights the frame', () => {
  for (const fight of [
    /\n {2}h2 \{/,
    /\n {2}button \{/,
    /\.cutout-close/,
    /\.cutout-(primary|secondary)/,
  ])
    expect(css).not.toMatch(fight)
  const panel = css.slice(css.indexOf('.cutout-panel {'))
  expect(panel.slice(0, panel.indexOf('}'))).not.toMatch(
    /padding:|border|background:|box-shadow:|font-size:/,
  )
})
