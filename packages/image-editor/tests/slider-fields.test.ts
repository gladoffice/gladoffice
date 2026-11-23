// SPDX-License-Identifier: Apache-2.0
// Slider fields everywhere (docs/spec/image-editor.md, Options bar and Look): every slider with
// a number in the editor is the shared slider field (@gladoffice/ui/svelte/SliderField.svelte),
// whose arrow opens the slider; no component draws a bare range input beside a number.
import { expect, it } from 'vitest'

const sources = import.meta.glob<string>('../src/**/*.svelte', { query: '?raw', import: 'default', eager: true })
const source = (path: string) => {
  const text = sources[`../src/${path}`]
  expect(text, path).toBeTypeOf('string')
  return text!
}

/** the files that keep their own slider: converted elsewhere (text) or not an option pair (Quality, Batch) */
const OWN_SLIDER = new Set(['text/TextOptions.svelte', 'formats/Quality.svelte', 'batch/BatchDialog.svelte'])

const OPTIONS = [
  'editor/OptionsBar.svelte',
  'editor/ToolOptions.svelte',
  'tools/BrushSize.svelte',
  'tools/retouch/RetouchOptions.svelte',
  'tools/select/MagneticOptions.svelte',
  'tools/select/CropOptions.svelte',
  'tools/paint/BucketOptions.svelte',
  'tools/paint/GradientOptions.svelte',
  'tools/paint/DabOptions.svelte',
  'warp/LiquifyOptions.svelte',
]
const DIALOGS = [
  'adjust/Sliders.svelte',
  'adjust/BlackWhite.svelte',
  'adjust/ColorBalance.svelte',
  'adjust/Threshold.svelte',
  'filters/FilterDialog.svelte',
  'layers/LayerStyle.svelte',
  'rotate/RotateAngle.svelte',
  'editor/LayersColumn.svelte',
]

it('every slider of the options bar is a slider field', () => {
  for (const path of OPTIONS) {
    const text = source(path)
    expect(text, path).toContain('SliderField')
    expect(text, path).not.toMatch(/type="range"/)
  }
})

it("every slider of the editor's dialogs is a slider field", () => {
  for (const path of DIALOGS) {
    const text = source(path)
    expect(text, path).toContain('SliderField')
    expect(text, path).not.toMatch(/type="range"/)
  }
  // and no other component of the editor has a range input of its own
  const others = Object.keys(sources)
    .map((key) => key.slice('../src/'.length))
    .filter((path) => !OWN_SLIDER.has(path) && /type="range"/.test(sources[`../src/${path}`]!))
  expect(others).toEqual([])
})
