// SPDX-License-Identifier: Apache-2.0
// A text layer as a Photoshop type layer (docs/spec/image-editor.md, Tools › Text stays
// editable: Saving and Opening).
import { describe, expect, it } from 'vitest'
import type { LayerData } from '../src/codec'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { familyOf } from '../src/formats/psd-text'
import type { TextSource } from '../src/text/commit'
import { runsOf, type RunStyle } from '../src/text/runs'
import { solid } from './harness'

const A: RunStyle = { font: 'Noto Sans', size: 20, bold: false, italic: false, underline: false, color: '#112233' }

describe('PSD type layers', () => {
  it('PSD round trip of runs keeps the runs and the pixels', () => {
    const pixels = solid(40, 30, [0, 0, 0, 0])
    // the lettering's pixels: a block where the text was drawn
    for (let y = 6; y < 20; y++) for (let x = 4; x < 30; x++) pixels.data.set([17, 34, 51, 255], (y * 40 + x) * 4)
    const runs = [
      { text: 'one ', style: A },
      { text: 'two', style: { ...A, size: 28, bold: true, color: '#ff0000' } },
      { text: '\nthree', style: { ...A, italic: true, underline: true } },
    ]
    const source: TextSource = {
      spec: { x: 4, y: 5, value: 'one two\nthree', ...A, runs, box: { extra: { vertical: false, strokeWidth: 2, strokeColor: '#00ff00' }, css: '' } },
      box: [4, 6, 30, 20],
    }
    const layers: LayerData[] = [
      { name: 'Background', visible: true, opacity: 1, pixels: solid(40, 30, [255, 255, 255, 255]) },
      { name: 'one two', visible: true, opacity: 1, pixels, text: source },
    ]
    const back = decodePsd(encodePsd(layers, 40, 30, solid(40, 30, [255, 255, 255, 255])))
    const text = back.layers[1]!.text!
    expect(text).toBeDefined()
    expect(runsOf(text.spec)).toEqual(runs)
    expect(text.spec).toMatchObject({ x: 4, y: 5, value: 'one two\nthree', font: 'Noto Sans', size: 20 })
    expect(text.spec.box.extra).toMatchObject({ vertical: false, strokeWidth: 2, strokeColor: '#00ff00' })
    expect(text.box).toEqual([4, 6, 30, 20])
    // the pixels as drawn
    expect([...back.layers[1]!.pixels.data.subarray((10 * 40 + 10) * 4, (10 * 40 + 10) * 4 + 4)]).toEqual([17, 34, 51, 255])
    expect(back.layers[1]!.pixels.data[3]).toBe(0)
  })

  it('a Photoshop font name gives its family and style', () => {
    expect(familyOf('ArialMT')).toEqual({ family: 'Arial', bold: false, italic: false })
    expect(familyOf('Arial-BoldItalicMT')).toEqual({ family: 'Arial', bold: true, italic: true })
    expect(familyOf('TimesNewRomanPSMT').family).toBe('Times New Roman')
    expect(familyOf('SourceHanSansCN-Regular')).toEqual({ family: 'Source Han Sans CN', bold: false, italic: false })
    expect(familyOf('MyriadPro-Bold')).toEqual({ family: 'Myriad Pro', bold: true, italic: false })
    // a family name stays as it is
    expect(familyOf('Noto Sans').family).toBe('Noto Sans')
    expect(familyOf('SimSun').family).toBe('SimSun')
  })
})
