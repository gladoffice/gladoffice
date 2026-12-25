// SPDX-License-Identifier: Apache-2.0
// The detector on a page with planted faults and correct look-alikes (docs/testing/overflow.md,
// Detector): it must name every fault and nothing else.
import { expect, test } from '@playwright/test'
import { CONTENT, measureOverflow, type FaultKind } from './overflow-detector'

const long = 'Bedingte Formatierung verwalten'
const row = 'width: 90px; white-space: nowrap;'

/** each fault's id is the kind the detector must give it */
const faults: [FaultKind, string, string][] = [
  ['cut', 'cut', `<button class="t" style="${row} overflow: hidden">${long}</button>`],
  [
    'cut-height',
    'height',
    `<div class="t" style="height: 16px; font: 14px/22px sans-serif; overflow: hidden; width: 100px">${long}</div>`,
  ],
  [
    'ellipsis',
    'dots',
    `<div class="t" style="${row} overflow: hidden; text-overflow: ellipsis">${long}</div>`,
  ],
  ['spill', 'spill', `<button class="t" style="${row}">${long}</button>`],
  [
    'overlap',
    'overlap',
    `<div style="display: flex; width: 120px; white-space: nowrap"><span class="t" style="width: 60px">${long}</span><span>Other text</span></div>`,
  ],
  [
    'outside',
    'window',
    `<div style="position: fixed; left: calc(100vw - 40px); top: 4px; width: 200px"><button class="t">Apply now</button></div>`,
  ],
  [
    'outside',
    'dialog',
    `<div role="dialog" style="background: #eee; width: 120px; height: 40px; display: flex"><button class="t" style="margin-left: 80px; flex: none">Cancel all</button></div>`,
  ],
  ['placeholder', 'hint', `<input class="t" style="width: 60px" placeholder="${long}" />`],
  // Thai marks above and below the letters, in a row made for Latin
  [
    'cut-height',
    'thai',
    `<div class="t" style="height: 12px; font: 16px/12px 'Noto Sans Thai', sans-serif; overflow: hidden">ที่นี่ผู้ใหญ่ญู่</div>`,
  ],
]

const correct: [string, string][] = [
  ['fits', `<button>${long}</button>`],
  [
    'dots with a tooltip',
    `<div title="${long}" style="${row} overflow: hidden; text-overflow: ellipsis">${long}</div>`,
  ],
  [
    'dots with a tooltip set on hover',
    `<div onpointerenter="this.title = this.textContent" style="${row} overflow: hidden; text-overflow: ellipsis">${long}</div>`,
  ],
  ['scrolls', `<div style="${row} overflow-x: auto"><button>${long}</button></div>`],
  [
    'for screen readers only',
    `<span style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%)">${long}</span>`,
  ],
  [
    'the label of an icon-only button',
    `<button>+<span style="position: absolute; width: 1px; height: 1px; overflow: hidden"><strong>${long}</strong></span></button>`,
  ],
  [
    'a panel over a text',
    `<div style="position: relative">Under the panel<div style="position: absolute; inset: 0 auto auto 0; background: #fff">Panel text</div></div>`,
  ],
  [
    'a toast that takes no pointer',
    `<div style="position: relative">Under the toast<div style="position: absolute; inset: 0 auto auto 0; background: #333; pointer-events: none"><span>Toast text</span></div></div>`,
  ],
  [
    'line height under one',
    `<div style="font: 14px/12px sans-serif; height: 12px; overflow: hidden">Save</div>`,
  ],
  [
    'a badge on a corner',
    `<button style="position: relative; width: 40px; height: 40px">A<span style="position: absolute; right: -14px; top: 2px; white-space: nowrap">12</span></button>`,
  ],
  ['a collapsed panel', `<div style="height: 0; overflow: hidden"><button>${long}</button></div>`],
  [
    'a wrapped label',
    `<button style="width: 110px; white-space: normal">${long} und mehr</button>`,
  ],
]

test('the detector names every planted fault and nothing else', async ({ page }) => {
  const body = [
    ...faults.map(([, id, html]) => `<section id="${id}">${html}</section>`),
    ...correct.map(([name, html]) => `<section data-fine="${name}">${html}</section>`),
  ].join('\n')
  await page.setContent(`<!doctype html><style>
    body { font: 14px/20px sans-serif } section { margin: 12px 0; min-height: 24px }
    </style>${body}`)
  const { faults: found } = await page.evaluate(measureOverflow, { wide: false, content: CONTENT })
  const sections = await page.evaluate(
    (faults) =>
      faults.map(({ rect, kind, text }) => {
        const all = [...document.querySelectorAll('section')]
        const at = all.find((section) => {
          const inside = [...section.querySelectorAll('*')].some((el) => {
            const r = el.getBoundingClientRect()
            return (
              rect.x >= r.left - 2 &&
              rect.x <= r.right + 2 &&
              rect.y >= r.top - 8 &&
              rect.y + rect.height <= r.bottom + 12
            )
          })
          return inside
        })
        return `${kind} in ${at?.id || at?.dataset.fine || '?'}: ${text}`
      }),
    found,
  )
  const named = [...new Set(sections.map((line) => line.split(':')[0]!))].sort()
  expect(named, sections.join('\n')).toEqual(faults.map(([kind, id]) => `${kind} in ${id}`).sort())

  // letters 10 % wider: what fits exactly may be cut, and the mark says so
  await page.setContent(
    `<div style="width: max-content; overflow: hidden; white-space: nowrap" id="exact">${long}</div>`,
  )
  await page.evaluate(() => {
    const box = document.querySelector<HTMLElement>('#exact')!
    box.style.width = `${box.offsetWidth + 2}px`
  })
  const measure = (wide: boolean) =>
    page.evaluate(measureOverflow, { wide, content: CONTENT }).then((m) => m.faults)
  expect(await measure(false)).toEqual([])
  expect(await measure(true)).toMatchObject([{ kind: 'cut', wide: true }])
})
