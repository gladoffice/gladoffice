// SPDX-License-Identifier: Apache-2.0
// Raw colours in UI chrome (docs/spec/quality.md, Theme).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rawColors } from '../check-theme-colors.mjs'

test('a raw colour in a declaration is refused in every notation CSS has', () => {
  for (const value of [
    '#fff',
    '#ff000080',
    'rgb(0 0 0)',
    'hsla(0, 0%, 0%, 0.5)',
    'oklch(0.5 0.1 20)',
    'hwb(0 0% 0%)',
    'color(display-p3 1 0 0)',
    'white',
    '1px solid Red',
    'linear-gradient(black, transparent)',
  ])
    assert.deepEqual(rawColors('a.css', `.a {\n  border: ${value};\n}`), [2], value)
  assert.deepEqual(rawColors('a.css', '* { color: #ff0000 }'), [1])
  assert.deepEqual(rawColors('a.css', '.a {\n  background:\n    var(--a),\n    white;\n}'), [4])
})

test('tokens, their definitions, comments, names and selectors are no raw colour', () => {
  for (const css of [
    '.a { color: var(--white); background: transparent; fill: currentColor }',
    ':root {\n  --accent: #123456;\n  --shadow:\n    0 1px 2px\n    rgb(0 0 0 / 10%);\n}',
    '/* white: #fff\n   color: black; */\n.a { color: var(--fg) }',
    '#fade:hover, a:not(.red):focus { color: var(--fg) }',
    '.a { background: color-mix(in oklab, var(--a), var(--b)); font-family: "Arial Black" }',
    '.a { animation: tan-line 1s; transition: background-color 1s; mask: url("white.svg") }',
  ])
    assert.deepEqual(rawColors('a.css', css), [], css)
})

test('a Svelte file is read inside its style block only, one on a single line too', () => {
  const file = '<div style="color:#123456">white: red;</div>\n'
  assert.deepEqual(rawColors('A.svelte', file), [])
  assert.deepEqual(rawColors('A.svelte', `${file}<style>.q { color: #abcdef }</style>`), [2])
  const head = '<svelte:head>\n  <style>\n    .h { color: #abcdef }\n  </style>\n</svelte:head>\n'
  assert.deepEqual(rawColors('A.svelte', head), [3])
  assert.deepEqual(rawColors('A.svelte', `${file}<style>\n.z { background: white }\n</style>`), [3])
})
