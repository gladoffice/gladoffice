// SPDX-License-Identifier: Apache-2.0
// A file's own script that never returns (docs/spec/svg-editor.md, Import safety).
import { runInNewContext } from 'node:vm'
import { GUARD } from '@gladoffice/artboard/code/page-policy.mjs'
import { describe, expect, it } from 'vitest'
import { guardLoops } from './loop-guard'

const drawing = (script: string) => `<svg xmlns="http://www.w3.org/2000/svg">${script}</svg>`
const cdata = (code: string) => drawing(`<script><![CDATA[${code}]]></script>`)
/** the script as the page's parser reads it */
const scriptOf = (markup: string) =>
  new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('script')!.textContent!

/** Runs `code` behind the page's guard, on a clock that moves `tick` ms a reading. */
async function run(code: string, tick = 0) {
  let now = 0
  const tasks: (() => void)[] = []
  const window: Record<string, unknown> = {
    performance: { now: () => (now += tick) },
    setTimeout: (task: () => void) => tasks.push(task),
    log: [] as unknown[],
  }
  window.window = window
  runInNewContext(GUARD, window)
  const guarded = scriptOf(await guardLoops(cdata(code)))
  const task = (source: string) => {
    runInNewContext(source, window, { timeout: 5000 })
    for (const end of tasks.splice(0)) end()
  }
  return { log: window.log as unknown[], start: () => task(guarded), task, guarded }
}

describe('a loop that never returns', () => {
  it.each([
    'for (;;);',
    'for (;;) {}',
    'while (true) log.length',
    'do log.length; while (true)',
    'do { log.length } while (true)',
    'outer: for (;;) { for (;;) continue outer }',
    'for (;;) { try { for (;;) {} } catch (e) {} }',
    'if (log) while (true) log.length; else log.length',
    'const f = () => { while (1) /* wait */ ; }; f()',
    'for (const x of (function* () { for (;;) yield 1 })()) log.length',
  ])('%s is ended', async (code) => {
    const { start } = await run(code, 100)
    expect(start).toThrow(/A loop/)
  })
})

it('a script with loops does what it did, and as long as it returns it may run again and again', async () => {
  const code = `
    'use strict'
    var made = []
    for (let i = 0; i < 3; i++) made.push(() => i)
    log.push(made.map((f) => f()).join())
    a: for (const x of [1, 2, 3]) { for (const y in { p: 1, q: 2 }) { if (x === 2) continue a; if (x === 3) break a; log.push(x + y) } }
    let n = 0
    do n++
    while (n < 5)
    log.push(n)
    while (n --> 0) if (n & 1) log.push(\`\${n}<\`); else continue
    if (n) for (var k = 0; k < 2; k++) log.push(k); else log.push('no')
    function late() { for (let i = 0; i < 200; i++) log.length; log.push('late') }`
  const plain: unknown[] = []
  runInNewContext(`${code}\nlate(); late()`, { log: plain })
  const { log, start, task } = await run(code, 1000)
  start()
  task('late()')
  task('late()')
  expect(log).toEqual(plain)
})

it('a script without loops, one the parser cannot read and the rest of the drawing stay as they are', async () => {
  for (const markup of [
    cdata('go(1 < 2 && "]")'),
    cdata('for (;;) { oh no'),
    drawing('<script href="a.js"/><text>for (;;) {}</text><title>script</title>'),
  ])
    expect(await guardLoops(markup)).toBe(markup)
})

it('a script written with entities is read and written as the page reads it', async () => {
  const markup = drawing(
    '<script type="text/javascript">for (;1 &lt; 2 &amp;&amp; a;) go()</script>',
  )
  const guarded = await guardLoops(markup)
  expect(guarded).toContain('<script type="text/javascript">')
  expect(scriptOf(guarded)).toMatch(/^for \(;1 < 2 && a;\) \{.*go\(\)\}$/)
})
