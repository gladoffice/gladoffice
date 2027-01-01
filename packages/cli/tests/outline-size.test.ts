// SPDX-License-Identifier: Apache-2.0
// The size of a deck made from a document's headings (docs/spec/conversions.md, 12).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createDocument } from '@gladoffice/artboard/utils/factory'
import { readGladFile, run, tempDir } from './helpers'

function plan(...more: string[]) {
  const dir = tempDir()
  const out = join(dir, 'out.glad')
  writeFileSync(join(dir, 'plan.md'), '# Plan\n\n## Why\n\n- one\n- two')
  const args = ['convert', join(dir, 'plan.md'), '--out', out, '--json', ...more]
  return { dir, out, made: () => run(args) }
}

it('--width 1080 --height 1920 makes a deck or a video for a phone', async () => {
  for (const to of ['glad', 'video']) {
    const { out, made } = plan('--to', to, '--width', '1080', '--height', '1920')
    const { code, stdout } = await made()
    expect(code, stdout).toBe(0)
    expect(await readGladFile(out)).toMatchObject({ width: 1080, height: 1920 })
  }
  const wide = plan('--to', 'glad')
  await wide.made()
  expect(await readGladFile(wide.out)).toMatchObject({ width: 1920, height: 1080 })
})

it('another size, a size for a website and one beside a template are refused', async () => {
  const phone = ['--width', '1080', '--height', '1920']
  const template = join(tempDir(), 'mine.json')
  writeFileSync(template, JSON.stringify(createDocument({ width: 1920, height: 1080 })))
  for (const wrong of [
    ['--to', 'glad', '--width', '1080'],
    ['--to', 'glad', '--width', '800', '--height', '600'],
    ['--to', 'site', ...phone],
    ['--to', 'glad', ...phone, '--template', template],
  ]) {
    const { code, json } = await plan(...wrong).made()
    expect(code, wrong.join(' ')).toBe(1)
    expect(json().reason ?? json().code).toBe('invalid_argument')
  }
})
