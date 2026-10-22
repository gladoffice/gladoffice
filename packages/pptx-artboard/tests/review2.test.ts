// SPDX-License-Identifier: Apache-2.0
// Fixes from the second motion review pass (2026-10-22): each test pins one bug that was found.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { createDocument, createPage, createShape } from '@gladoffice/artboard/model'
import { getSlideAnimations, openPptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx } from '../src/index'
import { NATIVE_TRANSITIONS } from '../src/transitions'

describe('the schema gate', () => {
  it.skipIf(!xmllintAvailable())(
    'checks what an mc:Choice holds, not only its Fallback',
    async () => {
      const doc = createDocument({ width: 1920, height: 1080, name: 'Choice' })
      doc.pages = [
        createPage(),
        { ...createPage(), transition: { effect: 'ripple', duration: 1200 } },
      ]
      const { bytes } = await exportPptx(doc)
      expect(await validatePptx(bytes)).toEqual([])
      // the Choice's own transition gets a speed PresentationML does not have
      const zip = await JSZip.loadAsync(bytes)
      const name = 'ppt/slides/slide2.xml'
      const xml = await zip.file(name)!.async('string')
      const broken = xml.replace(
        /(<mc:Choice\b[\s\S]*?<p:transition\b[^>]*?)spd="\w+"/,
        '$1spd="warp"',
      )
      expect(broken).not.toBe(xml)
      zip.file(name, broken)
      const problems = await validatePptx(await zip.generateAsync({ type: 'uint8array' }))
      expect(problems.some((p) => p.part === name && /spd/.test(p.message))).toBe(true)
    },
  )

  it.skipIf(!xmllintAvailable())(
    'every native transition validates in its Choice too',
    async () => {
      const doc = createDocument({ width: 1920, height: 1080, name: 'Native' })
      doc.pages = [
        createPage(),
        ...Object.keys(NATIVE_TRANSITIONS).map((effect) => ({
          ...createPage(),
          transition: { effect, duration: 1000 } as never,
        })),
      ]
      expect(await validatePptx((await exportPptx(doc)).bytes)).toEqual([])
    },
  )
})

describe('the sides PowerPoint flies from', () => {
  const fx = (effect: string, params?: Record<string, unknown>) =>
    ({
      effect,
      duration: 600,
      delay: 0,
      trigger: 'auto',
      order: 0,
      ...(params ? { params } : {}),
    }) as never

  it('block-slam comes from its nearest edge, grid-slide along its axis', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Sides' })
    const cases: [object, unknown, string | undefined][] = [
      // a wide block on the right half slams from the right; a tall one low down, from below
      [{ x: 1300, y: 100, width: 500, height: 100 }, fx('block-slam'), 'right'],
      [{ x: 100, y: 100, width: 500, height: 100 }, fx('block-slam'), 'left'],
      [{ x: 100, y: 700, width: 100, height: 300 }, fx('block-slam'), undefined],
      [{ x: 100, y: 100, width: 100, height: 300 }, fx('block-slam'), 'top'],
      [{ x: 600, y: 300, width: 400, height: 100 }, fx('grid-slide'), 'left'],
      [{ x: 600, y: 500, width: 400, height: 100 }, fx('grid-slide', { axis: 'y' }), 'top'],
    ]
    for (const [box, animation] of cases)
      doc.pages[0]!.elements.push({ ...createShape(box), animation } as never)
    const { bytes } = await exportPptx(doc)
    const anims = getSlideAnimations((await openPptx(bytes)).deck.slides[0]!)
    // PowerPoint's own side (the bottom) reads back as no side
    expect(anims.map((a) => a.direction)).toEqual(cases.map(([, , d]) => d))
  })
})

describe("a page transition's effect options in PowerPoint", () => {
  it('a side and a fade through black are written and read back', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Options' })
    const cases = [
      [{ effect: 'wipe', duration: 600, params: { from: 'top' } }, '<p:wipe dir="d"/>'],
      [{ effect: 'wipe', duration: 600 }, '<p:wipe dir="r"/>'],
      [{ effect: 'push', duration: 600 }, '<p:push dir="l"/>'],
      [{ effect: 'push', duration: 600, params: { from: 'bottom' } }, '<p:push dir="u"/>'],
      [{ effect: 'cover', duration: 600, params: { from: 'left' } }, '<p:cover dir="r"/>'],
      [{ effect: 'uncover', duration: 600, params: { from: 'top' } }, '<p:pull dir="d"/>'],
      [{ effect: 'fade', duration: 600, params: { through: 'black' } }, '<p:fade thruBlk="1"/>'],
    ] as const
    doc.pages = [
      createPage(),
      ...cases.map(([transition]) => ({ ...createPage(), transition })),
    ] as never
    const { bytes } = await exportPptx(doc)
    const slides = (await openPptx(bytes)).deck.slides
    cases.forEach(([, xml], i) => expect(slides[i + 1]!.bodySuffix, xml).toContain(xml))
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = (await importPptx(bytes)).doc.pages
    cases.forEach(([transition], i) =>
      // (the time comes back as PowerPoint's speed)
      expect([back[i + 1]!.transition!.effect, back[i + 1]!.transition!.params]).toEqual([
        transition.effect,
        'params' in transition ? transition.params : undefined,
      ]),
    )
  })
})
