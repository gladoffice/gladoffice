// SPDX-License-Identifier: Apache-2.0
// A text layer as a Photoshop type layer (docs/spec/image-editor.md, Tools › Text stays
// editable: Saving and Opening).
import { readPsd, type LayerTextData } from 'ag-psd'
import { describe, expect, it } from 'vitest'
import type { LayerData } from '../src/codec'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { familyOf, textFromPsd, textsFromXmp } from '../src/formats/psd-text'
import type { Layer } from '../src/pixels'
import type { Affine } from '../src/text/affine'
import type { TextSource } from '../src/text/commit'
import { psdOnly } from '../src/text/psd-only'
import { runsOf, type RunStyle } from '../src/text/runs'
import { solid } from './harness'

const A: RunStyle = {
  font: 'Noto Sans',
  size: 20,
  bold: false,
  italic: false,
  underline: false,
  color: '#112233',
}

/** what a text would lose drawn here, by the type layer it was opened from */
const own = (text: object) =>
  psdOnly({ text: {}, psdKept: { text: { text: 'Hi', ...text } } } as unknown as Layer)

describe('PSD type layers', () => {
  it("a text is the editor's own only where it holds every setting and its value, known or not", () => {
    const plain = [
      {},
      { style: { font: { name: 'Arial-BoldItalicMT' }, fontSize: 3, fauxBold: true } },
      { style: { fillColor: { r: 1, g: 2, b: 3 }, leading: 5, autoLeading: true, tracking: 0 } },
      { style: { strokeFlag: true, strokeColor: { r: 1, g: 2, b: 3 }, outlineWidth: 4 } },
      { warp: { style: 'arc', value: 20 }, antiAlias: 'crisp', superscriptSize: 0.5 },
      { paragraphStyle: { justification: 'left', firstLineIndent: 0, spaceAfter: 0 } },
    ]
    expect(plain.map(own)).toEqual(plain.map(() => false))
    const styles = [
      { fontBaseline: 1 },
      { fontBaseline: 2 },
      { kerning: 40 },
      { autoKerning: false },
      { tracking: 20 },
      { baselineShift: 2 },
      { horizontalScale: 0.8 },
      { autoLeading: false, leading: 30 },
      { fontCaps: 2 },
      { font: { name: 'HelveticaNeue-Light' } },
      { fillColor: { c: 1, m: 2, y: 3, k: 4 } },
      { inventedLater: 1 },
    ]
    const paragraphs = [
      { justification: 'center' },
      { firstLineIndent: 8 },
      { startIndent: 8 },
      { spaceBefore: 4 },
      { spaceAfter: 4 },
      { inventedLater: 1 },
    ]
    const foreign = [
      ...styles.flatMap((style) => [{ style }, { styleRuns: [{ length: 2, style }] }]),
      ...paragraphs.flatMap((style) => [
        { paragraphStyle: style },
        { paragraphStyleRuns: [{ length: 2, style }] },
      ]),
      { styleRuns: [{ length: 1, style: { strokeFlag: true } }] },
      { warp: { style: 'custom' } },
      { textPath: { data: { type: 2 } } },
      { antiAlias: 'none' },
      { inventedLater: 1 },
    ]
    expect(foreign.filter((text) => !own(text))).toEqual([])
  })

  it("a plain text of Photoshop's is the editor's own", () => {
    // as ag-psd reads one typed in Photoshop: a frame for a text on no path, a language, and
    // the hyphenation the user's paragraph panel had
    const style = {
      ...{ font: { name: 'ArialMT', script: 0, type: 1, synthetic: 0 }, fontSize: 48 },
      ...{ autoLeading: true, leading: 6, autoKerning: true, kerning: 0, dLigatures: false },
      ...{ baselineDirection: 1, language: 14, fillFirst: false, yUnderline: 0 },
      ...{ styleRunAlignment: 3, fillColor: { r: 185.99955, g: 89.71665, b: 89.71665 } },
    }
    const typed = {
      ...{ transform: [1, 0, 0, 1, 52, 73], left: 0, top: 0, right: 0, bottom: 0, index: 0 },
      ...{ gridding: 'none', antiAlias: 'sharp', orientation: 'horizontal' },
      warp: { style: 'none', value: 0, perspective: 0, perspectiveOther: 0, rotate: 'horizontal' },
      ...{ useFractionalGlyphWidths: true, superscriptSize: 0.583, superscriptPosition: 0.333 },
      ...{ subscriptSize: 0.583, subscriptPosition: 0.333, smallCapSize: 0.7 },
      ...{ shapeType: 'point', pointBase: [0, 0] },
      paragraphStyle: {
        ...{ justification: 'left', firstLineIndent: 0, startIndent: 0, endIndent: 0 },
        ...{ spaceBefore: 0, spaceAfter: 0, autoHyphenate: false, hyphenatedWordSize: 8 },
        ...{ preHyphen: 3, postHyphen: 3, consecutiveHyphens: 2, zone: 24 },
        ...{ wordSpacing: [0.8, 1, 1.33], letterSpacing: [0, 0, 0], glyphSpacing: [1, 1, 1] },
        ...{ autoLeading: 1.2, leadingType: 0, hanging: false, burasagari: false },
        ...{ kinsokuOrder: 0, everyLineComposer: false },
      },
      style,
      styleRuns: [{ length: 2, style }],
      textPath: { data: { textRange: [-1, -1], pathData: { 7: false, spacing: -1 } } },
    }
    expect(own(typed)).toBe(false)
    // a text box's frame
    expect(
      own({ ...typed, textPath: { data: { type: 1, frameMatrix: [1, 0, 0, 1, 0, 0] } } }),
    ).toBe(false)
    // optical kerning shows
    expect(own({ ...typed, style: { ...style, autoKerning: false } })).toBe(true)
    // which way Latin letters stand shows in a vertical text only
    const vertical = { ...typed, orientation: 'vertical', styleRuns: [] }
    expect(own(vertical)).toBe(true)
    expect(own({ ...vertical, style: { ...style, baselineDirection: 2 } })).toBe(false)
  })

  it('PSD round trip of runs keeps the runs and the pixels', () => {
    const pixels = solid(40, 30, [0, 0, 0, 0])
    // the lettering's pixels: a block where the text was drawn
    for (let y = 6; y < 20; y++)
      for (let x = 4; x < 30; x++) pixels.data.set([17, 34, 51, 255], (y * 40 + x) * 4)
    const runs = [
      { text: 'one ', style: A },
      { text: 'two', style: { ...A, size: 28, bold: true, color: '#ff0000' } },
      { text: '\nthree', style: { ...A, italic: true, underline: true } },
    ]
    const source: TextSource = {
      spec: {
        x: 4,
        y: 5,
        value: 'one two\nthree',
        ...A,
        runs,
        box: { extra: { vertical: false, strokeWidth: 2, strokeColor: '#00ff00' }, css: '' },
      },
      box: [4, 6, 30, 20],
    }
    const layers: LayerData[] = [
      {
        name: 'Background',
        visible: true,
        opacity: 1,
        pixels: solid(40, 30, [255, 255, 255, 255]),
      },
      { name: 'one two', visible: true, opacity: 1, pixels, text: source },
    ]
    const back = decodePsd(encodePsd(layers, 40, 30, solid(40, 30, [255, 255, 255, 255])))
    const text = back.layers[1]!.text!
    expect(text).toBeDefined()
    expect(runsOf(text.spec)).toEqual(runs)
    expect(text.spec).toMatchObject({
      x: 4,
      y: 5,
      value: 'one two\nthree',
      font: 'Noto Sans',
      size: 20,
    })
    expect(text.spec.box.extra).toMatchObject({
      vertical: false,
      strokeWidth: 2,
      strokeColor: '#00ff00',
    })
    expect(text.box).toEqual([4, 6, 30, 20])
    // all of it is ours, as read back with every setting a type layer has
    expect(back.layers[1]!.psdKept!.text).toHaveProperty('paragraphStyle.zone')
    expect(psdOnly(back.layers[1] as Layer)).toBe(false)
    // the pixels as drawn
    expect([
      ...back.layers[1]!.pixels.data.subarray((10 * 40 + 10) * 4, (10 * 40 + 10) * 4 + 4),
    ]).toEqual([17, 34, 51, 255])
    expect(back.layers[1]!.pixels.data[3]).toBe(0)
  })

  /** the picture point of the text's anchor (its first baseline's start: 0.925 of the size below its place) through its transform */
  const anchorOf = (text: TextSource) => {
    const [a, b, c, d, e, f] = text.transform ?? [1, 0, 0, 1, 0, 0]
    const [x, y] = [text.spec.x, text.spec.y + 0.925 * text.spec.size]
    return [a * x + c * y + e, b * x + d * y + f].map((v) => Math.round(v * 1000) / 1000)
  }

  it("PSD round trip keeps a text's transform", () => {
    const pixels = solid(40, 30, [0, 0, 0, 0])
    for (let y = 6; y < 20; y++)
      for (let x = 4; x < 30; x++) pixels.data.set([17, 34, 51, 255], (y * 40 + x) * 4)
    // turned a quarter clockwise and flipped, about a point of its own
    const transform: Affine = [0, 1, 1, 0, 3, -2]
    const source: TextSource = {
      spec: { x: 4, y: 5, value: 'Hi', ...A, box: { extra: { vertical: false }, css: '' } },
      box: [4, 6, 30, 20],
      transform,
    }
    const layers: LayerData[] = [
      {
        name: 'Background',
        visible: true,
        opacity: 1,
        pixels: solid(40, 30, [255, 255, 255, 255]),
      },
      { name: 'Hi', visible: true, opacity: 1, pixels, text: source },
    ]
    const back = decodePsd(encodePsd(layers, 40, 30, solid(40, 30, [255, 255, 255, 255])))
      .layers[1]!.text!
    expect(back.spec).toMatchObject({ value: 'Hi', size: 20 })
    expect(back.transform!.slice(0, 4)).toEqual([0, 1, 1, 0])
    // drawn where it was: its anchor lands on the same picture point
    expect(anchorOf(back)).toEqual(anchorOf(source))
    // a text without a transform keeps none
    const plain = decodePsd(
      encodePsd(
        [layers[0]!, { ...layers[1]!, text: { ...source, transform: undefined } }],
        40,
        30,
        solid(40, 30, [255, 255, 255, 255]),
      ),
    )
    expect(plain.layers[1]!.text!.transform).toBeUndefined()
  })

  it('a text on a path reopens on its path from a PSD', () => {
    const pixels = solid(40, 30, [0, 0, 0, 0])
    // drawn with its box at (4, 6), its lettering since moved 2 px right
    for (let y = 6; y < 20; y++)
      for (let x = 6; x < 32; x++) pixels.data.set([17, 34, 51, 255], (y * 40 + x) * 4)
    const a = (x: number, y: number) => ({ x, y, in: null, out: null, smooth: false })
    const path = {
      path: {
        closed: false,
        anchors: [a(4, 20), { ...a(30, 20), in: [20, 10] as [number, number] }],
      },
      offset: 3,
    }
    const source: TextSource = {
      spec: { x: 4, y: 5, value: 'Hi', ...A, box: { extra: {}, css: '' }, path },
      box: [4, 6, 30, 20],
    }
    const plain: TextSource = {
      spec: { x: 4, y: 5, value: 'Ho', ...A, box: { extra: {}, css: '' } },
      box: [4, 6, 30, 20],
    }
    const layers: LayerData[] = [
      { name: 'Hi', visible: true, opacity: 1, pixels, text: source },
      { name: 'Ho', visible: true, opacity: 1, pixels: solid(40, 30, [0, 0, 0, 255]), text: plain },
    ]
    const back = decodePsd(encodePsd(layers, 40, 30, solid(40, 30, [255, 255, 255, 255])))
    // the path where the lettering is now: moved with it, its offset kept
    expect(back.layers[0]!.text!.spec.path).toEqual({
      path: { closed: false, anchors: [a(6, 20), { ...a(32, 20), in: [22, 10] }] },
      offset: 3,
    })
    expect(back.layers[1]!.text!.spec.path).toBeUndefined()
  })

  it('a Photoshop text on a path opens on its path, and keeps it when it is saved', () => {
    // as Photoshop 26 wrote it (ag-psd's test/read/text-path-26): an S of two segments
    const data: LayerTextData = {
      text: 'This is curved text',
      transform: [1, 0, 0, 1, 438, 281.23035],
      style: { fontSize: 100 },
      shapeType: 'box',
      boxBounds: [438, 281.23035, 1684, 937.89795],
      textPath: {
        bezierCurve: {
          controlPoints: [
            438, 529, 438, 529, 632, -39, 790, 545, 790, 545, 948, 1129, 1564, 987, 1684, 605,
          ],
        },
        data: {
          type: 2,
          frameMatrix: [1, 0, 0, 1, -438, -281.23035],
          textRange: [0.07689, 2],
          pathData: {},
        },
      },
    }
    const pixels = solid(20, 10, [0, 0, 0, 255])
    const { spec } = textFromPsd(data, { pixels })!
    expect(spec.frame).toBeUndefined()
    const { path, offset } = spec.path!
    expect(path.closed).toBe(false)
    const at = path.anchors.map((a) => [a.x, a.y, ...(a.in ?? []), ...(a.out ?? [])])
    const drawn = [
      [438, 529, 438, 529],
      [790, 545, 632, -39, 948, 1129],
      [1684, 605, 1564, 987],
    ]
    at.forEach((point, i) => point.forEach((v, k) => expect(v).toBeCloseTo(drawn[i]![k]!, 3)))
    // on the path's other side: point text at its anchor, not a paragraph in the path's box
    const flipped = structuredClone(data)
    flipped.textPath!.data!.pathData.reversed = true
    const point = textFromPsd(flipped, { pixels })!.spec
    expect([point.path, point.frame, point.x]).toEqual([undefined, undefined, 438])
    // t = 0.07689 on the first segment lies 10 px along it
    expect(offset).toBeGreaterThan(9)
    expect(offset).toBeLessThan(11)
    const layer: LayerData = {
      name: 'a',
      visible: true,
      opacity: 1,
      pixels,
      text: textFromPsd(data, { pixels })!,
      psdKept: { text: data },
    }
    const [back] = decodePsd(encodePsd([layer], 20, 10, pixels)).layers
    expect(back!.text!.spec.path).toEqual(spec.path)
    expect(back!.text!.spec.frame).toBeUndefined()
  })

  it("PSD round trip keeps a text's shadow", () => {
    const extra = {
      vertical: false,
      shadow: true,
      shadowX: 6,
      shadowY: -2,
      shadowBlur: 3,
      shadowColor: '#aa1100',
      shadowOpacity: 40,
    }
    const pixels = solid(40, 30, [0, 0, 0, 255])
    const text: TextSource = {
      spec: { x: 4, y: 5, value: 'Hi', ...A, box: { extra, css: '' } },
      box: [0, 0, 40, 30],
    }
    const layer = { name: 'Hi', visible: true, opacity: 1, pixels, text }
    const [back] = decodePsd(encodePsd([layer], 40, 30, pixels)).layers
    expect(back!.text!.spec.box.extra).toEqual(extra)
  })

  it("PSD round trip keeps a paragraph text's frame", () => {
    const pixels = solid(40, 30, [0, 0, 0, 0])
    for (let y = 6; y < 20; y++)
      for (let x = 4; x < 30; x++) pixels.data.set([17, 34, 51, 255], (y * 40 + x) * 4)
    const source: TextSource = {
      spec: {
        x: 4,
        y: 5,
        value: 'Hi there',
        ...A,
        box: { extra: {}, css: '' },
        frame: { width: 26, height: 20 },
      },
      box: [4, 6, 30, 20],
    }
    const bytes = encodePsd(
      [{ name: 'Hi', visible: true, opacity: 1, pixels, text: source }],
      40,
      30,
      solid(40, 30, [255, 255, 255, 255]),
    )
    // Photoshop's box text: the frame from the transform's origin, the box's top-left
    const psd = readPsd(bytes, { skipCompositeImageData: true, skipThumbnail: true })
    expect(psd.children![0]!.text).toMatchObject({ shapeType: 'box', boxBounds: [0, 0, 26, 20] })
    expect(psd.children![0]!.text!.transform!.slice(4)).toEqual([4, 5])
    const back = decodePsd(bytes).layers[0]!.text!.spec
    expect(back).toMatchObject({ x: 4, y: 5, frame: { width: 26, height: 20 } })
  })

  it("PSD round trip keeps a vertical paragraph text's columns", () => {
    const pixels = solid(60, 60, [0, 0, 0, 0])
    for (let y = 5; y < 50; y++)
      for (let x = 10; x < 50; x++) pixels.data.set([17, 34, 51, 255], (y * 60 + x) * 4)
    const source: TextSource = {
      spec: {
        x: 50,
        y: 5,
        value: '漢字漢字漢字',
        ...A,
        box: { extra: { vertical: true }, css: '' },
        frame: { width: 40, height: 45 },
      },
      box: [10, 5, 50, 50],
    }
    const bytes = encodePsd(
      [{ name: 'V', visible: true, opacity: 1, pixels, text: source }],
      60,
      60,
      solid(60, 60, [255, 255, 255, 255]),
    )
    // Photoshop sees point text; the frame is in the GladOffice record, so the columns come back here
    const psd = readPsd(bytes, { skipCompositeImageData: true, skipThumbnail: true })
    expect(psd.children![0]!.text!.shapeType).not.toBe('box')
    const back = decodePsd(bytes).layers[0]!.text!.spec
    expect(back).toMatchObject({ x: 50, y: 5, frame: { width: 40, height: 45 } })
    expect(back.box.extra.vertical).toBe(true)
  })

  it("PSD round trip keeps a text's warp", () => {
    const pixels = solid(40, 30, [0, 0, 0, 0])
    for (let y = 6; y < 20; y++)
      for (let x = 4; x < 30; x++) pixels.data.set([17, 34, 51, 255], (y * 40 + x) * 4)
    const warp = { style: 'flag' as const, bend: -30, h: 20, v: -10, vertical: true }
    const source: TextSource = {
      spec: { x: 4, y: 5, value: 'Hi', ...A, box: { extra: {}, css: '' }, warp },
      box: [4, 6, 30, 20],
    }
    const bytes = encodePsd(
      [{ name: 'Hi', visible: true, opacity: 1, pixels, text: source }],
      40,
      30,
      solid(40, 30, [255, 255, 255, 255]),
    )
    const psd = readPsd(bytes, { skipCompositeImageData: true, skipThumbnail: true })
    expect(psd.children![0]!.text!.warp).toMatchObject({
      style: 'flag',
      value: -30,
      perspective: 20,
      perspectiveOther: -10,
      rotate: 'vertical',
    })
    expect(decodePsd(bytes).layers[0]!.text!.spec.warp).toEqual(warp)
    // a style we do not draw opens unwarped
    const data = { ...psd.children![0]!.text!, warp: { style: 'cylinder' as const, value: 20 } }
    expect(textFromPsd(data, { pixels })!.spec.warp).toBeUndefined()
  })

  it('PSD round trip keeps a Photoshop warp we do not draw while the text is not redrawn', () => {
    const pixels = solid(40, 30, [0, 0, 0, 0])
    for (let y = 6; y < 20; y++)
      for (let x = 4; x < 30; x++) pixels.data.set([17, 34, 51, 255], (y * 40 + x) * 4)
    const cylinder = { style: 'cylinder' as const, value: 20, perspective: 0, perspectiveOther: 0 }
    const text = textFromPsd(
      { text: 'Hi', transform: [1, 0, 0, 1, 4, 20], style: { fontSize: 20 }, warp: cylinder },
      { pixels },
    )!
    expect(text.spec.warp).toBeUndefined()
    const bytes = encodePsd(
      [{ name: 'Hi', visible: true, opacity: 1, pixels, text }],
      40,
      30,
      solid(40, 30, [255, 255, 255, 255]),
    )
    const psd = readPsd(bytes, { skipCompositeImageData: true, skipThumbnail: true })
    expect(psd.children![0]!.text!.warp).toMatchObject({ style: 'cylinder', value: 20 })
  })

  it("a damaged GladOffice record in a PSD's XMP opens the texts as point text", () => {
    expect(textsFromXmp('<gladoffice:texts>%7B%22oops</gladoffice:texts>')).toEqual(new Map())
    expect(textsFromXmp(undefined)).toEqual(new Map())
    const bad = encodeURIComponent(
      JSON.stringify({ 1: { path: { closed: false, anchors: 'no' }, offset: 1 } }),
    )
    expect(textsFromXmp(`<gladoffice:texts>${bad}</gladoffice:texts>`)).toEqual(new Map())
  })

  it("a Photoshop type layer's turn becomes its text's transform", () => {
    // 10 pt scaled twice and turned a quarter clockwise, its anchor at (50, 60)
    const text = textFromPsd(
      { text: 'Hi', transform: [0, 2, -2, 0, 50, 60], style: { fontSize: 10 } },
      { pixels: solid(80, 80, [0, 0, 0, 0]) },
    )!
    expect(text.spec.size).toBe(20)
    expect(text.transform!.map((v) => Math.round(v * 1000) / 1000 + 0)).toEqual([
      0, 1, -1, 0, 110, 10,
    ])
    expect(anchorOf(text)).toEqual([50, 60])
    // a plain scale stays in the sizes, without a transform
    expect(
      textFromPsd(
        { text: 'Hi', transform: [2, 0, 0, 2, 50, 60], style: { fontSize: 10 } },
        { pixels: solid(80, 80, [0, 0, 0, 0]) },
      )!.transform,
    ).toBeUndefined()
    // a text layer past the canvas's left edge: its box from its whole lettering
    const past = {
      pixels: solid(80, 80, [0, 0, 0, 0]),
      outside: { x: -5, y: 10, pixels: solid(5, 4, [255, 0, 0, 255]) },
    }
    expect(
      textFromPsd({ text: 'Hi', transform: [1, 0, 0, 1, -5, 12], style: { fontSize: 10 } }, past)!
        .box,
    ).toEqual([-5, 10, 0, 14])
  })

  it('a Photoshop font name gives its family and style', () => {
    expect(familyOf('ArialMT')).toEqual({ family: 'Arial', bold: false, italic: false })
    expect(familyOf('Arial-BoldItalicMT')).toEqual({ family: 'Arial', bold: true, italic: true })
    expect(familyOf('TimesNewRomanPSMT').family).toBe('Times New Roman')
    expect(familyOf('SourceHanSansCN-Regular')).toEqual({
      family: 'Source Han Sans CN',
      bold: false,
      italic: false,
    })
    expect(familyOf('MyriadPro-Bold')).toEqual({ family: 'Myriad Pro', bold: true, italic: false })
    // a family name stays as it is
    expect(familyOf('Noto Sans').family).toBe('Noto Sans')
    expect(familyOf('SimSun').family).toBe('SimSun')
  })
})
