// SPDX-License-Identifier: Apache-2.0
/** A page break ending a paragraph has one line (docs/spec/docs-word-fidelity.md, section 4). */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const css = readFileSync(join(__dirname, '../src/renderer/styles.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
)

it('the caret separator before a leading break line takes no line', () => {
  const m = /([^{}]*\.ProseMirror-separator[^{]*\.doc-br-line[^{]*)\{([^}]*)\}/.exec(css)
  expect(m, 'separator rule').not.toBeNull()
  expect(m![2]).toMatch(/display:\s*none/)
  const host = document.createElement('div')
  host.className = 'doc-page'
  // 3401.0overseasarrivals: a paragraph opening with a w:br before its bold heading
  host.innerHTML =
    '<p><span><img class="ProseMirror-separator"><span class="doc-br-line"><br></span></span>x</p>' +
    '<p><span>x<img class="ProseMirror-separator"><br></span></p>'
  document.body.appendChild(host)
  try {
    const seps = Array.from(host.querySelectorAll('img.ProseMirror-separator'))
    expect(seps.map((s) => s.matches(m![1].trim()))).toEqual([true, false])
  } finally {
    host.remove()
  }
})

it('the phantom line after a page break inside nested run marks is hidden', () => {
  const m = /([^{}]*br\.doc-page-br \+ br\.ProseMirror-trailingBreak[^{]*)\{([^}]*)\}/.exec(css)
  expect(m, 'phantom rule').not.toBeNull()
  const selectors = m![1]
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
  const host = document.createElement('div')
  host.className = 'doc-page'
  // an italic run's mark wraps the break's span (policing_ara_technical_report_2025_fr: the
  // second line pushed the break paragraph off the cover page into a blank page of its own)
  host.innerHTML =
    '<p><em><span><br class="doc-page-br"></span></em><br class="ProseMirror-trailingBreak"></p>' +
    '<p><em><span>text<br></span></em><br class="ProseMirror-trailingBreak"></p>'
  document.body.appendChild(host)
  try {
    const phantoms = Array.from(host.querySelectorAll('br.ProseMirror-trailingBreak'))
    expect(phantoms.map((br) => selectors.some((sel) => br.matches(sel)))).toEqual([true, false])
  } finally {
    host.remove()
  }
})
