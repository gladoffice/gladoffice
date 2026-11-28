// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { kind } from './index'
import { FRAME, hasLibrary, themedFlyThrough } from './testing'

const frame = { ...FRAME, mode: 'show' as const, reduced: false, light: false }

describe.skipIf(!hasLibrary)('the platformer layer', () => {
  it('moves each layer by its factor, walks the hero and pops the coins on draw', async () => {
    const { flyThrough, track } = await themedFlyThrough('park')
    const host = document.createElement('div')
    const layer = kind.mount(host, flyThrough, track, frame)
    await layer.ready
    const shift = (name: string) =>
      host.querySelector(`[data-layer="${name}"]`)!.getAttribute('transform')
    const hero = host.querySelector('[data-hero]')!
    // the definitions, the back layers, the lane's four groups, the front layers
    expect(host.querySelectorAll('svg')).toHaveLength(7)
    layer.draw(0.5, true)
    expect(shift('far')).toBe(`translate(${-960 * 0.15} 0)`)
    // the theme's background layers at their old factors (12.4)
    const back = (i: number) =>
      host.querySelector(`[data-back-layer="${i}"]`)!.getAttribute('transform')
    expect(back(0)).toBe('matrix(1 0 0 1 0 0)')
    expect(back(1)).toBe(`matrix(1 0 0 1 ${-960 * 0.15} 0)`)
    expect(shift('near')).toBe('translate(-960 0)')
    expect(shift('front')).toBe(`translate(${-960 * 1.25} 0)`)
    // walking on the flat past the gap, the frames change with the distance
    layer.draw(1, true)
    const walking = hero.getAttribute('href')
    layer.draw(1.02, true)
    expect(hero.getAttribute('href')).not.toBe(walking)
    // the coin past the hero is gone, and comes back going back
    const coin = host.querySelector('[data-coin="c1"]')!
    expect(coin.getAttribute('opacity')).toBe('0')
    layer.draw(0, true)
    expect(coin.getAttribute('opacity')).toBe('1')
    // walking back the hero faces the other way
    expect(hero.getAttribute('transform')).toMatch(/scale\(-1 1\)/)
    layer.destroy()
    expect(host.children).toHaveLength(0)
  })

  it('reduced motion draws the stops only, the hero standing; the light mode keeps the far layer', async () => {
    const { flyThrough, track } = await themedFlyThrough('meadow')
    const host = document.createElement('div')
    const reduced = kind.mount(host, flyThrough, track, { ...frame, reduced: true })
    reduced.draw(0.4, true)
    expect(host.querySelector('[data-layer="near"]')!.getAttribute('transform')).toBe(
      'translate(0 0)',
    )
    reduced.draw(0.6, true)
    expect(host.querySelector('[data-layer="near"]')!.getAttribute('transform')).toBe(
      'translate(-1920 0)',
    )
    reduced.destroy()
    const light = kind.mount(host, flyThrough, track, { ...frame, light: true })
    light.draw(0.5, true)
    expect(host.querySelector('[data-layer="far"]')!.getAttribute('transform')).toBe(
      'translate(0 0)',
    )
    light.destroy()
  })
})
