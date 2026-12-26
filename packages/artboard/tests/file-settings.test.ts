// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { exportPptx, importPptx } from '@gladoffice/pptx-artboard'
import { footerOf } from '../src/footer/footer'
import { createDocument } from '../src/model'

it.each([
  [
    '09-transitions-animations',
    4,
    { transition: { effect: 'cover', duration: 750 }, advanceAfter: 6000 },
  ],
  ['10-notes-sections-links', 1, { notes: expect.stringContaining('Welcome everyone.') }],
  ['12-cjk-rtl-4x3', 1, { width: 1440, height: 1080 }],
  [
    '01-masters-layouts',
    2,
    { footer: 'Harbour Logistics · Quarterly review', number: true, date: { auto: true } },
  ],
] as const)('shows the saved slide settings in %s', async (name, n, expected) => {
  const { doc } = await importPptx(
    new Uint8Array(
      readFileSync(join(import.meta.dirname, '../../../fixtures/slides', name + '.pptx')),
    ),
  )
  const page = doc.pages[n - 1]!
  expect('footer' in expected ? footerOf(page) : 'width' in expected ? doc : page).toMatchObject(
    expected,
  )
})
it('opens a slide with a solid background', async () => {
  const doc = createDocument({ name: 'Review', width: 1440, height: 1080 })
  doc.pages[0]!.background = '#123456'
  const opened = await importPptx((await exportPptx(doc)).bytes)
  expect(opened.doc.pages[0]!.background).toBe('#123456')
})
