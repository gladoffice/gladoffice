// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Blur Background and Remove Scratches & Dust (docs/spec/image-editor.md, Blur Background and
// Remove Scratches & Dust). The cut-out model is a stub; the pictures are drawn here.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyImageOps, imageOpCatalogBody } from '../src/agent'
import { subject } from '../src/agent/cut-out'
import { PictureDoc } from '../src/doc'
import { filters } from '../src/packs/filters'
import removeScratches from '../src/filters/remove-scratches'
import { blurBackgroundFilter } from '../src/filters/blur-background'
import { runFilter, type FilterRequest } from '../src/filters/filter.worker'
import { filtered } from '../src/filters/run'
import { lensBlur } from '../src/photo/blur-background'
import { findDefects } from '../src/photo/scratches'
import { blank, type Pixels } from '../src/pixels'
import { damage, PH, psnr, PW, scene, share, starField } from './damaged-photo'
import { at, boxMask, clickMenu, mountEditor, press, solid, stubBrowser } from './harness'

const model = {
  sent: [] as Pixels[],
  answer: (p: Pixels): Uint8ClampedArray => new Uint8ClampedArray(p.width * p.height),
}
vi.mock('@gladoffice/cutout/subject', () => ({
  findSubject: async (p: Pixels) => {
    model.sent.push(p)
    return model.answer(p)
  },
}))

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  model.sent = []
})

const W = 60
const H = 40
const SUBJECT = [20, 10, 40, 30]

/** one-pixel black and white columns: fine detail that a blur turns grey */
function stripes(w = W, h = H): Pixels {
  const p = solid(w, h, [255, 255, 255, 255])
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x += 2) p.data.set([0, 0, 0, 255], (y * w + x) * 4)
  return p
}

/** the stripes with a red square, the subject */
function redSubject(): Pixels {
  const p = stripes()
  const [x0, y0, x1, y1] = SUBJECT as [number, number, number, number]
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) p.data.set([220, 20, 20, 255], (y * W + x) * 4)
  return p
}

const subjectMask = () => boxMask(W, H, SUBJECT)

function blurred(src: Pixels, values: Record<string, unknown>): Pixels {
  const def = blurBackgroundFilter({ width: W, height: H, data: subjectMask() })
  const out = blank(src.width, src.height)
  def.render({ ...def.defaults(), ...values } as never, def.data)(src, out)
  return out
}

/** the Filter menu's command ids, in order (lower case: HTML attribute names are) */
const filterRows = ($: (selector: string) => Element | null) =>
  [...$('[data-pe-menu="filter"]')!.querySelectorAll('*')].flatMap((row) =>
    [...row.attributes].flatMap((a) =>
      a.name.startsWith('data-pe-command-') ? [a.name.slice(16)] : [],
    ),
  )

/** how far a pixel is from grey: a stripe left unblurred is far, a blurred one near */
const contrast = (p: Pixels, x: number, y: number) =>
  Math.abs(at(p, x, y)[0]! - at(p, x + 1, y)[0]!)

describe('Blur Background', () => {
  it('lens blur spreads a bright point into a flat disc of its radius', () => {
    const p = solid(41, 41, [0, 0, 0, 255])
    p.data.set([255, 255, 255, 255], (20 * 41 + 20) * 4)
    const rgb = lensBlur(p, 6)
    const value = (x: number, y: number) => rgb[(y * 41 + x) * 3]!
    // flat inside the disc, nothing outside it
    expect(value(20, 20)).toBeGreaterThan(20)
    expect(value(25, 20)).toBeCloseTo(value(20, 20), 3)
    expect(value(20, 16)).toBeCloseTo(value(20, 20), 3)
    expect(value(27, 20)).toBe(0)
    expect(value(25, 25)).toBe(0)
    // a large blur runs on a reduced copy and still reaches about its radius
    const wide = lensBlur(p, 16)
    const far = (x: number, y: number) => wide[(y * 41 + x) * 3]!
    expect(far(32, 20)).toBeGreaterThan(0)
    expect(far(40, 40)).toBe(0)
  })

  it('blur background blurs the background, keeps the subject and bleeds no subject colour into it', () => {
    const src = redSubject()
    const out = blurred(src, { blur: 6, feather: 0 })
    expect(at(out, 30, 20)).toEqual([220, 20, 20, 255])
    expect(at(out, 20, 10)).toEqual([220, 20, 20, 255])
    expect(contrast(src, 6, 20)).toBe(255)
    expect(contrast(out, 6, 20)).toBeLessThan(40)
    // right beside the subject the background is grey, not red
    const [r, g, b, a] = at(out, 18, 20)
    expect(Math.abs(r! - g!)).toBeLessThan(3)
    expect(Math.abs(g! - b!)).toBeLessThan(3)
    expect(a).toBe(255)
  })

  it('blur the subject instead blurs the subject and keeps the background', () => {
    const src = stripes()
    const out = blurred(src, { blur: 6, feather: 0, blurSubject: true })
    expect(at(out, 6, 20)).toEqual(at(src, 6, 20))
    expect(at(out, 7, 20)).toEqual(at(src, 7, 20))
    expect(contrast(out, 30, 20)).toBeLessThan(40)
    // feather softens the edge: a background pixel next to the subject mixes in some blur
    const soft = blurred(src, { blur: 6, feather: 8, blurSubject: true })
    expect(contrast(soft, 18, 20)).toBeLessThan(255)
  })

  it('the cut-out mask of a picture larger than the model covers the whole picture', async () => {
    // the model sees 2048 × 16: its subject the left quarter
    const find = async (p: Pixels) =>
      Uint8ClampedArray.from({ length: p.width * p.height }, (_, q) =>
        q % p.width < p.width / 4 ? 255 : 0,
      )
    const mask = await subject(solid(4096, 32, [9, 9, 9, 255]), find)
    expect(mask[16 * 4096 + 10]).toBe(255)
    expect(mask[16 * 4096 + 2000]).toBe(0)
  })

  it('blur background spreads no subject colour into the background without feather', () => {
    const p = solid(W, H, [0, 0, 0, 255])
    const [x0, y0, x1, y1] = SUBJECT as [number, number, number, number]
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) p.data.set([255, 255, 255, 255], (y * W + x) * 4)
    const out = blurred(p, { blur: 6, feather: 0 })
    expect(at(out, x0 - 1, 20)[0]).toBeLessThanOrEqual(1)
    expect(at(out, x0, 20)[0]).toBe(255)
  })

  it('blur background runs in the filter worker with the mask as its data', async () => {
    let sent: FilterRequest | undefined
    class StubWorker {
      onmessage: ((event: { data: unknown }) => void) | null = null
      onerror = null
      onmessageerror = null
      postMessage(request: FilterRequest) {
        sent = request
        void runFilter(request).then((pixels) => this.onmessage?.({ data: { pixels } }))
      }
      terminate() {}
    }
    vi.stubGlobal('Worker', StubWorker)
    try {
      const def = blurBackgroundFilter({ width: W, height: H, data: subjectMask() })
      const out = await filtered(def, { ...def.defaults(), blur: 6, feather: 0 }, redSubject())
      expect(sent!.name).toBe('blur-background')
      expect([...sent!.data!.data]).toEqual([...subjectMask()])
      expect(contrast(out, 6, 20)).toBeLessThan(40)
      expect(at(out, 30, 20)).toEqual([220, 20, 20, 255])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('blur background finds the subject, previews, applies as one undo step and stays inside the selection', async () => {
    model.answer = () => Uint8ClampedArray.from(subjectMask())
    const { $, doc, edit } = mountEditor({
      doc: new PictureDoc(W, H, redSubject()),
      packs: [filters],
    })
    // only the left half selected
    await edit(() => (doc.selection = boxMask(W, H, [0, 0, 30, H])))
    await clickMenu($, 'filter')
    expect(filterRows($).indexOf('blurbackground')).toBe(filterRows($).indexOf('gaussianblur') + 1)
    expect($('[data-pe-command-blurBackground]')!.textContent).toContain('Blur Background…')
    await fireEvent.click($('[data-pe-command-blurBackground]')!)
    await waitFor(() => expect($('[data-pe-dialog] [data-pe-filter-field="blur"]')).not.toBeNull())
    // the model saw the layer's own pixels
    expect([model.sent[0]!.width, model.sent[0]!.height]).toEqual([W, H])
    expect($('[data-pe-dialog] [data-pe-filter-field="blurSubject"]')).not.toBeNull()
    expect(doc.history.steps).toHaveLength(0)
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['blurBackground']))
    const p = doc.layer.pixels
    expect(contrast(p, 6, 20)).toBeLessThan(40)
    // outside the selection the stripes stay
    expect(contrast(p, 50, 20)).toBe(255)
    expect(at(p, 25, 20)).toEqual([220, 20, 20, 255])
    await edit(() => doc.undo())
    expect(contrast(doc.layer.pixels, 6, 20)).toBe(255)
  })

  it('Repeat Filter finds the subject again: the mask is the layer it acts on', async () => {
    model.answer = () => Uint8ClampedArray.from(subjectMask())
    const { $, doc, edit } = mountEditor({ doc: new PictureDoc(W, H, stripes()), packs: [filters] })
    await clickMenu($, 'filter')
    await fireEvent.click($('[data-pe-command-blurBackground]')!)
    await waitFor(() => expect($('[data-pe-dialog] [data-pe-adjust-ok]')).not.toBeNull())
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    await waitFor(() => expect(doc.history.steps).toHaveLength(1))
    await edit(() => doc.undo())
    // the subject is now the left third
    model.answer = () => Uint8ClampedArray.from(boxMask(W, H, [0, 0, 20, H]))
    await press('f', { ctrlKey: true, altKey: true })
    await waitFor(() => expect(contrast(doc.layer.pixels, 50, 20)).toBeLessThan(40))
    expect(model.sent).toHaveLength(2)
    expect(contrast(doc.layer.pixels, 6, 20)).toBe(255)
  })

  it('without a subject no dialog opens and nothing changes', async () => {
    model.answer = (p) => new Uint8ClampedArray(p.width * p.height)
    const { $, doc } = mountEditor({ doc: new PictureDoc(W, H, stripes()), packs: [filters] })
    await clickMenu($, 'filter')
    await fireEvent.click($('[data-pe-command-blurBackground]')!)
    await waitFor(() => expect(model.sent).toHaveLength(1))
    await waitFor(() =>
      expect(document.body.textContent).toContain('The subject could not be found.'),
    )
    expect($('[data-pe-dialog]')).toBeNull()
    expect(doc.history.steps).toHaveLength(0)
    await press('Escape')
  })

  it('blurBackground is an op of the cut-out model and is rejected without a subject', async () => {
    const entry = imageOpCatalogBody().ops.find((e) => e.op === 'blurBackground')!
    expect(entry.group).toBe('picture')
    expect(entry.note).toMatch(/needs its model/)
    expect(Object.keys(entry.schema!.properties!)).toEqual(
      expect.arrayContaining(['blur', 'feather', 'blurSubject', 'layer']),
    )
    const subject = async () => subjectMask()
    const doc = new PictureDoc(W, H, redSubject())
    // without the model (a command line without it)
    expect(await applyImageOps(doc, [{ op: 'blurBackground' }])).toMatchObject({
      failure: { error: /needs its model/ },
    })
    const done = await applyImageOps(doc, [{ op: 'blurBackground', blur: 6, feather: 0 }], {
      subject,
    })
    expect(done).toMatchObject({ summary: ['background blurred in #0'] })
    expect(contrast(doc.layer.pixels, 6, 20)).toBeLessThan(40)
    expect(at(doc.layer.pixels, 30, 20)).toEqual([220, 20, 20, 255])
    // the alias invert stands for blurSubject
    const other = new PictureDoc(W, H, stripes())
    const inverted = await applyImageOps(other, [{ op: 'blurBackground', invert: true }], {
      subject,
    })
    expect(inverted).toMatchObject({ summary: ['subject blurred in #0'] })
    expect(contrast(other.layer.pixels, 6, 20)).toBe(255)
    const none = await applyImageOps(other, [{ op: 'blurBackground' }], {
      subject: async (p) => new Uint8Array(p.width * p.height),
    })
    expect(none).toMatchObject({ failure: { error: /found no subject/ } })
  })
})

// ── Remove Scratches & Dust ─────────────────────────────────────────

/** a copy a document may change (it edits the pixels it is given) */
const copy = (p: Pixels): Pixels => ({ ...p, data: p.data.slice() })

const removeWith = (src: Pixels, values: Record<string, unknown> = {}) => {
  const out = blank(src.width, src.height)
  removeScratches.render({ ...removeScratches.defaults(), ...values } as never)(src, out)
  return out
}

describe('Remove Scratches & Dust', () => {
  const clean = scene()
  const { damaged, scratches, dust } = damage(clean)
  const OPTIONS = { defects: 'dustAndScratches', sensitivity: 50, maxSize: 6 } as const

  it('the detector finds at least 90 % of scripted scratch and dust pixels with at most 1 % false positives on the clean picture', () => {
    const found = findDefects(damaged, OPTIONS)
    expect(share(found, scratches)).toBeGreaterThanOrEqual(0.9)
    expect(share(found, dust)).toBeGreaterThanOrEqual(0.9)
    const onClean = findDefects(clean, OPTIONS).reduce((s, v) => s + v, 0) / (PW * PH)
    expect(onClean).toBeLessThanOrEqual(0.01)
    // each kind alone leaves the other (a speck lying on a scratch goes with the scratch)
    const dustOnly = findDefects(damaged, { ...OPTIONS, defects: 'dust' })
    expect(share(dustOnly, dust)).toBeGreaterThanOrEqual(0.7)
    expect(share(dustOnly, scratches)).toBeLessThan(0.1)
    const scratchesOnly = findDefects(damaged, { ...OPTIONS, defects: 'scratches' })
    expect(share(scratchesOnly, scratches)).toBeGreaterThanOrEqual(0.9)
    expect(share(scratchesOnly, dust)).toBeLessThan(0.3)
    // a lower sensitivity finds less
    const strict = findDefects(damaged, { ...OPTIONS, sensitivity: 0 })
    expect(strict.reduce((s, v) => s + v, 0)).toBeLessThanOrEqual(found.reduce((s, v) => s + v, 0))
  })

  it('the detector leaves a star field alone', () => {
    const { sky, stars } = starField()
    expect(share(findDefects(sky, OPTIONS), stars)).toBeLessThanOrEqual(0.01)
    const { damaged: scratched, scratches: drawn } = damage(sky, 11, 0)
    const found = findDefects(scratched, OPTIONS)
    expect(share(found, drawn)).toBeGreaterThanOrEqual(0.9)
    // a star a scratch crosses goes with the scratch: only the stars clear of them count
    const clear = stars.map((v, q) => {
      const [x, y] = [q % PW, Math.floor(q / PW)]
      for (let dy = -3; dy <= 3; dy++)
        for (let dx = -3; dx <= 3; dx++) if (drawn[(y + dy) * PW + x + dx]) return 0
      return v
    })
    expect(share(found, clear)).toBeLessThanOrEqual(0.01)
    // a larger night photo of 400 stars: they lie far apart in pixels, yet are many to the frame
    const big = starField(5, 800, 600, 400)
    expect(share(findDefects(big.sky, OPTIONS), big.stars)).toBeLessThanOrEqual(0.01)
    // sparse dust on as dark and as large a photo is still found
    const dusty = damage(starField(5, 800, 600, 0).sky, 11, 15)
    expect(share(findDefects(dusty.damaged, OPTIONS), dusty.dust)).toBeGreaterThanOrEqual(0.9)
  })

  it('the detector leaves stars at the photo’s edges alone', () => {
    // a sky to every edge: a star by an edge has part of its circle outside the photo
    const [w, h] = [800, 600]
    // dense enough that a star inside the frame has its 6 neighbours; by the edges, without
    // the edge share, about 5 % of the star pixels were found (measured 2026-12-11)
    const { sky, stars } = starField(9, w, h, 270, false)
    const found = findDefects(sky, OPTIONS)
    const near = Math.min(w, h) / 6
    const edges: ((x: number, y: number) => boolean)[] = [
      (x) => x < near,
      (x) => x >= w - near,
      (_, y) => y < near,
      (_, y) => y >= h - near,
    ]
    for (const edge of edges) {
      const band = stars.map((v, q) => (edge(q % w, Math.floor(q / w)) ? v : 0))
      expect(band.reduce((s, v) => s + v, 0)).toBeGreaterThan(50)
      expect(share(found, band)).toBeLessThanOrEqual(0.01)
    }
    // sparse dust by the edges of as large and dark a sky is still found
    const dusty = damage(starField(7, w, h, 0, false).sky, 11, 15)
    expect(share(findDefects(dusty.damaged, OPTIONS), dusty.dust)).toBeGreaterThanOrEqual(0.9)
  })

  it('the detector leaves lines in a crowd of lines alone and still finds a scratch in clear ground', () => {
    // a field of grass: thin dark blades 9 px apart, each a scratch by its shape; above it a
    // clear sky that one dark scratch crosses, on into the grass
    const [w, h] = [400, 300]
    const p = solid(w, h, [150, 170, 210, 255])
    const blades = new Uint8Array(w * h)
    const scratch = new Uint8Array(w * h)
    for (let y = 150; y < h; y++)
      for (let x = 0; x < w; x++) {
        p.data.set([120, 140, 60, 255], (y * w + x) * 4)
        if ((x + Math.round((h - y) / 6)) % 9 < 2) {
          p.data.set([40, 50, 20, 255], (y * w + x) * 4)
          blades[y * w + x] = 1
        }
      }
    for (let y = 10; y < 250; y++)
      for (const x of [200, 201]) {
        if (y < 140) scratch[y * w + x] = 1
        p.data.set([30, 30, 30, 255], (y * w + x) * 4)
      }
    // another, 5 px wide, by the left edge, where the square round it is cut short (its own
    // pixels counted in the whole square instead, 33 % of it was found); the 2 px of sky
    // between it and the edge are a light mark of their own and crowd it a little
    const edge = new Uint8Array(w * h)
    for (let y = 10; y < 140; y++)
      for (let x = 2; x < 7; x++) {
        edge[y * w + x] = 1
        p.data.set([30, 30, 30, 255], (y * w + x) * 4)
      }
    const found = findDefects(p, OPTIONS)
    expect(share(found, blades)).toBeLessThanOrEqual(0.05)
    expect(share(found, scratch)).toBeGreaterThanOrEqual(0.9)
    expect(share(found, edge)).toBeGreaterThanOrEqual(0.8)
  })

  it('remove scratches and dust raises the PSNR of a damaged picture and leaves a clean one nearly as it was', () => {
    // measured 2026-12-10: 23.0 dB damaged, 27.8 dB repaired, the clean one unchanged
    const before = psnr(damaged, clean)
    expect(psnr(removeWith(damaged), clean)).toBeGreaterThan(before + 4)
    expect(psnr(removeWith(clean), clean)).toBeGreaterThan(40)
  })

  it('show the mask paints the found pixels red in the preview only', async () => {
    const shown = removeWith(damaged, { showMask: true })
    const found = findDefects(damaged, OPTIONS)
    const q = found.indexOf(1)
    expect(at(shown, q % PW, Math.floor(q / PW)).slice(0, 3)).toEqual([255, 0, 0])
    expect(share(found, scratches)).toBeGreaterThan(0)
    // OK applies with Show the mask off: the layer is repaired, never red
    const { $, doc } = mountEditor({ doc: new PictureDoc(PW, PH, copy(damaged)), packs: [filters] })
    await clickMenu($, 'filter')
    expect(filterRows($).indexOf('removescratches')).toBe(filterRows($).indexOf('reducenoise') + 1)
    await fireEvent.click($('[data-pe-command-removeScratches]')!)
    await waitFor(() =>
      expect($('[data-pe-dialog] [data-pe-filter-field="showMask"]')).not.toBeNull(),
    )
    await fireEvent.click($('[data-pe-dialog] [data-pe-filter-field="showMask"]')!)
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['removeScratches']))
    expect(at(doc.layer.pixels, q % PW, Math.floor(q / PW)).slice(0, 3)).not.toEqual([255, 0, 0])
    expect(psnr(doc.layer.pixels, clean)).toBeGreaterThan(psnr(damaged, clean) + 4)
  })

  it('the new rows follow Gaussian blur and Reduce noise; removeScratches is a filter op without showMask', async () => {
    const entry = imageOpCatalogBody().ops.find((e) => e.op === 'removeScratches')!
    expect(entry.group).toBe('filter')
    expect(Object.keys(entry.schema!.properties!)).toEqual(
      expect.arrayContaining(['defects', 'sensitivity', 'maxSize', 'layer']),
    )
    expect(Object.keys(entry.schema!.properties!)).not.toContain('showMask')
    expect(entry.note).not.toContain('showMask')
    const doc = new PictureDoc(PW, PH, copy(damaged))
    const done = await applyImageOps(doc, [{ op: 'removeScratches', maxSize: 6 }])
    expect(done).toMatchObject({ summary: ['removeScratches on #0'] })
    expect(psnr(doc.layer.pixels, clean)).toBeGreaterThan(psnr(damaged, clean) + 4)
    expect(await applyImageOps(doc, [{ op: 'removeScratches', showMask: true }])).toMatchObject({
      failure: { error: /showMask/ },
    })
  })
})
