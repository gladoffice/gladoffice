// SPDX-License-Identifier: Apache-2.0
// Letters whose look changes, on the page (docs/spec/pptx-mapping.md, Text styles): they stay
// inline, keep their look under a later effect of the text, and leave the text as it was.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { livePieces } from './pieces'
import { artboardPlayer } from './player'
import type { Step } from './timeline'

type Played = { text: string; last: Keyframe; delay: number }
let played: (Played & { el: Element })[] = []
beforeEach(() => {
  played = []
  Object.assign(Element.prototype, {
    animate(this: Element, kf: Keyframe[], o: KeyframeAnimationOptions) {
      const entry = { el: this, text: this.textContent!, last: kf.at(-1)!, delay: Number(o.delay) }
      played.push(entry)
      return { cancel: () => played.splice(played.indexOf(entry), 1), pause() {}, play() {} }
    },
  })
})
afterEach(() => delete (Element.prototype as { animate?: unknown }).animate)

const HTML = '<p>Hey <b>you</b></p>'
const step = (over: Partial<Step>): Step => ({
  id: 'a',
  effect: 'pulse',
  kind: 'emphasis',
  duration: 600,
  delay: 0,
  ...over,
})
const letters = (kf: NonNullable<Step['seg']>['kf'], i?: true): Step['seg'] => ({
  by: 'grapheme',
  n: 6,
  st: 20,
  d: 500,
  kf,
  ...(i && { i }),
})
const underline = step({
  hold: true,
  fwd: true,
  seg: letters(
    [
      { o: 0, ul: 0 },
      { o: 1, ul: 1, fs: 1.5, fw: 1, fc: [255, 0, 0, 1] },
    ],
    true,
  ),
})
const wave = step({
  delay: 1000,
  seg: letters([
    { o: 0, y: 0 },
    { o: 1, y: 5 },
  ]),
})

function show(auto: Step[], html = HTML) {
  const root = document.createElement('div')
  root.innerHTML = `<div data-el-id="a">${html}</div>`
  const node = root.firstElementChild as HTMLElement
  const player = artboardPlayer(root, { auto, clicks: [] }, livePieces)
  player.reset()
  void player.playAuto()
  /** what plays on the page at `t` */
  const at = (t: number) => {
    player.seek(t)
    return played.filter((p) => node.contains(p.el))
  }
  return { node, player, at }
}

describe('letters whose look changes', () => {
  it('each is an inline span with the space after it, and waits for its turn', () => {
    const { node, player, at } = show([{ ...underline, delay: 100 }])
    expect(at(50)).toEqual([])
    expect(node.innerHTML).toBe(HTML)
    const now = at(100)
    expect(now.map((p) => p.text)).toEqual(['H', 'e', 'y ', 'y', 'o', 'u'])
    expect(now.map((p) => p.delay)).toEqual([0, 20, 40, 60, 80, 100])
    expect(now[0]!.last).toMatchObject({
      fontSize: '1.5em',
      fontWeight: '700',
      textDecorationLine: 'underline',
      color: 'rgba(255,0,0,1)',
    })
    expect(node.innerHTML).not.toContain('style')
    player.cancel()
    expect(node.innerHTML).toBe(HTML)
  })

  it('a space that begins a run goes with the letter before it', () => {
    const { node, at } = show([underline], '<p>Hey<b> you</b></p>')
    const now = at(100)
    expect(now.map((p) => p.text)).toEqual(['H', 'e', 'y', ' ', 'y', 'o', 'u'])
    expect(now[3]!.delay).toBe(now[2]!.delay)
    expect(node.textContent).toBe('Hey you')
  })

  it('by word, each word changes at its own time, in whatever styles it is', () => {
    const words = { ...underline, seg: { ...underline.seg!, by: 'word', n: 2, st: 100 } }
    const now = show([words], '<p>Don’<b>t</b> go</p>').at(0)
    expect(now.map((p) => [p.text, p.delay])).toEqual([
      ['Don’', 0],
      ['t', 0],
      [' ', 0],
      ['go', 100],
    ])
  })

  it('a joined word in two styles is one segment, its letters keep their joined forms', () => {
    const { node, player, at } = show([wave], '<p>س<b>لام</b> جميل</p>')
    expect(at(1000).map((p) => [p.text, p.delay])).toEqual([
      ['س\u200d', 0],
      ['\u200dلام', 0],
      ['جميل', 20],
    ])
    player.cancel()
    expect(node.innerHTML).toBe('<p>س<b>لام</b> جميل</p>')
    // alef does not join the letter after it
    expect(
      show([wave], '<p>ا<b>ب</b></p>')
        .at(1100)
        .map((p) => p.text),
    ).toEqual(['ا', 'ب'])
  })

  it('a later effect of the text, by letters or whole, leaves them their look', () => {
    const pulse = step({
      delay: 1000,
      kf: [
        { o: 0, scale: 1 },
        { o: 1, scale: 2 },
      ],
    })
    const { node, player, at } = show([underline, wave, pulse])
    const lined = (list: Played[]) => list.filter((p) => p.last.textDecorationLine === 'underline')
    // while the letters move, each keeps its look inside its own box, and the space between
    // two boxes is underlined on its own
    const both = at(1200)
    expect(lined(both).map((p) => p.text)).toEqual(['H', 'e', 'y', ' ', 'y', 'o', 'u'])
    expect(both.filter((p) => p.last.translate)).toHaveLength(6)
    expect(node.textContent).toBe('Hey you')
    for (const t of [1800, 2200, 3000]) expect(lined(at(t)), `${t} ms`).toHaveLength(6)
    player.finish()
    expect(lined(played.filter((p) => node.contains(p.el)))).toHaveLength(6)
  })

  it('letters that go back to their own look leave the text as it was', () => {
    const { node, at } = show([{ ...underline, hold: undefined }])
    expect(at(300)).toHaveLength(6)
    expect(at(700)).toEqual([])
    expect(node.innerHTML).toBe(HTML)
  })
})
