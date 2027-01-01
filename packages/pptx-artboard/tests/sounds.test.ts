// SPDX-License-Identifier: Apache-2.0
// Sounds on transitions and effects (docs/spec/sound-effects.md, PowerPoint).
import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import {
  createDocument,
  createPage,
  createShape,
  createText,
  type ArtboardDocument,
  type ElementAnimation,
} from '@gladoffice/artboard/model'
import { openPptx, savePptx, setSlideTransitionSoundLoop } from '@gladoffice/pptx-engine'
import { encodeWav } from '@gladoffice/music-core'
import { sfxWav } from '@gladoffice/music-core/sfx'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'
import { toBase64 } from '@gladoffice/platform/base64'

const fx = (over: Partial<ElementAnimation>): ElementAnimation => ({
  effect: 'fade',
  duration: 500,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
/** a WAV that is not one of GladOffice's sounds */
const bell = encodeWav([new Float32Array(64).map((_, i) => Math.sin(i / 3) * 0.5)], 22050)
const imported = { name: 'bell.wav', src: `data:audio/wav;base64,${toBase64(bell)}` }

function deck(): ArtboardDocument {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Sounds' })
  doc.kind = 'deck'
  doc.pages = [
    {
      ...createPage(),
      transition: { effect: 'fade', duration: 500 },
      transitionSound: 'applause',
      elements: [
        createShape({ id: 's1', animation: fx({ sound: 'pop' }) }),
        createShape({ id: 's2', animation: fx({ effect: 'zoom', trigger: 'click', order: 1 }) }),
        createText({
          id: 't1',
          text: 'one\ntwo',
          animation: fx({ trigger: 'click', order: 2, byParagraph: true, sound: imported }),
        }),
      ],
    },
    { ...createPage(), transitionSound: 'coin' },
    { ...createPage(), transition: { effect: 'cube', duration: 800 }, transitionSound: 'applause' },
  ]
  return doc
}

const files = (bytes: Uint8Array) => unzipSync(bytes)
async function slides(bytes: Uint8Array): Promise<string[]> {
  const opened = await openPptx(bytes)
  const zip = files(bytes)
  return opened.deck.slides.map((s) => strFromU8(zip[s.path]!))
}
const wavs = (bytes: Uint8Array) =>
  Object.keys(files(bytes)).filter((k) => /^ppt\/media\/.*\.wav$/.test(k))

describe('sounds in PowerPoint files', () => {
  it('replacing a private recording with Pop and then removing Pop leaves no audio', async () => {
    const original = deck()
    original.pages = [{ ...createPage(), transitionSound: imported }]
    const { bytes } = await exportPptx(original)
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    doc.pages[0]!.transitionSound = 'pop'
    const first = await savePptxOnto(doc, { bytes, source, snapshot })
    const base = { ...first, snapshot: structuredClone(doc) }
    delete doc.pages[0]!.transitionSound
    const saved = await savePptxOnto(doc, base)
    expect(wavs(saved.bytes)).toEqual([])
    expect(strFromU8(files(saved.bytes)['ppt/slides/_rels/slide1.xml.rels']!)).not.toContain(
      '/audio',
    )
    expect(wavs(first.bytes).map((k) => files(first.bytes)[k])).toEqual([sfxWav('pop')])
  })

  it('removing a transition recording removes its file and audio link', async () => {
    const original = deck()
    original.pages = [{ ...createPage(), transitionSound: { ...imported, name: 'memo.wav' } }]
    const { bytes } = await exportPptx(original)
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    expect(doc.pages[0]!.transitionSound).toMatchObject({ name: 'memo.wav' })
    delete doc.pages[0]!.transitionSound
    const saved = await savePptxOnto(doc, { bytes, source, snapshot })
    expect((await slides(saved.bytes))[0]).not.toContain('sndAc')
    expect(strFromU8(files(saved.bytes)['ppt/slides/_rels/slide1.xml.rels']!)).not.toContain(
      '/audio',
    )
    expect(wavs(saved.bytes)).toEqual([])
  })

  it('a transition sound exports as p:sndAc with an embedded wav and its file name', async () => {
    const { bytes } = await exportPptx(deck())
    const [one, two, three] = await slides(bytes)
    expect(one).toMatch(
      /<p:transition\b[^>]*><p:fade\/><p:sndAc><p:stSnd><p:snd [^>]*r:embed="rId\d+" name="applause.wav"\/><\/p:stSnd><\/p:sndAc><\/p:transition>/,
    )
    // a sound without a transition, and both halves of an AlternateContent transition
    expect(two).toMatch(/<p:transition><p:sndAc><p:stSnd><p:snd [^>]*name="coin.wav"\/>/)
    expect(three!.match(/name="applause.wav"/g)).toHaveLength(2)
    const zip = files(bytes)
    expect(strFromU8(zip['[Content_Types].xml']!)).toContain(
      '<Default Extension="wav" ContentType="audio/wav"/>',
    )
    // one part per sound, shared by the slides that play it
    expect(wavs(bytes)).toHaveLength(4)
    const applause = wavs(bytes).find((k) => zip[k]!.length === sfxWav('applause').length)!
    expect(zip[applause]).toEqual(sfxWav('applause'))
    expect(strFromU8(zip['ppt/slides/_rels/slide1.xml.rels']!)).toMatch(
      /Type="http:\/\/schemas.openxmlformats.org\/officeDocument\/2006\/relationships\/audio" Target="..\/media\/sound\d+.wav"/,
    )
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
  })

  it("an effect sound exports in the effect's subTnLst with a fresh cTn id", async () => {
    const { bytes } = await exportPptx(deck())
    const [one] = await slides(bytes)
    const nodes = [...one!.matchAll(/<p:subTnLst>[\s\S]*?<\/p:subTnLst>/g)].map((m) => m[0])
    // the fade's pop and the first paragraph's bell; the zoom and the second paragraph have none
    expect(nodes).toHaveLength(2)
    expect(nodes[0]).toContain('name="pop.wav"')
    expect(nodes[1]).toContain('name="bell.wav"')
    const ids = [...one!.matchAll(/<p:cTn\b[^>]*\bid="(\d+)"/g)].map((m) => m[1])
    expect(new Set(ids).size).toBe(ids.length)
    // it starts with its own effect
    const effectIds = [...one!.matchAll(/<p:cTn\b[^>]*\bid="(\d+)"[^>]*presetClass=/g)].map(
      (m) => m[1],
    )
    expect(nodes[0]).toContain(`<p:tn val="${effectIds[0]}"/>`)
    expect(nodes[0]).toMatch(/masterRel="sameClick"/)
  })

  it('a deck with sounds passes the OOXML schema check', async () => {
    if (!xmllintAvailable()) return
    expect(await validatePptx((await exportPptx(deck())).bytes)).toEqual([])
  })

  it('transition and effect sounds round-trip through PowerPoint', async () => {
    const { doc, report } = await importPptx((await exportPptx(deck())).bytes)
    expect(doc.pages.map((p) => p.transitionSound)).toEqual(['applause', 'coin', 'applause'])
    const [s1, s2, t1] = doc.pages[0]!.elements
    // an effect with a sound is still the effect it is
    expect(report.items.map((item) => item.code)).not.toContain('animation.effect')
    expect(s1!.animation?.sound).toBe('pop')
    expect(s2!.animation?.sound).toBeUndefined()
    expect(t1!.animation).toMatchObject({ byParagraph: true, sound: imported })
  })

  it('changing the second fade keeps its own looping recording when both sound alike', async () => {
    const original = deck()
    original.pages = [imported, 'coin' as const].map((transitionSound) => ({
      ...createPage(),
      transitionSound,
      transition: { effect: 'fade', duration: 600 },
    }))
    const first = await exportPptx(original)
    const opened = await openPptx(first.bytes)
    const second = opened.deck.slides[1]!
    opened.archive.entries.set(wavs(first.bytes)[1]!, bell)
    expect(setSlideTransitionSoundLoop(second, true)).toBe(true)
    const bytes = await savePptx(opened)
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    doc.pages[1]!.transition!.duration = 900
    const saved = await savePptxOnto(doc, { bytes, source, snapshot })
    const slide = (await slides(saved.bytes))[1]!
    expect(slide).toContain('dur="900"')
    expect(slide).toContain('<p:stSnd loop="1">')
    const rels = 'ppt/slides/_rels/slide2.xml.rels'
    expect(files(saved.bytes)[rels]).toEqual(files(bytes)[rels])
  })

  it('changing the fade duration keeps the recording looping', async () => {
    const original = deck()
    original.pages[0]!.transition!.duration = 600
    const opened = await openPptx((await exportPptx(original)).bytes)
    expect(setSlideTransitionSoundLoop(opened.deck.slides[0]!, true)).toBe(true)
    const bytes = await savePptx(opened)
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    doc.pages[0]!.transition!.duration = 900
    const saved = await savePptxOnto(doc, { bytes, source, snapshot })
    const [slide] = await slides(saved.bytes)
    expect(slide).toContain('dur="900"')
    expect(slide).toContain('<p:stSnd loop="1">')
  })

  it('undoing removal of a transition recording restores looping after a save', async () => {
    const original = deck()
    original.pages = [{ ...createPage(), transitionSound: imported }]
    const opened = await openPptx((await exportPptx(original)).bytes)
    expect(setSlideTransitionSoundLoop(opened.deck.slides[0]!, true)).toBe(true)
    const bytes = await savePptx(opened)
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    delete doc.pages[0]!.transitionSound
    const base = { bytes, source, snapshot }
    expect(wavs((await savePptxOnto(doc, base)).bytes)).toEqual([])
    const back = structuredClone(snapshot)
    back.pages[0]!.transition = { effect: 'push', duration: 500 }
    const saved = await savePptxOnto(back, base)
    expect((await slides(saved.bytes))[0]).toContain('<p:stSnd loop="1">')
    expect(files(saved.bytes)[wavs(saved.bytes)[0]!]).toEqual(bell)
  })

  it('an imported sound keeps its bytes and name through import, save and export', async () => {
    const first = await exportPptx(deck())
    const opened = await importPptx(first.bytes)
    const base = {
      bytes: first.bytes,
      source: opened.source,
      snapshot: structuredClone(opened.doc),
    }
    // unchanged: the slides are the same bytes
    const kept = await savePptxOnto(structuredClone(opened.doc), base)
    expect(await slides(kept.bytes)).toEqual(await slides(first.bytes))
    // a new transition keeps the sound and reuses its part
    const doc = structuredClone(opened.doc)
    doc.pages[1]!.transition = { effect: 'push', duration: 500 }
    doc.pages[1]!.transitionSound = imported
    doc.pages[0]!.elements[0]!.animation = fx({ effect: 'zoom', sound: 'thud' })
    const saved = await savePptxOnto(doc, base)
    const zip = files(saved.bytes)
    const recordings = wavs(saved.bytes).map((path) => zip[path])
    expect(recordings).toHaveLength(4)
    expect(recordings).not.toContainEqual(sfxWav('coin'))
    const [one, two] = await slides(saved.bytes)
    expect(two).toMatch(/<p:push[^>]*\/><p:sndAc><p:stSnd><p:snd [^>]*name="bell.wav"/)
    expect(one!.match(/<p:subTnLst>/g)).toHaveLength(2)
    expect(one).toContain('name="thud.wav"')
    expect(one).not.toContain('name="pop.wav"')
    const back = await importPptx(saved.bytes)
    expect(back.doc.pages[1]!.transitionSound).toEqual(imported)
    expect(back.doc.pages[0]!.elements[0]!.animation?.sound).toBe('thud')
    // removing them leaves none behind
    delete doc.pages[1]!.transitionSound
    delete doc.pages[0]!.elements[0]!.animation!.sound
    const quiet = await importPptx((await savePptxOnto(doc, base)).bytes)
    expect(quiet.doc.pages[1]!.transitionSound).toBeUndefined()
    expect(quiet.doc.pages[0]!.elements[0]!.animation?.sound).toBeUndefined()
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })
})
