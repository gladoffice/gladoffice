// SPDX-License-Identifier: Apache-2.0
/* global FS */
// Convert each fixture in a fresh page; report startup and conversion times.
import { chromium } from 'playwright'
import { writeFile } from 'node:fs/promises'
// usage: node run.mjs <out dir> <fixture>:<LibreOffice filter>:<extension> ...
const [, , outDir, ...jobs] = process.argv
const browser = await chromium.launch()
for (const job of jobs) {
  const [input, filter, ext] = job.split(':')
  await fetch(`http://127.0.0.1:4177/job?filter=${encodeURIComponent(filter)}&ext=${ext}`)
  const page = await browser.newPage()
  const logs = []
  let done = null
  const t0 = Date.now()
  const onLog = (text) => {
    logs.push(text)
    if (text.startsWith('LOWA-')) done = text
  }
  page.on('console', (m) => onLog(m.text()))
  page.on('worker', (w) => w.on('console', (m) => onLog(m.text())))
  page.on('pageerror', (e) => logs.push('pageerror ' + e.message))
  await page.goto(`http://127.0.0.1:4177/?in=${input}`)
  const deadline = Date.now() + 300_000
  while (!done && Date.now() < deadline) await new Promise((r) => setTimeout(r, 250))
  const total = Date.now() - t0
  let size = 0
  if (done?.startsWith('LOWA-DONE')) {
    const bytes = await page.evaluate((e) => Array.from(FS.readFile('/tmp/output.' + e)), ext)
    size = bytes.length
    await writeFile(`${outDir}/${input}.${ext}`, Buffer.from(bytes))
  }
  console.log(JSON.stringify({ input, ext, total, done, size }))
  if (!done?.startsWith('LOWA-DONE')) console.log(logs.slice(-15).join('\n'))
  await page.close()
}
await browser.close()
