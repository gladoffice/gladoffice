// SPDX-License-Identifier: Apache-2.0
// The design bench's mechanical check (tools/design-bench/check.mjs) on small decks, in Chromium.
// Run: TMPDIR=~/.cache/gladoffice-e2e-tmp node --test tools/tests/design-bench-check.test.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { measureDeck } from '../design-bench/check.mjs'

let browser, dir
before(async () => {
  browser = await chromium.launch()
  dir = mkdtempSync(join(tmpdir(), 'bench-check-'))
})
after(async () => {
  await browser?.close()
  if (dir) rmSync(dir, { recursive: true, force: true })
})

const measure = async (name, body) => {
  const file = join(dir, `${name}.html`)
  writeFileSync(
    file,
    `<!doctype html><style>body{margin:0;font:32px sans-serif}section.slide{position:relative;width:1920px;height:1080px;overflow:hidden;background:#fff}
.card{position:absolute;top:200px;width:500px;height:700px;background:#eee;padding:40px;box-sizing:border-box}</style>
<section class="slide">${body}</section>`,
  )
  return (await measureDeck(browser, file)).findings
}

test('a faint line of 0.12 opacity through text is a crossing', async () => {
  const findings = await measure(
    'faint',
    `<div style="position:absolute;top:100px;left:100px;font-size:80px">THE EXPEDITION STARTS SOON.</div>
<svg style="position:absolute;inset:0" width="1920" height="1080" viewBox="0 0 1920 1080" fill="none">
<path d="M 0 130 C 400 160, 800 100, 1920 140" stroke="rgba(26,31,26,0.13)" stroke-width="12"/></svg>`,
  )
  assert.ok(
    findings.some((f) => f.kind === 'line-crosses-text' && /STARTS SOON/.test(f.message)),
    JSON.stringify(findings),
  )
})

test('a card left with only a heading or mostly empty space is a hollow-box warning', async () => {
  const findings = await measure(
    'hollow',
    `<div class="card" style="left:100px"><h3 style="margin:0">Solo</h3></div>
<div class="card" style="left:700px"><h3 style="margin:0">Team</h3><p>Shared notebooks for the crew.</p></div>
<div class="card" style="left:1300px"></div>`,
  )
  const hollow = findings.filter((f) => f.kind === 'hollow-box')
  assert.equal(hollow.length, 3, JSON.stringify(findings))
  assert.ok(hollow.every((f) => f.severity === 'warn'))
  assert.match(hollow.map((f) => f.message).join('\n'), /holds only 'Solo'/)
  assert.match(hollow.map((f) => f.message).join('\n'), /empty while boxes of its size hold text/)
})

test('a filled card, a lone colour block and a picture frame are not hollow', async () => {
  const lines = Array.from({ length: 9 }, (_, i) => `<p style="margin:0 0 30px">Offline sync for line ${i + 1}.</p>`)
  const findings = await measure(
    'full',
    `<div class="card" style="left:100px">${lines.join('')}</div>
<div class="card" style="left:700px;width:300px;background:#c33"></div>
<div class="card" style="left:1300px"><svg width="420" height="560"><rect width="420" height="560" fill="#9ab"/></svg></div>`,
  )
  assert.deepEqual(
    findings.filter((f) => f.kind === 'hollow-box'),
    [],
  )
})
