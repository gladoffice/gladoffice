// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Units inside number fields (docs/spec/shell.md, UI consistency › Units inside number fields):
// every number for a size shows px, a share %, an angle °, a time ms, inside the field; a typed
// value with a unit converts to the field's.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { size } from '../src/packs/size'
import { clickMenu, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** the unit drawn inside a field: the text of its description */
const unitOf = (input: Element | null) =>
  document.getElementById(input?.getAttribute('aria-describedby') ?? '')?.textContent

const sources = import.meta.glob<string>('../src/**/*.svelte', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** slider fields of plain counts and levels, and the options bar's plain lengths (owner,
 *  2026-12-07: a narrow toolbar shows no unit for a length), which have no unit */
const UNITLESS = new Set([
  'tools/BrushSize.svelte: ',
  "tools/select/MagneticOptions.svelte: ctx.t('width')",
  "pixel/PencilOptions.svelte: ctx.t('size')",
  "warp/LiquifyOptions.svelte: ctx.t('size')",
  "tools/select/MagneticOptions.svelte: ctx.t('frequency')",
  "adjust/Threshold.svelte: ctx.t('level')",
  'adjust/ColorBalance.svelte: ctx.t(key)',
])
/** the number inputs that stay plain: counts, levels and page numbers, not sizes */
const PLAIN_NUMBERS: Record<string, number> = {
  'adjust/Levels.svelte': 5,
  'tools/paint/ShapeOptions.svelte': 2,
  'tools/select/CropOptions.svelte': 2,
  'animation/FrameStrip.svelte': 1,
  'formats/PdfPage.svelte': 1,
}

describe('units inside number fields', () => {
  it("image: the text tool's font size shows px", async () => {
    const { $ } = mountEditor()
    await press('t')
    await waitFor(() => expect($('[data-pe-font-size]')).not.toBeNull(), { timeout: 5000 })
    expect(unitOf($('[data-pe-font-size]'))).toBe('px')
  })

  it("the brush's size in the options bar shows no unit, its opacity and hardness %", async () => {
    const { $ } = mountEditor()
    await press('b')
    await waitFor(() => expect($('[data-pe-size-field]')).not.toBeNull(), { timeout: 5000 })
    expect(unitOf($('[data-pe-size-field]'))).toBeUndefined()
    expect(unitOf($('[data-pe-opacity]'))).toBe('%')
    expect(unitOf($('[data-pe-hardness]'))).toBe('%')
  })

  it('every slider field names its unit, but for counts and levels', () => {
    const missing: string[] = []
    for (const [path, text] of Object.entries(sources))
      for (const [block] of text.matchAll(/<SliderField\b[\s\S]*?\/>/g)) {
        const field = `${path.slice('../src/'.length)}: ${/label=\{([^}]*)\}/.exec(block)?.[1] ?? ''}`
        if (!/\bunit=|\{unit\}/.test(block) && !UNITLESS.has(field)) missing.push(field)
      }
    expect(missing).toEqual([])
  })

  it('only counts, levels and page numbers stay plain number inputs', () => {
    const plain = Object.fromEntries(
      Object.entries(sources)
        .map(
          ([path, text]) =>
            [path.slice('../src/'.length), text.match(/type="number"/g)?.length ?? 0] as const,
        )
        .filter(([, count]) => count > 0),
    )
    expect(plain).toEqual(PLAIN_NUMBERS)
  })

  it('Image size shows px and %, and a typed unit converts', async () => {
    const doc = new PictureDoc(40, 20, solid(40, 20, [200, 0, 0, 255]))
    const { $ } = mountEditor({ doc, packs: [size] })
    await clickMenu($, 'image')
    await fireEvent.click($('[data-pe-command-imageSize]')!)
    await waitFor(() => expect($('[data-pe-size-width]')).not.toBeNull(), { timeout: 10_000 })
    const width = $<HTMLInputElement>('[data-pe-size-width]')!
    expect([
      unitOf(width),
      unitOf($('[data-pe-size-height]')),
      unitOf($('[data-pe-size-percent]')),
    ]).toEqual(['px', 'px', '%'])
    await fireEvent.input(width, { target: { value: '0.5in' } })
    expect($<HTMLInputElement>('[data-pe-size-height]')!.value).toBe('24')
    expect($<HTMLInputElement>('[data-pe-size-percent]')!.value).toBe('120')
  })
})
