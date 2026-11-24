// SPDX-License-Identifier: Apache-2.0
// The HyperFrames import's messages with the content origin (docs/spec/video.md, 5, An
// untrusted file): what the app takes back from the measuring page, and what the page takes.
import { describe, expect, it } from 'vitest'
import { asMeasureRequest, asMeasured } from './measure-protocol'
import { compositionDocument, type MeasuredComposition } from './read'

const box = { x: 10, y: 20, width: 300, height: 40, rotation: 0 }
const font = {
  family: 'Inter',
  size: 32,
  weight: 700,
  italic: false,
  color: '#ffffff',
  align: 'center',
  lineHeight: 1.2,
  letterSpacing: 0,
}
const PNG = 'data:image/png;base64,AQID'

describe('the measuring messages', () => {
  it('a measured composition from the content origin is checked field by field', () => {
    const good: MeasuredComposition = {
      width: 1280,
      height: 720,
      duration: 6000,
      name: 'harbour',
      nodes: [
        {
          kind: 'text',
          name: 'title',
          box,
          time: { start: 500, duration: 2500 },
          text: 'Morning',
          font: { ...font, align: 'center' },
          opacity: 0.5,
          animations: [
            {
              name: 'rise',
              duration: 800,
              delay: 200,
              iterations: Infinity,
              direction: 'alternate',
              easing: 'ease-out',
            },
          ],
        },
        {
          kind: 'box',
          box,
          fill: '#f2b134',
          stroke: { color: '#000000', width: 2 },
          animations: [],
        },
        { kind: 'image', box, src: PNG, mime: 'image/png', animations: [] },
        {
          kind: 'audio',
          box,
          src: 'data:audio/mpeg;base64,AA==',
          media: { sound: true, volume: 0.5, fadeIn: 300, loop: true },
          animations: [],
        },
      ],
      keyframes: { rise: [{ offset: 0, style: { opacity: '0' } }] },
      notes: [
        { kind: 'script', gsap: true },
        { kind: 'remote', count: 3 },
      ],
    }
    expect(asMeasured(structuredClone(good))).toEqual(good)

    // the whole is not a composition
    for (const bad of [
      null,
      'x',
      [],
      { ...good, width: 0 },
      { ...good, height: NaN },
      { ...good, nodes: {} },
    ])
      expect(asMeasured(bad)).toBeNull()

    // elements that are not well formed, or whose bytes are an address, are dropped
    const dropped = asMeasured({
      ...good,
      nodes: [
        { kind: 'script', box, animations: [] },
        { kind: 'image', box, src: 'https://evil.example/a.png', animations: [] },
        { kind: 'image', box, src: 'javascript:alert(1)', animations: [] },
        { kind: 'video', box, src: 'data:text/html;base64,PHNjcmlwdD4=', animations: [] },
        { kind: 'image', box, src: 'blob:https://gladoffice.com/1', animations: [] },
        { kind: 'text', box, text: 'no font', animations: [] },
        { kind: 'text', box, text: 'x', font: { ...font, size: 'big' }, animations: [] },
        { kind: 'box', box: { ...box, x: Infinity }, animations: [] },
        { kind: 'box', box: { ...box, x: '10' }, animations: [] },
        // kept: a box whose colours are not colours loses them
        {
          kind: 'box',
          box,
          fill: 'url(https://evil.example/)',
          stroke: { color: 'red', width: 1 },
        },
      ],
    })!
    expect(dropped.nodes).toEqual([{ kind: 'box', box, animations: [] }])

    // only the known fields come through; nothing else rides along
    const extra = asMeasured({
      ...good,
      html: '<script>alert(1)</script>',
      nodes: [{ ...good.nodes[0], html: '<img onerror=alert(1)>', style: 'x' }],
      notes: [{ kind: 'script', gsap: 'yes' }, { kind: 'other' }, { kind: 'lottie', name: 'a' }],
      keyframes: { rise: [{ offset: 2, style: { opacity: 0, transform: 'none' } }, 'x'] },
    })!
    expect(extra).not.toHaveProperty('html')
    expect(extra.nodes[0]).toEqual(good.nodes[0])
    expect(extra.notes).toEqual([{ kind: 'lottie', name: 'a' }])
    expect(extra.keyframes).toEqual({ rise: [{ offset: 1, style: { transform: 'none' } }] })

    // and what is taken builds the scene as before
    const { doc } = compositionDocument(asMeasured(structuredClone(good))!)
    expect(doc.pages[0]!.elements.map((e) => e.type)).toEqual(['text', 'shape', 'image'])
  })

  it('a request the measuring page takes is a cleaned page, a name and notes', () => {
    expect(
      asMeasureRequest({
        type: 'gladoffice-content',
        html: '<p>x</p>',
        name: 'a',
        notes: [{ kind: 'script', gsap: false }, { kind: 'bad' }],
      }),
    ).toEqual({ html: '<p>x</p>', name: 'a', notes: [{ kind: 'script', gsap: false }] })
    for (const bad of [null, {}, { html: 1, name: 'a' }, { html: '<p>', name: null }])
      expect(asMeasureRequest(bad)).toBeNull()
  })
})
