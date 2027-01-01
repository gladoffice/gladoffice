// SPDX-License-Identifier: Apache-2.0
// SVG Vector, Text (docs/spec/svg-editor.md, The editing box draws the text where the drawing
// shows it): a double-click on a text opens its editing box with every letter where the canvas
// drew it, within 1 CSS px, at any zoom. Measured on the screen, one text at a time: its ink
// before, its ink while it is edited, and the ink of the box's own letters (which place the
// caret and the selection) with the drawing hidden.
import { writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, featureSvg, featureSvgOff, openFile } from './helpers'
import { caretKey } from './helpers/keyboard'

test.skip(!featureSvg, featureSvgOff)

test.setTimeout(180_000)

// the texts are pure red, so their ink is told apart from the selection frame and the paper
const drawing = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240">
  <rect width="320" height="240" fill="#ffffff"/>
  <text id="plain" x="10" y="30" font-family="sans-serif" font-size="24" fill="#ff0000">Hello world</text>
  <text id="serif" x="10" y="60" font-family="serif" font-size="13" font-weight="700" fill="#ff0000">Small bold serif</text>
  <text id="middle" x="240" y="40" text-anchor="middle" font-family="sans-serif" font-size="30" fill="#ff0000">Centre</text>
  <text id="end" x="310" y="90" text-anchor="end" font-family="monospace" font-size="20" fill="#ff0000">At the end</text>
  <text id="hanging" x="10" y="100" dominant-baseline="middle" font-family="sans-serif" font-size="22" fill="#ff0000">Middle line</text>
  <text id="spaced" x="10" y="140" letter-spacing="4" font-style="italic" font-family="serif" font-size="20" fill="#ff0000">Spaced out</text>
  <text id="turned" transform="translate(200 135) rotate(20) scale(1.5)" font-family="sans-serif" font-size="16" fill="#ff0000">Turned</text>
  <g transform="translate(20 160) scale(2 1.5)">
    <text id="grouped" y="30" font-family="sans-serif" font-size="14" fill="#ff0000">In a group</text>
  </g>
  <text id="rtl" x="310" y="228" direction="rtl" font-family="sans-serif" font-size="18" fill="#ff0000">שלום עולם</text>
  <text id="stretched" x="200" y="200" textLength="100" lengthAdjust="spacingAndGlyphs" font-family="sans-serif" font-size="14" fill="#ff0000">AB</text>
  <clipPath id="page"><rect width="320" height="240"/></clipPath>
  <text id="clipped" x="10" y="170" clip-path="url(#page)" font-family="sans-serif" font-size="16" fill="#ff0000">Clipped</text>
</svg>
`,
)

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** the bounding box of the red ink inside `clip` (page px), from a screenshot */
async function inkBox(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
): Promise<Box | null> {
  const png = (await page.screenshot({ clip })).toString('base64')
  const box = await page.evaluate(async (data) => {
    // decoded on the page (its content security policy refuses a data: fetch)
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const c = canvas.getContext('2d')!
    c.drawImage(bitmap, 0, 0)
    const { data: px, width, height } = c.getImageData(0, 0, bitmap.width, bitmap.height)
    let left = Infinity
    let top = Infinity
    let right = -Infinity
    let bottom = -Infinity
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        // red ink: anti-aliased edges blend toward the paper, so a third of the way counts
        if (px[i]! - Math.max(px[i + 1]!, px[i + 2]!) < 80) continue
        left = Math.min(left, x)
        right = Math.max(right, x + 1)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y + 1)
      }
    return left === Infinity ? null : { left, top, right, bottom }
  }, png)
  return (
    box && {
      left: box.left + clip.x,
      top: box.top + clip.y,
      right: box.right + clip.x,
      bottom: box.bottom + clip.y,
    }
  )
}

async function addStyle(page: Page, css: string, id: string) {
  await page.evaluate(
    ([text, key]) => {
      document.getElementById(key!)?.remove()
      const style = document.createElement('style')
      style.id = key!
      style.textContent = text!
      document.head.append(style)
    },
    [css, id],
  )
  // two frames, so the next screenshot shows the new style
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  )
}

/** 100 %, then `steps` zoom steps in (out when negative), each 1.25 times */
async function setZoom(page: Page, svg: Locator, steps: number): Promise<string> {
  const value = svg.locator('.zoom-controls [data-zoom-percent]')
  // the zoom keys load with this group, after the editor has opened (svg-editor.md, Zoom)
  await expect(value).toBeVisible()
  await svg.getByRole('img', { name: /artboard/ }).click({ position: { x: 2, y: 2 } })
  await page.keyboard.press('Control+Alt+Digit1')
  await expect(value).toHaveText('100%')
  for (let i = 0; i < Math.abs(steps); i++) {
    const before = (await value.textContent()) ?? ''
    await page.keyboard.press(steps > 0 ? 'Control+Equal' : 'Control+Minus')
    await expect(value).not.toHaveText(before)
  }
  return (await value.textContent()) ?? ''
}

type Edges = [number, number, number, number]

const edges = (a: Box, b: Box): Edges => [
  a.left - b.left,
  a.top - b.top,
  a.right - b.right,
  a.bottom - b.bottom,
]

/**
 * The offsets (page px, left, top, right, bottom) of the text's ink while its editing box is
 * open from its ink before: `shown`, what the screen shows (the caret, the selection and the
 * frame hidden); `layout`, the box's own letters (drawn red, the drawing hidden), which place
 * the caret and the selection.
 */
async function offsets(
  page: Page,
  svg: Locator,
  id: string,
): Promise<{ shown: Edges; layout: Edges }> {
  const text = svg.locator(`.artboard [data-node-id="${id}"] text`)
  // nothing selected before: the reading before has no handles (the box hides its own)
  await svg.locator('.canvas-viewport').click({ position: { x: 4, y: 4 } })
  // the text's box from its own geometry: WebKit's client rect of an end-anchored text can lag
  // a zoom by the text's width, which put the clip over the inspector, whose None swatch has
  // red ink; and only the canvas, so no panel's ink counts
  const clip = await text.evaluate((element: SVGTextElement) => {
    const box = element.getBBox()
    const matrix = element.getScreenCTM()!
    const corners = [
      [box.x, box.y],
      [box.x + box.width, box.y],
      [box.x, box.y + box.height],
      [box.x + box.width, box.y + box.height],
    ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix))
    const view = element.closest('.canvas-viewport')!.getBoundingClientRect()
    const left = Math.max(view.left, Math.min(...corners.map((p) => p.x)) - 40)
    const top = Math.max(view.top, Math.min(...corners.map((p) => p.y)) - 40)
    const right = Math.min(view.right, Math.max(...corners.map((p) => p.x)) + 40)
    const bottom = Math.min(view.bottom, Math.max(...corners.map((p) => p.y)) + 40)
    return { x: left, y: top, width: right - left, height: bottom - top }
  })
  // only this text's ink counts: the others are hidden
  await addStyle(
    page,
    `.artboard [data-node-id]:not([data-node-id="${id}"]) > text { visibility: hidden }`,
    'measure-one',
  )
  const drawn = (await inkBox(page, clip))!
  // on a letter a third of the way along (a turned text's box is wider than its letters)
  const on = await text.evaluate((element: SVGTextElement) => {
    const cell = element.getExtentOfChar(Math.floor(element.getNumberOfChars() / 3))
    const point = new DOMPoint(cell.x + cell.width / 2, cell.y + cell.height / 2)
    return point.matrixTransform(element.getScreenCTM()!)
  })
  await page.mouse.dblclick(on.x, on.y)
  const box = svg.locator('input.canvas-text-editor')
  await expect(box).toBeFocused({ timeout: 5_000 })
  await box.press(caretKey('End'))
  // the editor's inputs fade their colour (global.css), so the red letters below are only red
  // once that fade is off: at a busy machine's frame rate two frames caught them half-faded
  // the app's own caret would cover the end of the last letter in the half of its blink it shows
  const quiet = `.canvas-text-mark { display: none !important }
     .canvas-text-box, .canvas-text-editor { caret-color: transparent !important; outline: none !important; transition: none !important }
     .canvas-text-editor::selection { background: transparent !important }`
  await addStyle(page, quiet, 'measure-edit')
  const shown = await inkBox(page, clip)
  await addStyle(
    page,
    `${quiet}
     .canvas-text-box, .canvas-text-editor { color: #ff0000 !important; background: transparent !important }
     .artboard [data-node-id="${id}"] text { visibility: hidden }`,
    'measure-edit',
  )
  const layout = await inkBox(page, clip)
  await addStyle(page, '', 'measure-edit')
  await box.press('Escape')
  await expect(box).toHaveCount(0)
  if (!shown || !layout) throw new Error(`${id}: no text while it is edited`)
  return { shown: edges(shown, drawn), layout: edges(layout, drawn) }
}

test('the caret stands at the drawn letters where the box lays its own out otherwise', async ({
  page,
  browserName,
}, testInfo) => {
  await page.goto('/')
  const path = testInfo.outputPath('carets.svg')
  await writeFile(
    path,
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240" font-family="sans-serif" font-size="20">
  <text id="spaces" x="10" y="30">one</text>
  <text id="spacing" x="10" y="80" textLength="250">abcd</text>
  <text id="squeezed" x="10" y="130" textLength="60" lengthAdjust="spacingAndGlyphs">A long line squeezed</text>
  <text id="letter" x="10" y="190" textLength="80" lengthAdjust="spacingAndGlyphs">i</text>
</svg>
`,
  )
  await openFile(page, path)
  const svg = await editor(page, 'svg')
  const box = svg.locator('input.canvas-text-editor')
  const caret = svg.locator('.canvas-text-mark.is-caret')
  const text = (id: string) => svg.locator(`.artboard [data-node-id="${id}"] text`)
  /** how far the caret is from the drawn place before character `index` (-1: after the last) */
  const off = (id: string, index: number) =>
    text(id).evaluate(
      (element: SVGTextElement, [at, byRun]) => {
        const last = element.getNumberOfChars() - 1
        const place =
          at < 0 ? element.getEndPositionOfChar(last) : element.getStartPositionOfChar(at)
        const run = element.getBBox()
        const x = at < 0 && byRun ? run.x + run.width : place.x
        const drawn = new DOMPoint(x, place.y).matrixTransform(element.getScreenCTM()!).x
        const mark = document.querySelector('.canvas-text-mark.is-caret')
        return mark ? Math.abs(mark.getBoundingClientRect().left - drawn) : Infinity
      },
      // WebKit gives a squeezed text's places unsqueezed; Firefox on a Mac gives the run 2 px more
      [index, browserName === 'webkit'] as const,
    )
  const edit = async (id: string) => {
    // on its first letter: a spaced-out text has nothing between its letters. A lone
    // stretched letter goes by its set length: WebKit gives its own place unstretched, and
    // Chromium gives its run too wide at a small zoom
    const on = await text(id).evaluate((element: SVGTextElement) => {
      const cell = element.getExtentOfChar(0)
      const lone = element.getNumberOfChars() === 1
      const width = lone ? element.textLength.baseVal.value : cell.width
      const point = new DOMPoint(cell.x + width / 2, cell.y + cell.height / 2)
      return point.matrixTransform(element.getScreenCTM()!)
    })
    await page.mouse.dblclick(on.x, on.y)
    await expect(box).toBeFocused()
  }
  await expect(text('spaces')).toBeVisible()
  await setZoom(page, svg, 0)

  await edit('spaces')
  await box.fill('a    b    c')
  await box.press(caretKey('End'))
  await expect(text('spaces')).toHaveText('a    b    c')
  await expect.poll(() => off('spaces', -1)).toBeLessThanOrEqual(1)
  await box.press('Escape')

  await edit('spacing')
  await box.press(caretKey('Home'))
  await box.press('ArrowRight')
  await box.press('ArrowRight')
  await expect.poll(() => off('spacing', 2)).toBeLessThanOrEqual(1)
  await box.press('Escape')

  for (const id of ['squeezed', 'letter']) {
    await edit(id)
    await box.press(caretKey('End'))
    await expect.poll(() => off(id, -1)).toBeLessThanOrEqual(1)
    await box.press('Escape')
  }
  // at 10 % the box's own letter can be laid out 0 px wide
  await setZoom(page, svg, -11)
  await edit('letter')
  await box.press(caretKey('End'))
  await expect(caret).toBeVisible()
  await expect.poll(() => off('letter', -1)).toBeLessThanOrEqual(1)
})

const missing: Edges = [NaN, NaN, NaN, NaN]

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

for (const [zoom, steps] of [
  ['100 %', 0],
  ['195 %', 3],
  ['51 %', -3],
] as const) {
  test(`the editing box draws the text where the drawing shows it at ${zoom}`, async ({
    page,
  }, testInfo) => {
    await page.goto('/')
    const path = testInfo.outputPath('texts.svg')
    await writeFile(path, drawing)
    await openFile(page, path)
    const svg = await editor(page, 'svg')
    await expect(svg.locator('.artboard [data-node-id="plain"] text')).toBeVisible()
    expect(await setZoom(page, svg, steps)).toBe(zoom.replace(' ', ''))
    // the selection's handles stay shown: the box hides its own layer's
    const ids = [
      'plain',
      'serif',
      'middle',
      'end',
      'hanging',
      'spaced',
      'turned',
      'grouped',
      'rtl',
      'stretched',
      'clipped',
    ]
    const report: Record<string, { shown: Edges; layout: Edges }> = {}
    for (const id of ids) {
      // a text whose box fails to open or show is reported, and the others still measured
      report[id] = await offsets(page, svg, id).catch(async () => {
        await page.keyboard.press('Escape')
        return { shown: missing, layout: missing }
      })
    }
    console.log(`zoom ${zoom}: ${JSON.stringify(report)}`)
    for (const id of ids) {
      const { shown, layout } = report[id]!
      // what the screen shows: every edge within 1 px
      for (const delta of shown)
        expect(Math.abs(delta), `${id} shown: ${shown.join(', ')}`).toBeLessThanOrEqual(1)
      // the box's own letters (where the caret and the selection go): every edge within 2 px
      // (the browser may hint HTML letters a pixel apart from SVG ones). Windows keeps the
      // stretched text's first letter's anti-aliased edge at its own size, so the 5.35 times
      // stretch widens it 5–6 px at every zoom (svg-editor.md, its known limit). Read from the
      // CI runner's screenshots only, not yet confirmed on a real Windows machine (TODO.md)
      layout.forEach((delta, edge) =>
        expect(Math.abs(delta), `${id} layout: ${layout.join(', ')}`).toBeLessThanOrEqual(
          edge === 0 && id === 'stretched' && process.platform === 'win32' ? 6 : 2,
        ),
      )
    }
  })
}
