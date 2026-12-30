// SPDX-License-Identifier: Apache-2.0
// PowerPoint playback options (docs/spec/pptx-media-timing.md).
import { DOMParser } from '@xmldom/xmldom'
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createMedia,
  createShape,
  type MediaElement,
  type ShapeElement,
} from '@gladoffice/artboard/model'
import { elementSpid, getSlideAnimations, openPptx, savePptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const NS = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const clip = (kind: MediaElement['kind'] = 'video') =>
  createMedia({
    kind,
    mimeType: kind === 'video' ? 'video/mp4' : 'audio/mpeg',
    src: `data:${kind === 'video' ? 'video/mp4' : 'audio/mpeg'};base64,AAECAw==`,
    name: kind,
  })
const play = (trigger: 'auto' | 'click' = 'auto') => ({
  effect: 'play' as const,
  trigger,
  duration: 0,
  delay: 0,
  order: trigger === 'auto' ? 0 : 1,
})
const deck = (...elements: (MediaElement | ShapeElement)[]) => {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Playback' })
  doc.pages[0]!.elements.push(...elements)
  return doc
}
const entrance = () => {
  const el = createShape({ shapeId: 'rect', fill: '#ff0000', name: 'Entrance' })
  el.animation = { effect: 'fade', trigger: 'click', duration: 700, delay: 120, order: 1 }
  return el
}
const xmlDoc = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml')
const nodes = (xml: string, tag: string) => Array.from(xmlDoc(xml).getElementsByTagNameNS(NS, tag))
const loopTargets = (xml: string) =>
  nodes(xml, 'cMediaNode')
    .filter(
      (node) =>
        node.getElementsByTagNameNS(NS, 'cTn')[0]?.getAttribute('repeatCount') === 'indefinite',
    )
    .map((node) => Number(node.getElementsByTagNameNS(NS, 'spTgt')[0]!.getAttribute('spid')))
const schema = async (bytes: Uint8Array) => {
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
}
async function load(bytes: Uint8Array) {
  const { doc, source } = await importPptx(bytes)
  const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  return { doc, base }
}

for (const kind of ['video', 'audio'] as const) {
  it(`a looping, autoplaying ${kind === 'audio' ? 'audio clip' : 'video'} keeps both through PowerPoint`, async () => {
    const media = clip(kind)
    media.loop = true
    media.animation = play()
    const { bytes, notice } = await exportPptx(deck(media))
    expect(notice).toEqual([])
    const opened = await openPptx(bytes)
    const slide = opened.deck.slides[0]!
    const spid = elementSpid(slide.elements[0]!)!
    expect(loopTargets(slide.originalXml)).toEqual([spid])
    const node = nodes(slide.originalXml, 'cMediaNode')[0]!
    expect(node.hasAttribute('repeatCount')).toBe(false)
    expect(node.parentNode!.nodeName).toBe(`p:${kind}`)
    const effect = nodes(slide.originalXml, 'cTn').find(
      (n) => n.getAttribute('presetClass') === 'mediacall',
    )!
    expect(effect.getAttribute('nodeType')).toBe('afterEffect')
    expect(effect.parentNode!.nodeName).toBe('p:par')
    expect(slide.originalXml).toContain('cmd="playFrom(0.0)"')
    const { doc: back } = await importPptx(bytes)
    const restored = back.pages[0]!.elements[0] as MediaElement
    expect(restored.loop).toBe(true)
    expect(restored.animation).toEqual(media.animation)
    const again = await importPptx((await exportPptx(back)).bytes)
    expect(again.doc.pages[0]!.elements[0]).toMatchObject({ loop: true, animation: play() })
    await schema(bytes)
  })
}

describe('independent loop and playback options', () => {
  it.each(['mainSeq', 'afterEffect', 'mediacall', 'single quotes'])(
    'autoplay imports equivalent token and quote spellings without rewriting source bytes: %s',
    async (variant) => {
      const media = clip()
      media.loop = true
      media.animation = play()
      const opened = await openPptx((await exportPptx(deck(media))).bytes)
      const slide = opened.deck.slides[0]!
      slide.bodySuffix =
        variant === 'single quotes'
          ? slide.bodySuffix.replace(/="([^"<>]*)"/g, "='$1'")
          : slide.bodySuffix.replace(`="${variant}"`, `=" ${variant} "`)
      slide.structureDirty = true
      const bytes = await savePptx(opened)
      await schema(bytes)
      const { doc, base } = await load(bytes)
      expect(doc.pages[0]!.elements[0]).toMatchObject({ loop: true, animation: play() })
      const saved = (await savePptxOnto(doc, base)).bytes
      expect(unzipSync(saved)['ppt/slides/slide1.xml']).toEqual(
        unzipSync(bytes)['ppt/slides/slide1.xml'],
      )
    },
  )

  it('loop without autoplay does not add a play command', async () => {
    const media = clip()
    media.loop = true
    const { bytes } = await exportPptx(deck(media))
    const slide = (await openPptx(bytes)).deck.slides[0]!
    expect(loopTargets(slide.originalXml)).toHaveLength(1)
    expect(getSlideAnimations(slide)).toEqual([])
    expect(slide.originalXml).not.toContain('<p:cmd')
    const node = nodes(slide.originalXml, 'cMediaNode')[0]!
    expect(node.getElementsByTagNameNS(NS, 'cond')[0]!.getAttribute('delay')).toBe('indefinite')
    const restored = (await importPptx(bytes)).doc.pages[0]!.elements[0] as MediaElement
    expect(restored.loop).toBe(true)
    expect(restored.animation).toBeUndefined()
    await schema(bytes)
  })

  it('media timing does not disturb entrance animations on the same slide', async () => {
    const media = clip()
    media.loop = true
    media.animation = play()
    const shape = entrance()
    const { bytes } = await exportPptx(deck(shape, media))
    const { doc: back } = await importPptx(bytes)
    expect(back.pages[0]!.elements[0]!.animation).toEqual(shape.animation)
    expect(back.pages[0]!.elements[1]).toMatchObject({ loop: true, animation: play() })
    const slide = (await openPptx(bytes)).deck.slides[0]!
    expect(getSlideAnimations(slide).map((a) => a.effect)).toEqual(['mediaPlay', 'fade'])
    expect(nodes(slide.originalXml, 'timing')).toHaveLength(1)
    await schema(bytes)
  })

  it('loop options are scoped to the matching media shape', async () => {
    const video = clip()
    video.loop = true
    video.animation = play('click')
    const audio = clip('audio')
    audio.animation = play()
    const { bytes } = await exportPptx(deck(video, audio))
    const slide = (await openPptx(bytes)).deck.slides[0]!
    expect(loopTargets(slide.originalXml)).toEqual([elementSpid(slide.elements[0]!)])
    const back = (await importPptx(bytes)).doc.pages[0]!.elements as MediaElement[]
    expect(back[0]).toMatchObject({ loop: true, animation: play('click') })
    expect(back[1]!.loop).not.toBe(true)
    expect(back[1]!.animation).toEqual(play())
  })

  it('loop timing reads independently authored PowerPoint XML', async () => {
    const opened = await openPptx((await exportPptx(deck(clip()))).bytes)
    const slide = opened.deck.slides[0]!
    const spid = elementSpid(slide.elements[0]!)!
    slide.bodySuffix = slide.bodySuffix.replace(
      '</p:sld>',
      `<p:timing><p:tnLst><p:par><p:cTn nodeType="tmRoot" id="40" dur="indefinite"><p:childTnLst><p:seq><p:cTn nodeType="mainSeq" id="41"><p:childTnLst><p:par><p:cTn nodeType="afterEffect" presetID="2" presetClass="mediacall" id="42"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:cmd type="call" cmd="playFrom(0.0)"><p:cBhvr><p:cTn id="43" dur="1"/><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cBhvr></p:cmd></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:seq><p:video><p:cMediaNode vol="50000"><p:cTn repeatCount="indefinite" id="44" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cMediaNode></p:video></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing></p:sld>`,
    )
    slide.structureDirty = true
    const bytes = await savePptx(opened)
    const { doc } = await importPptx(bytes)
    expect(doc.pages[0]!.elements[0]).toMatchObject({ loop: true, animation: play() })
    await schema(bytes)
  })
})

describe('media timing when saving onto the original package', () => {
  it('undoing mute after a save restores the imported video volume of 70%', async () => {
    const video = clip()
    video.volume = 0.7
    const opened = await openPptx((await exportPptx(deck(video))).bytes)
    const slide = opened.deck.slides[0]!
    slide.bodySuffix = slide.bodySuffix.replace('vol="70000"', 'vol="70%"')
    slide.structureDirty = true
    const { doc, base } = await load(await savePptx(opened))
    const changed = doc.pages[0]!.elements[0] as MediaElement
    changed.volume = 0
    const first = await savePptxOnto(doc, base)
    expect((await openPptx(first.bytes)).deck.slides[0]!.bodySuffix).toContain('vol="0"')
    const saved = await savePptxOnto(base.snapshot, { ...first, snapshot: doc })
    expect((await openPptx(saved.bytes)).deck.slides[0]!.bodySuffix).toMatch(/vol="(70%|70000)"/)
  })

  it('an imported video turned up to full saves the volume of an untouched one', async () => {
    const video = clip()
    video.volume = 0.3
    const { doc, base } = await load((await exportPptx(deck(video))).bytes)
    const changed = doc.pages[0]!.elements[0] as MediaElement
    expect(changed.volume).toBe(0.3)
    // what the volume slider leaves at 100 %
    delete changed.volume
    const saved = await savePptxOnto(doc, base)
    expect((await openPptx(saved.bytes)).deck.slides[0]!.bodySuffix).toContain('vol="80000"')
    const again = await importPptx(saved.bytes)
    expect((again.doc.pages[0]!.elements[0] as MediaElement).volume).toBeUndefined()
  })

  it('turning an imported video down to zero saves silent playback', async () => {
    const video = clip()
    video.volume = 0.7
    const { doc, base } = await load((await exportPptx(deck(video))).bytes)
    const changed = doc.pages[0]!.elements[0] as MediaElement
    changed.volume = 0
    const saved = await savePptxOnto(doc, base)
    const xml = (await openPptx(saved.bytes)).deck.slides[0]!.originalXml
    expect(nodes(xml, 'cMediaNode').map((n) => n.getAttribute('vol'))).toEqual(['0'])
  })

  it.each(['delete', 'replace'])(
    'removing or replacing media with padded targets leaves no dangling timing references: %s',
    async (action) => {
      const media = clip()
      media.loop = true
      media.animation = play()
      const opened = await openPptx((await exportPptx(deck(media, entrance()))).bytes)
      const slide = opened.deck.slides[0]!
      const spid = elementSpid(slide.elements[0]!)!
      slide.bodySuffix = slide.bodySuffix.replaceAll(`spid="${spid}"`, `spid=" ${spid} "`)
      slide.structureDirty = true
      const { doc, base } = await load(await savePptx(opened))
      if (action === 'delete') doc.pages[0]!.elements.shift()
      else doc.pages[0]!.elements[0]!.x += 10
      const { bytes } = await savePptxOnto(doc, base)
      const xml = (await openPptx(bytes)).deck.slides[0]!.originalXml
      const ids = new Set(nodes(xml, 'cNvPr').map((node) => Number(node.getAttribute('id'))))
      for (const target of nodes(xml, 'spTgt'))
        expect(ids.has(Number(target.getAttribute('spid')))).toBe(true)
      expect(nodes(xml, 'cMediaNode')).toHaveLength(action === 'delete' ? 0 : 1)
      await schema(bytes)
    },
  )

  it.each(['loop', 'autoplay', 'both'])(
    'editing loop or autoplay preserves original media volume and mute settings: %s',
    async (option) => {
      const media = clip()
      media.loop = true
      media.animation = play()
      const opened = await openPptx((await exportPptx(deck(media, entrance()))).bytes)
      const slide = opened.deck.slides[0]!
      slide.bodySuffix = slide.bodySuffix.replace(
        '<p:cMediaNode vol="80000">',
        '<p:cMediaNode vol="12345" mute="1" numSld="2" showWhenStopped="0">',
      )
      slide.structureDirty = true
      const { doc, base } = await load(await savePptx(opened))
      const changed = doc.pages[0]!.elements[0] as MediaElement
      if (option !== 'autoplay') changed.loop = false
      if (option !== 'loop') delete changed.animation
      const { bytes } = await savePptxOnto(doc, base)
      const xml = (await openPptx(bytes)).deck.slides[0]!.originalXml
      const clips = nodes(xml, 'cMediaNode')
      expect(clips).toHaveLength(1)
      expect(clips[0]!.getAttribute('vol')).toBe('12345')
      expect(clips[0]!.getAttribute('mute')).toBe('1')
      expect(clips[0]!.getAttribute('numSld')).toBe('2')
      expect(clips[0]!.getAttribute('showWhenStopped')).toBe('0')
      const restored = (await importPptx(bytes)).doc.pages[0]!.elements[0] as MediaElement
      expect(!!restored.loop).toBe(option === 'autoplay')
      expect(restored.animation).toEqual(option === 'loop' ? play() : undefined)
      await schema(bytes)
    },
  )

  it.each([false, true])(
    'fallback timing rebuilds preserve complete media node settings (autoplay=%s)',
    async (autoplay) => {
      const media = clip()
      media.loop = true
      if (autoplay) media.animation = play()
      const shape = entrance()
      delete shape.animation
      const opened = await openPptx((await exportPptx(deck(media, shape))).bytes)
      const slide = opened.deck.slides[0]!
      slide.bodySuffix = slide.bodySuffix
        .replace('nodeType="tmRoot"', 'nodeType=" tmRoot "')
        .replace('nodeType="mainSeq"', 'nodeType=" mainSeq "')
        .replace(
          '<p:cMediaNode vol="80000">',
          '<p:cMediaNode vol="50000" mute="1" numSld="3" showWhenStopped="0">',
        )
        .replace('<p:endCondLst><p:cond evt="onNext"', '<p:endCondLst><p:cond evt="onPrev"')
      slide.structureDirty = true
      const originalNode = /<p:video>[\s\S]*?<\/p:video>/.exec(slide.bodySuffix)![0]
      const { doc, base } = await load(await savePptx(opened))
      doc.pages[0]!.elements[1]!.animation = entrance().animation
      const { bytes } = await savePptxOnto(doc, base)
      const xml = (await openPptx(bytes)).deck.slides[0]!.originalXml
      const withoutIds = (node: string) => node.replace(/\bid="[^"]*"/g, 'id="N"')
      expect(withoutIds(/<p:video>[\s\S]*?<\/p:video>/.exec(xml)![0])).toBe(
        withoutIds(originalNode),
      )
      const ids = nodes(xml, 'cTn').map((n) => n.getAttribute('id'))
      expect(new Set(ids).size).toBe(ids.length)
      await schema(bytes)
    },
  )

  it('timing rebuilds do not restore removed or orphaned media targets', async () => {
    const { patchMediaTimingXml } = await import('../src/media-timing')
    const media = clip()
    media.loop = true
    const shape = entrance()
    delete shape.animation
    const opened = await openPptx((await exportPptx(deck(media, shape))).bytes)
    const slide = opened.deck.slides[0]!
    slide.bodySuffix = patchMediaTimingXml(slide.bodySuffix, [
      { spid: 900, kind: 'audio', loop: true },
    ]).replace('nodeType="tmRoot"', 'nodeType=" tmRoot "')
    slide.structureDirty = true
    const { doc, base } = await load(await savePptx(opened))
    doc.pages[0]!.elements.shift()
    doc.pages[0]!.elements[0]!.animation = entrance().animation
    const { bytes } = await savePptxOnto(doc, base)
    const xml = (await openPptx(bytes)).deck.slides[0]!.originalXml
    expect(nodes(xml, 'cMediaNode')).toHaveLength(0)
    expect((await importPptx(bytes)).doc.pages[0]!.elements[0]!.animation).toEqual(
      entrance().animation,
    )
    await schema(bytes)
  })

  it('a timing rebuild keeps loops from a whitespace-normalized root', async () => {
    const media = clip()
    media.loop = true
    const shape = entrance()
    delete shape.animation
    const opened = await openPptx((await exportPptx(deck(media, shape))).bytes)
    const slide = opened.deck.slides[0]!
    slide.bodySuffix = slide.bodySuffix.replace('nodeType="tmRoot"', 'nodeType=" tmRoot "')
    slide.structureDirty = true
    const { doc, base } = await load(await savePptx(opened))
    doc.pages[0]!.elements[1]!.animation = entrance().animation
    const { bytes } = await savePptxOnto(doc, base)
    const back = (await importPptx(bytes)).doc
    expect(back.pages[0]!.elements[0]).toMatchObject({ loop: true })
    expect(back.pages[0]!.elements[1]!.animation).toEqual(entrance().animation)
    await schema(bytes)
  })

  it('an untouched media slide saves every original part byte-identically', async () => {
    const media = clip()
    media.loop = true
    media.animation = play()
    const original = (await exportPptx(deck(media, entrance()))).bytes
    const { doc, base } = await load(original)
    const saved = (await savePptxOnto(doc, base)).bytes
    const before = unzipSync(original)
    const after = unzipSync(saved)
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort())
    for (const path of Object.keys(before)) expect(after[path], path).toEqual(before[path])
  })

  it('editing loop and autoplay saves the new settings and keeps other animations', async () => {
    const original = (await exportPptx(deck(clip(), entrance()))).bytes
    const { doc, base } = await load(original)
    const media = doc.pages[0]!.elements[0] as MediaElement
    media.loop = true
    media.animation = play()
    const saved = (await savePptxOnto(doc, base)).bytes
    const back = await load(saved)
    expect(back.doc.pages[0]!.elements[0]).toMatchObject({ loop: true, animation: play() })
    expect(back.doc.pages[0]!.elements[1]!.animation).toEqual(entrance().animation)
    const restored = back.doc.pages[0]!.elements[0] as MediaElement
    restored.loop = false
    restored.animation = play('click')
    const changed = (await savePptxOnto(back.doc, back.base)).bytes
    const again = (await importPptx(changed)).doc.pages[0]!.elements as MediaElement[]
    expect(again[0]!.loop).not.toBe(true)
    expect(again[0]!.animation).toEqual(play('click'))
    expect(again[1]!.animation).toEqual(entrance().animation)
    expect(loopTargets((await openPptx(changed)).deck.slides[0]!.originalXml)).toEqual([])
    await schema(changed)
  })

  it('loop timing survives an unrelated edit when the clip has no animation', async () => {
    const media = clip()
    media.loop = true
    const shape = entrance()
    delete shape.animation
    const original = (await exportPptx(deck(media, shape))).bytes
    const { doc, base } = await load(original)
    ;(doc.pages[0]!.elements[1] as ShapeElement).fill = '#0000ff'
    const bytes = (await savePptxOnto(doc, base)).bytes
    const restored = (await importPptx(bytes)).doc.pages[0]!.elements[0] as MediaElement
    expect(restored.loop).toBe(true)
    expect(restored.animation).toBeUndefined()
    await schema(bytes)
  })
})

describe('media timing byte patches', () => {
  it('new timing IDs remain within the unsigned integer range', async () => {
    const { patchMediaTimingXml } = await import('../src/media-timing')
    const original =
      '<p:timing><p:tnLst><p:par><p:cTn id="4294967295" nodeType="tmRoot"><p:childTnLst/></p:cTn></p:par></p:tnLst></p:timing></p:sld>'
    const patched = patchMediaTimingXml(original, [{ spid: 2, kind: 'video', loop: true }])
    const ids = nodes(`<p:sld xmlns:p="${NS}">${patched}`, 'cTn').map((node) =>
      Number(node.getAttribute('id')),
    )
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every((id) => Number.isInteger(id) && id >= 0 && id <= 0xffffffff)).toBe(true)
  })

  it('new media timing is a slide sibling of transition extensions', async () => {
    const { patchMediaTimingXml } = await import('../src/media-timing')
    const opened = await openPptx((await exportPptx(deck(clip()))).bytes)
    const slide = opened.deck.slides[0]!
    const spid = elementSpid(slide.elements[0]!)!
    const transition =
      '<p:transition><p:fade/><p:extLst><p:ext uri="urn:test"/></p:extLst></p:transition>'
    slide.bodySuffix = slide.bodySuffix.replace('</p:sld>', `${transition}</p:sld>`)
    slide.bodySuffix = patchMediaTimingXml(slide.bodySuffix, [{ spid, kind: 'video', loop: true }])
    expect(slide.bodySuffix).toContain(transition)
    expect(slide.bodySuffix.indexOf('</p:transition>')).toBeLessThan(
      slide.bodySuffix.indexOf('<p:timing>'),
    )
    slide.structureDirty = true
    await schema(await savePptx(opened))
  })

  it('media timing ignores commented-out nodes', async () => {
    const { patchMediaTimingXml, readMediaTiming } = await import('../src/media-timing')
    const comment =
      '<!--<p:video><p:cMediaNode><p:cTn id="3" repeatCount="indefinite"/><p:tgtEl><p:spTgt spid="2"/></p:tgtEl></p:cMediaNode></p:video>-->'
    const original = `<p:timing><p:tnLst><p:par><p:cTn id="1" nodeType="tmRoot"><p:childTnLst>${comment}</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing></p:sld>`
    expect(readMediaTiming(original)).toEqual([])
    const options = [{ spid: 2, kind: 'video' as const, loop: true }]
    const changed = patchMediaTimingXml(original, options)
    expect(changed).toContain(comment)
    expect(readMediaTiming(changed)).toEqual(options)
    const internalComment = changed.replace(
      '<p:cMediaNode vol="80000">',
      '<p:cMediaNode vol="80000"><!-- </p:video> -->',
    )
    expect(readMediaTiming(internalComment)).toEqual(options)
    const cleared = patchMediaTimingXml(internalComment, [{ ...options[0]!, loop: false }])
    expect(readMediaTiming(cleared)).toEqual([{ ...options[0]!, loop: false }])
    expect(cleared).toContain('<!-- </p:video> -->')
  })

  it('restored media nodes remap their local timing references', async () => {
    const { patchMediaTimingXml, readMediaTiming } = await import('../src/media-timing')
    const original =
      '<p:timing><p:tnLst><p:video><p:cMediaNode vol="50000"><p:cTn id="7" repeatCount="indefinite"><p:endCondLst><p:cond evt="onEnd" delay="0"><p:tn val="8"/></p:cond></p:endCondLst><p:childTnLst><p:par><p:cTn id="8" dur="1"/></p:par></p:childTnLst></p:cTn><p:tgtEl><p:spTgt spid="2"/></p:tgtEl></p:cMediaNode></p:video></p:tnLst></p:timing></p:sld>'
    const before = readMediaTiming(original, { preserveXml: true })
    const rebuilt =
      '<p:timing><p:tnLst><p:par><p:cTn id="7" nodeType="tmRoot"><p:childTnLst><p:par><p:cTn id="8" dur="1"/></p:par></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing></p:sld>'
    const restored = patchMediaTimingXml(rebuilt, before)
    const xml = `<p:sld xmlns:p="${NS}">${restored}`
    const ids = nodes(xml, 'cTn').map((n) => n.getAttribute('id'))
    expect(new Set(ids).size).toBe(ids.length)
    const media = nodes(xml, 'cMediaNode')[0]!
    expect(media.getAttribute('vol')).toBe('50000')
    expect(media.getElementsByTagNameNS(NS, 'cTn')[1]!.hasAttribute('repeatCount')).toBe(false)
    expect(media.getElementsByTagNameNS(NS, 'tn')[0]!.getAttribute('val')).toBe(
      media.getElementsByTagNameNS(NS, 'cTn')[1]!.getAttribute('id'),
    )
  })

  it('media timing accepts schema-normalized token and integer attributes', async () => {
    const { patchMediaTimingXml, readMediaTiming } = await import('../src/media-timing')
    const video = clip()
    video.loop = true
    const opened = await openPptx((await exportPptx(deck(video))).bytes)
    const slide = opened.deck.slides[0]!
    const spid = elementSpid(slide.elements[0]!)!
    slide.bodySuffix = slide.bodySuffix
      .replace('repeatCount="indefinite"', 'repeatCount=" \tindefinite\n "')
      .replace('nodeType="tmRoot"', 'nodeType="  tmRoot  "')

    slide.structureDirty = true
    const bytes = await savePptx(opened)
    await schema(bytes)
    expect(readMediaTiming(slide.bodySuffix)).toEqual([{ spid, kind: 'video', loop: true }])
    expect((await importPptx(bytes)).doc.pages[0]!.elements[0]).toMatchObject({ loop: true })
    const patched = patchMediaTimingXml(slide.bodySuffix, [{ spid: 90, kind: 'audio', loop: true }])
    expect(patched.match(/nodeType="[ ]*tmRoot[ ]*"/g)).toHaveLength(1)
    expect(readMediaTiming(patched)).toHaveLength(2)
    const spacedId = slide.bodySuffix.replace(`spid="${spid}"`, `spid="  ${spid}  "`)
    expect(readMediaTiming(spacedId)).toEqual([{ spid, kind: 'video', loop: true }])
    expect(
      readMediaTiming(patchMediaTimingXml(spacedId, [{ spid, kind: 'video', loop: false }])),
    ).toEqual([{ spid, kind: 'video', loop: false }])
  })

  it('media-looking extension data is not a slide timing node', async () => {
    const { patchMediaTimingXml, readMediaTiming } = await import('../src/media-timing')
    const extension =
      '<p:extLst><p:ext uri="urn:test"><p:video><p:cMediaNode><p:cTn id="70"/><p:tgtEl><p:spTgt spid="2"/></p:tgtEl></p:cMediaNode></p:video></p:ext></p:extLst>'
    const options = [{ spid: 2, kind: 'video' as const, loop: true }]
    const patched = patchMediaTimingXml(`${extension}</p:sld>`, options)
    expect(patched).toContain(extension)
    expect(readMediaTiming(patched)).toEqual(options)
  })

  it('loop timing patches preserve unrelated timing bytes and use unique IDs', async () => {
    const { patchMediaTimingXml, readMediaTiming } = await import('../src/media-timing')
    const { bytes } = await exportPptx(deck(entrance()))
    const original = (await openPptx(bytes)).deck.slides[0]!.bodySuffix
    const sequence = /<p:seq\b[\s\S]*?<\/p:seq>/.exec(original)![0]
    const suffix = original.replace(
      '</p:sld>',
      '<p:extLst><!-- keep this exactly --></p:extLst></p:sld>',
    )
    const options = [
      { spid: 90, kind: 'video' as const, loop: true },
      { spid: 91, kind: 'audio' as const, loop: true },
    ]
    const patched = patchMediaTimingXml(suffix, options)
    expect(patched).toContain(sequence)
    expect(patched).toContain('<p:extLst><!-- keep this exactly --></p:extLst></p:sld>')
    expect(readMediaTiming(patched)).toEqual(options)
    const wrapped = `<p:sld xmlns:p="${NS}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${/<p:timing\b[\s\S]*?<\/p:timing>/.exec(patched)![0]}</p:sld>`
    const ids = nodes(wrapped, 'cTn').map((n) => n.getAttribute('id'))
    expect(new Set(ids).size).toBe(ids.length)
    expect(patchMediaTimingXml(patched, options)).toBe(patched)
    const off = patchMediaTimingXml(patched, [{ ...options[0]!, loop: false }])
    expect(readMediaTiming(off)).toEqual([{ ...options[0]!, loop: false }, options[1]])
    expect(off).toContain(sequence)
  })

  it.each([
    '</p:sld>',
    '<p:timing/></p:sld>',
    '<p:timing><p:tnLst/></p:timing></p:sld>',
    '<p:timing><p:tnLst><p:par><p:cTn id="40" nodeType="tmRoot"/></p:par></p:tnLst></p:timing></p:sld>',
    '<p:timing><p:tnLst><p:par><p:cTn id="40" nodeType="tmRoot"><p:childTnLst/></p:cTn></p:par></p:tnLst></p:timing></p:sld>',
  ])('loop timing fills an empty timing container: %s', async (suffix) => {
    const { patchMediaTimingXml, readMediaTiming } = await import('../src/media-timing')
    const options = [{ spid: 2, kind: 'video' as const, loop: true }]
    const patched = patchMediaTimingXml(suffix, options)
    expect(readMediaTiming(patched)).toEqual(options)
    const xml = `<p:sld xmlns:p="${NS}">${patched}`
    expect(nodes(xml, 'timing')).toHaveLength(1)
    expect(nodes(xml, 'cMediaNode')).toHaveLength(1)
    const root = nodes(xml, 'cTn').find((n) => n.getAttribute('nodeType') === 'tmRoot')!
    expect(root.getElementsByTagNameNS(NS, 'video')).toHaveLength(1)
  })
})

describe("a clip's volume exports as its media node's vol", () => {
  it('background music at 60 % loops with vol 60000, a quiet clip without loop does not', async () => {
    const music = clip('audio')
    music.loop = true
    music.volume = 0.6
    music.animation = play()
    const quiet = clip('audio')
    quiet.volume = 0.25
    const { bytes } = await exportPptx(deck(music, quiet))
    const slide = (await openPptx(bytes)).deck.slides[0]!
    const vols = nodes(slide.originalXml, 'cMediaNode').map((n) => n.getAttribute('vol'))
    expect(vols.sort()).toEqual(['25000', '60000'])
    expect(loopTargets(slide.originalXml)).toHaveLength(1)
    await schema(bytes)
  })
})
