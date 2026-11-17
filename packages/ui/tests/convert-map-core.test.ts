// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The conversion map's choosing (docs/spec/conversions.md, 10.8).
import { afterEach, describe, expect, it } from 'vitest'
import { mountConvertMap } from '../src/convert-map-core.js'

const TO: Record<string, string[]> = { docx: ['pdf', 'odt'], pdf: ['docx'], odt: ['docx'] }

/** two boxes: docx and odt together, pdf on its own; each chip has a 40 × 20 box */
function setup(narrow = false, minLength?: number) {
  document.body.innerHTML = `<div class="cmap"><svg class="cmap-arrows"></svg>
    <div class="cmap-box"><h3>Documents</h3><ul>
      <li class="cmap-node" data-ext="docx"><button data-ext="docx" aria-pressed="false">.docx</button></li>
      <li class="cmap-node" data-ext="odt"><button data-ext="odt" aria-pressed="false">.odt</button></li>
    </ul></div>
    <div class="cmap-box"><h3>PDF</h3><ul>
      <li class="cmap-node" data-ext="pdf"><button data-ext="pdf" aria-pressed="false">.pdf</button></li>
    </ul></div></div>`
  const map = document.querySelector<HTMLElement>('.cmap')!
  let x = 0
  for (const n of document.querySelectorAll<HTMLElement>('.cmap-node')) {
    const left = (x += 100)
    n.getBoundingClientRect = () => ({ left, top: 0, width: 40, height: 20 }) as DOMRect
  }
  map.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 100 }) as DOMRect
  const events: string[] = []
  const api = mountConvertMap({
    map,
    targets: (ext) => TO[ext] ?? [],
    narrow: { matches: narrow } as MediaQueryList,
    twoWay: (from, to) => (TO[to] ?? []).includes(from),
    ...(minLength !== undefined && { minLength }),
    onChoose: (ext, quiet) => events.push(`choose ${ext} ${quiet}`),
    onClear: (quiet) => events.push(`clear ${quiet}`),
  })
  const click = (ext: string) =>
    document.querySelector<HTMLElement>(`button[data-ext="${ext}"]`)!.click()
  return { map, api, events, click }
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('convert map core', () => {
  it('choosing a format marks it and its targets and choosing it again clears', () => {
    const { map, api, events, click } = setup()
    click('docx')
    expect(api.chosen).toBe('docx')
    expect(map.dataset.sel).toBe('docx')
    expect(map.querySelector('[data-ext="docx"]')!.classList.contains('is-src')).toBe(true)
    expect([...map.querySelectorAll('.is-to')].map((n) => (n as HTMLElement).dataset.ext)).toEqual([
      'odt',
      'pdf',
    ])
    expect(map.querySelector('button[data-ext="docx"]')!.getAttribute('aria-pressed')).toBe('true')
    click('docx')
    expect(api.chosen).toBe(null)
    expect(map.querySelectorAll('.is-src, .is-to')).toHaveLength(0)
    expect(map.hasAttribute('data-sel')).toBe(false)
    expect(events).toEqual(['choose docx false', 'clear false'])
    api.destroy()
  })

  it('an arrow goes to each target in another box and a two-way target gets a head at both ends', () => {
    const { map, api, click } = setup()
    click('docx')
    const arrows = [...map.querySelectorAll('path.a')]
    // odt shares docx's box: no arrow
    expect(arrows).toHaveLength(1)
    expect(arrows[0]!.getAttribute('marker-end')).toBe('url(#cmap-head)')
    expect(arrows[0]!.getAttribute('marker-start')).toBe('url(#cmap-head)')
    api.destroy()
  })

  it('a target that is not visible gets no arrow', () => {
    const { map, api, click } = setup()
    const pdf = map.querySelector<HTMLElement>('.cmap-node[data-ext="pdf"]')!
    pdf.checkVisibility = () => false
    click('docx')
    expect(map.querySelectorAll('path.a')).toHaveLength(0)
    expect(pdf.classList.contains('is-to')).toBe(true)
    api.destroy()
  })

  it('a target too close for a readable arrow gets no arrow', () => {
    // docx's centre is at x 120, pdf's at 320: 200 px apart, edges 168 px apart with two heads
    const near = setup(false, 160)
    near.click('docx')
    expect(near.map.querySelectorAll('path.a')).toHaveLength(1)
    near.api.destroy()
    const far = setup(false, 180)
    far.click('docx')
    expect(far.map.querySelectorAll('path.a')).toHaveLength(0)
    expect(far.map.querySelector('[data-ext="pdf"]')!.classList.contains('is-to')).toBe(true)
    far.api.destroy()
  })

  it('a narrow screen draws no arrows', () => {
    const { map, api, click } = setup(true)
    click('docx')
    expect(map.querySelectorAll('.is-to')).toHaveLength(2)
    expect(map.querySelectorAll('path.a')).toHaveLength(0)
    api.destroy()
  })

  it('a click the host picks does not choose', () => {
    const { map } = setup()
    const api = mountConvertMap({
      map,
      targets: () => [],
      narrow: { matches: false } as MediaQueryList,
      pick: (ext) => ext === 'pdf',
    })
    document.querySelector<HTMLElement>('button[data-ext="pdf"]')!.click()
    expect(api.chosen).toBe(null)
    api.destroy()
  })
})
