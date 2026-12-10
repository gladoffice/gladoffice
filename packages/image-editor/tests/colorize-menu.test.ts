// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Filter › Colorize… (docs/spec/image-editor.md, Colorize), with the dialog mocked: it answers
// the model's a*b* (warm everywhere) and the strength.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { blank } from '../src/pixels'
import type { Pack } from '../src/tools/context'
import { at, boxMask, clickMenu, found, mountEditor, stubBrowser } from './harness'

const dialog = vi.hoisted(() => ({ strength: 100, opened: 0, answer: true }))
vi.mock('@gladoffice/cutout/upscale-dialog', () => ({
  openColorize: async () => {
    dialog.opened++
    return dialog.answer
      ? { strength: dialog.strength, ab: new Float32Array(2 * 512 * 512).fill(30) }
      : null
  },
}))

beforeEach(() => {
  stubBrowser()
  Object.assign(dialog, { strength: 100, opened: 0, answer: true })
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

/** 4 × 2, every pixel `rgb`, opaque */
function picture(rgb = [128, 128, 128]): PictureDoc {
  const base = blank(4, 2)
  for (let i = 0; i < base.data.length; i += 4) base.data.set([...rgb, 255], i)
  return new PictureDoc(4, 2, base)
}
/** a Filter menu command, as the filters pack brings them (the menu shows with a pack) */
const filters: Pack = {
  tools: [],
  panels: [],
  commands: [{ id: 'blurry', name: 'gaussianBlur', menu: 'filter', dialog: true, run: () => {} }],
}
const chroma = (rgba: number[]) => Math.max(...rgba.slice(0, 3)) - Math.min(...rgba.slice(0, 3))

describe('Colorize', () => {
  it('Filter › Colorize… colours the layer inside the selection in one undo step', async () => {
    const doc = picture()
    doc.selection = boxMask(4, 2, [0, 0, 2, 2])
    const { edit, $ } = mountEditor({ doc, packs: [filters] })
    await clickMenu($, 'filter')
    await fireEvent.click(await found($, '[data-pe-command-colorize]'))
    await waitFor(() => expect(doc.history.steps.length).toBe(1), { timeout: 10_000 })
    expect(doc.history.steps.map((s) => s.label)).toEqual(['Colorize'])
    expect(chroma(at(doc.layers[0]!.pixels, 0, 0))).toBeGreaterThan(20)
    expect(at(doc.layers[0]!.pixels, 3, 1)).toEqual([128, 128, 128, 255])
    await edit(() => doc.undo())
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([128, 128, 128, 255])
  })

  it('Cancel changes nothing', async () => {
    dialog.answer = false
    const doc = picture()
    const { $ } = mountEditor({ doc, packs: [filters] })
    await clickMenu($, 'filter')
    await fireEvent.click(await found($, '[data-pe-command-colorize]'))
    await waitFor(() => expect(dialog.opened).toBe(1))
    expect(doc.history.steps).toHaveLength(0)
  })

  it('colorize is disabled on a colour layer', async () => {
    const { $ } = mountEditor({ doc: picture([200, 100, 40]), packs: [filters] })
    await clickMenu($, 'filter')
    const row = await found($, '[data-pe-command-colorize]')
    expect(row.getAttribute('aria-disabled') === 'true' || row.hasAttribute('disabled')).toBe(true)
    expect(row.getAttribute('title')).toBe('The layer already has colour.')
  })

  it('a build without the colorize pack has no Colorize row', async () => {
    vi.stubEnv('GLADOFFICE_COLORIZE', 'off')
    const { $ } = mountEditor({ doc: picture(), packs: [filters] })
    await clickMenu($, 'filter')
    expect($('[data-pe-command-colorize]')).toBeNull()
  })
})
