// SPDX-License-Identifier: Apache-2.0
// View › Record script as animation (docs/spec/svg-record.md): the drawing's own script runs on
// the content origin alone, and what it drew and moved is in the saved file without it.
import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import {
  editor,
  fallbackFileApis,
  featureSvg,
  featureSvgOff,
  openFile,
  saveDownload,
} from './helpers'

test.skip(!featureSvg, featureSvgOff)

// a hand turns once in 4 s, a dot swings in 2 s with a rope to it, three lamps light in turn
const SCRIPTED = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200">
<rect id="hand" x="95" y="20" width="10" height="80" fill="#222222"/>
<circle id="dot" cx="250" cy="150" r="10" fill="#cc0000"/>
<line id="rope" x1="250" y1="20" x2="250" y2="150" stroke="#0000cc" stroke-width="2"/>
<g id="lamps"/>
<script><![CDATA[
try { top.__recordRan = true } catch (e) {}
var get = function (id) { return document.getElementById(id) }
for (var i = 0; i < 3; i++) {
  var lamp = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
  lamp.setAttribute('cx', 320 + i * 25); lamp.setAttribute('cy', 40); lamp.setAttribute('r', 8)
  lamp.setAttribute('fill', '#999999'); get('lamps').appendChild(lamp)
}
var lit = 0
setInterval(function () {
  lit = (lit + 1) % 4
  Array.from(get('lamps').children).forEach(function (lamp, i) {
    lamp.setAttribute('fill', i < lit ? '#ffcc00' : '#999999')
  })
}, 500)
var start = performance.now()
function draw(now) {
  var t = (now - start) / 1000
  get('hand').setAttribute('transform', 'rotate(' + t * 90 + ' 100 100)')
  var x = 250 + 40 * Math.sin(t * Math.PI)
  get('dot').setAttribute('cx', x); get('rope').setAttribute('x2', x)
  requestAnimationFrame(draw)
}
requestAnimationFrame(draw)
]]></script></svg>`

test('Record script as animation keeps what the script draws and moves, without the script', async ({
  page,
  context,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const path = testInfo.outputPath('scripted.svg')
  await writeFile(path, SCRIPTED)
  await openFile(page, path)
  const root = await editor(page, 'svg')
  await root.getByRole('button', { name: 'View', exact: true }).click()
  await root.getByRole('menuitem', { name: 'Record script as animation' }).click()
  await expect(page.getByText('repeats every 4 s')).toBeVisible({ timeout: 60_000 })
  expect(await page.evaluate(() => '__recordRan' in window)).toBe(false)
  await expect(page.locator('iframe[src*="svg-record"]')).toHaveCount(0)

  const { bytes } = await saveDownload(page, testInfo, 'recorded.svg')
  const saved = bytes.toString('utf8')
  expect(saved).not.toContain('<script')

  // the saved file alone, stopped at a moment, beside what the script says of that moment
  const viewer = await context.newPage()
  await viewer.setContent(`<body style="margin:0">${saved}</body>`)
  for (const t of [0.3, 1.2, 2.6, 3.4]) {
    const at = await viewer.evaluate((ms) => {
      const svg = document.querySelector('svg')!
      for (const animation of document.getAnimations()) {
        animation.pause()
        animation.currentTime = ms
      }
      svg.pauseAnimations()
      svg.setCurrentTime(ms / 1000)
      const middle = (element: Element) => {
        const { x, y, width, height } = element.getBoundingClientRect()
        return { x: x + width / 2, y: y + height / 2 }
      }
      const circles = [...svg.querySelectorAll('circle')]
      return {
        hand: middle(svg.querySelector('#hand')!),
        dot: middle(svg.querySelector('#dot')!),
        // without its stroke: Firefox adds room for a mitre that a straight path does not have
        rope: svg.querySelector<SVGPathElement>('#rope')!.getBBox().width,
        lit: circles.filter((circle) => getComputedStyle(circle).fill === 'rgb(255, 204, 0)')
          .length,
      }
    }, t * 1000)
    const angle = (t * Math.PI) / 2
    const swing = 40 * Math.sin(t * Math.PI)
    expect(Math.abs(at.hand.x - (100 + 40 * Math.sin(angle)))).toBeLessThan(1)
    expect(Math.abs(at.hand.y - (100 - 40 * Math.cos(angle)))).toBeLessThan(1)
    expect(Math.abs(at.dot.x - (250 + swing))).toBeLessThan(1)
    expect(at.dot.y).toBeCloseTo(150, 0)
    expect(Math.abs(at.rope - Math.abs(swing))).toBeLessThan(1)
    expect(at.lit).toBe(Math.floor(t / 0.5) % 4)
  }
})

// docs/spec/svg-editor.md, A script that never returns: this browser runs the frame in the
// app's process, so the loop holds the app too until it is ended
test('a script that never returns is ended, and the app goes on', async ({ page }, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const path = testInfo.outputPath('endless.svg')
  await writeFile(
    path,
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">' +
      '<rect id="box" width="50" height="50"/><script>' +
      'document.getElementById("box").setAttribute("x", "90")\nfor (;;) {}</script></svg>',
  )
  await openFile(page, path)
  const root = await editor(page, 'svg')
  await root.getByRole('button', { name: 'View', exact: true }).click()
  await root.getByRole('menuitem', { name: 'Record script as animation' }).click()
  await expect(page.getByText('It reported an error while it ran.')).toBeVisible({
    timeout: 60_000,
  })
  await expect(page.locator('iframe[src*="svg-record"]')).toHaveCount(0)
  const { bytes } = await saveDownload(page, testInfo, 'ended.svg')
  expect(bytes.toString('utf8')).not.toContain('<script')
})
