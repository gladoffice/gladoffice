// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { createBlankPptx, getSlideHidden, openPptx } from '@gladoffice/pptx-engine'
import { runTxn } from '../src/ops/executor'
import '../src/ops/index'

it('setHidden refuses a value that is not true or false, and leaves the slide hidden', async () => {
  const opened = await openPptx(await createBlankPptx())
  const target = { slide: 0 }
  expect(runTxn(opened, { ops: [{ op: 'setHidden', target, hidden: true }] }).applied).toBe(true)
  for (const wrong of [{ hidden: 'true' }, { hide: true }])
    expect(runTxn(opened, { ops: [{ op: 'setHidden', target, ...wrong }] }).applied).toBe(false)
  expect(getSlideHidden(opened.deck.slides[0]!)).toBe(true)
})
