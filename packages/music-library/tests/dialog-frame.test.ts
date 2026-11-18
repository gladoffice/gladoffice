// SPDX-License-Identifier: Apache-2.0
// The library's dialog takes the shared dialog frame (docs/spec/shell.md, UI consistency).
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const source = readFileSync(new URL('../src/MusicLibrary.svelte', import.meta.url), 'utf8')
const markup = source.slice(source.lastIndexOf('</script>'), source.indexOf('<style>'))
const css = source.slice(source.indexOf('<style>'))
/** the declarations of the rule whose selector is exactly `selector` */
const rule = (selector: string) => {
  const at = css.indexOf(`\n  ${selector} {`)
  expect(at, selector).toBeGreaterThanOrEqual(0)
  return css.slice(at, css.indexOf('}', at))
}

it('music-library: the library uses the shared dialog frame', () => {
  expect(markup).toMatch(/<dialog\s+class="gladoffice-dialog music-library"/)
  expect(markup).toMatch(/class="gladoffice-dialog-header ml-header"/)
  expect(markup).toMatch(/<h2[^>]*class="gladoffice-dialog-title"/)
  expect(markup).toMatch(
    /class="gladoffice-dialog-close"\s+aria-label=\{t\('close'\)\}[^<]*><\/button>/,
  )
})

it('music-library: no local rule fights the frame', () => {
  expect(rule('.music-library')).not.toMatch(/border|background|box-shadow|font-size|color/)
  expect(css).not.toContain('::backdrop')
  expect(css).not.toMatch(/\n {2}h2 \{/)
  expect(css).not.toContain('.ml-icon-button')
})
