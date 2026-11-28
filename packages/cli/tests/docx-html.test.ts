// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

it('links Word endnotes to their lowercase Roman labels in HTML', async () => {
  const input = join(__dirname, '../../../fixtures/docs/12-footnotes-endnotes.docx')
  const out = join(tempDir(), 'notes.html')
  const result = await run(['convert', input, '--to', 'html', '--out', out, '--json'])
  expect(result.code).toBe(0)
  const html = readFileSync(out, 'utf8')
  for (const label of ['i', 'ii', 'iii']) {
    expect(html).toContain(`<sup id="ref-${label}"><a href="#note-${label}">${label}</a></sup>`)
    expect(html).toContain(`<li id="note-${label}">`)
  }
})
