// SPDX-License-Identifier: Apache-2.0
// svg apply's recordScript (docs/spec/svg-record.md): the drawing's own script run in the
// sandboxed page of a local Chrome; skipped where there is none.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { findBrowser } from '../src/formats/diagrams'
import { run, tempDir } from './helpers'

// a hand turns once in 4 s, a dot swings in 2 s with a rope to it, three lamps light in turn
const SCRIPTED = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200">
<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="240" y1="0" x2="260" y2="0"><stop offset="0" stop-color="#cc0000"/><stop offset="1" stop-color="#cc0001"/></linearGradient></defs>
<rect id="added-1" x="95" y="20" width="10" height="80" fill="#222222"/>
<line id="rope" x1="250" y1="20" x2="250" y2="150" stroke="#0000cc" stroke-width="6"/>
<circle id="dot" cx="250" cy="150" r="10" fill="url(#g)"/>
<g id="lamps"/>
<script><![CDATA[
var get = function (id) { return document.getElementById(id) }
for (var i = 0; i < 3; i++) {
  var lamp = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
  lamp.setAttribute('cx', 320 + i * 25); lamp.setAttribute('cy', 40); lamp.setAttribute('r', 8)
  lamp.setAttribute('fill', '#999999'); get('lamps').appendChild(lamp)
}
document.documentElement.addEventListener('click', function () {})
var lit = 0
;(async function () {
  for (;;) {
    await new Promise(function (next) { setTimeout(next, 500) })
    lit = (lit + 1) % 4
    Array.from(get('lamps').children).forEach(function (lamp, i) {
      lamp.setAttribute('fill', i < lit ? '#ffcc00' : '#999999')
    })
  }
})()
var start = performance.now()
function draw(now) {
  var t = (now - start) / 1000
  get('added-1').setAttribute('transform', 'rotate(' + t * 90 + ' 100 100)')
  var x = 250 + 40 * Math.sin(t * Math.PI)
  get('dot').setAttribute('cx', x); get('rope').setAttribute('x2', x)
  requestAnimationFrame(draw)
}
requestAnimationFrame(draw)
]]></script></svg>`

const record = async (dir: string, svg: string) => {
  const file = join(dir, 'drawing.svg')
  writeFileSync(file, svg)
  writeFileSync(join(dir, 'ops.json'), '[{"op":"recordScript"}]')
  const result = await run(['svg', 'apply', file, '--ops', 'ops.json', '--json'], { cwd: dir })
  return { file, result, warnings: JSON.stringify(result.json().warnings ?? []) }
}

describe.skipIf(!findBrowser())(
  'a drawing that moves by its own script',
  { timeout: 600_000 },
  () => {
    it('svg apply recordScript keeps what the script draws and moves, without the script', async () => {
      const dir = tempDir()
      const { file, result, warnings } = await record(dir, SCRIPTED)
      expect(result.code, result.stdout + result.stderr).toBe(0)
      expect(warnings).toContain('repeats every 4 s')
      expect(warnings).toContain('a click, a key or the pointer')
      expect(warnings).not.toMatch(/keyframes here|error|random/)
      expect(readFileSync(file, 'utf8')).not.toContain('<script')
      for (const t of [0.7, 2.9]) {
        const out = join(dir, `${t}.png`)
        const shot = [
          'svg',
          'export',
          file,
          '--format',
          'png',
          '--time',
          `${t * 1000}`,
          '--out',
          out,
        ]
        const made = await run([...shot, '--background', '#ffffff'], { cwd: dir })
        expect(made.code, made.stderr).toBe(0)
        const png = PNG.sync.read(readFileSync(out))
        const at = (x: number, y: number) => {
          const from = (Math.round(y) * png.width + Math.round(x)) * 4
          return png.data.subarray(from, from + 3).toString('hex')
        }
        const angle = (t * Math.PI) / 2
        expect(at(100 + 70 * Math.sin(angle), 100 - 70 * Math.cos(angle))).toBe('222222')
        const swing = 40 * Math.sin(t * Math.PI)
        expect(at(250 + swing, 150)).toMatch(/^cc000/)
        // the dot is where the script put it, not twice as far
        for (const side of [-13, 13]) expect(at(250 + swing + side, 157)).toBe('ffffff')
        expect(at(250 + swing / 2, 85)).toBe('0000cc')
        const lit = Math.floor(t / 0.5) % 4
        for (const i of [0, 1, 2]) expect(at(320 + i * 25, 40)).toBe(i < lit ? 'ffcc00' : '999999')
      }
    })

    it('a script cannot reach the network or answer with anything but a recording', async () => {
      const dir = tempDir()
      const attempt = `
      var tried = []
      try { tried.push(String(window.RTCPeerConnection)) } catch (e) {}
      fetch('https://example.com/').then(function () { tried.push('fetched') }, function () { tried.push('refused') })
      setTimeout(function () {
        document.getElementById('box').setAttribute('width', tried.join() === 'undefined,refused' ? 50 : 90)
      }, 1000)`
      const box = (script: string) =>
        `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect id="box" width="10" height="10"/><script><![CDATA[${script}]]></script></svg>`
      const tried = await record(dir, box(attempt))
      expect(tried.result.code, tried.result.stdout).toBe(0)
      const saved = readFileSync(tried.file, 'utf8')
      expect(saved).toContain('L50 0')
      expect(saved).not.toContain('L90 0')
      const forged = await record(
        dir,
        box(
          "parent.postMessage({ type: 'gladoffice-svg-recorded', recording: { elements: [{}], added: [] } }, '*')",
        ),
      )
      expect(forged.result.code).not.toBe(0)
      expect(forged.result.stdout).toContain('could not be recorded')
    })
  },
)
