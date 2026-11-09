// SPDX-License-Identifier: Apache-2.0
// One generation slot: node run.mjs <round> <ARM> <n>
// System message = SYSTEM plus the arm's text; user message = the brief (BRIEF, default
// briefs/brief.txt). One DeepSeek call at max_tokens 393216 (the API maximum, as the app sends; MAX_TOKENS overrides); when the answer is not a complete
// deck (fewer than MIN_SLIDES slides, default 6, or no </html>) the slot is tried once more.
// Output: <round>/runs/<RUN>/{deck.html, raw-answer.txt, reasoning.txt, meta.json}
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chat, MODEL } from './ds.mjs'
import { SYSTEM, armText, listArms, readBrief, roundDir, runId } from './arms.mjs'

const [round, arm, n] = process.argv.slice(2)
if (!round || !listArms().includes(arm) || !n)
  throw new Error(`usage: run.mjs <round> <${listArms().join('|')}> <n>`)
const MAX_TOKENS = Number(process.env.MAX_TOKENS) || 393216
const MIN_SLIDES = +(process.env.MIN_SLIDES || 6)
const run = runId(arm, n)
const out = join(roundDir(round), 'runs', run)
mkdirSync(out, { recursive: true })
const guide = await armText(arm)
const system = guide ? `${SYSTEM}\n\n${guide}` : SYSTEM
const brief = readBrief()

for (let attempt = 1; attempt <= 2; attempt++) {
  const t0 = Date.now()
  const r = await chat({
    max_tokens: MAX_TOKENS,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: brief },
    ],
  })
  const secs = (Date.now() - t0) / 1000
  writeFileSync(`${out}/raw-answer.txt`, r.content)
  writeFileSync(`${out}/reasoning.txt`, r.reasoning)
  let html = r.content
  const m = html.match(/```(?:html)?\s*\n([\s\S]*?)```/)
  if (m) html = m[1]
  const s = html.search(/<!doctype html|<html/i)
  if (s > 0) html = html.slice(s)
  writeFileSync(`${out}/deck.html`, html)
  const slides = (html.match(/<section[^>]*class="[^"]*\bslide\b/gi) || []).length
  const closed = /<\/html>/i.test(html)
  const prev = existsSync(`${out}/meta.json`)
    ? JSON.parse(readFileSync(`${out}/meta.json`, 'utf8'))
    : null
  const attempts = (prev?.attempts ?? 0) + 1
  const previous = prev
    ? { finish: prev.finish, slides: prev.slides, closed: prev.closed, usage: prev.usage }
    : undefined
  const meta = {
    run,
    arm,
    model: MODEL,
    max_tokens: MAX_TOKENS,
    systemBytes: Buffer.byteLength(system),
    attempts,
    previous,
    wallSeconds: secs,
    finish: r.finish,
    usage: r.usage,
    slides,
    closed,
  }
  writeFileSync(`${out}/meta.json`, JSON.stringify(meta, null, 2))
  console.log(run, 'attempt', attempt, secs, r.finish, slides, closed, JSON.stringify(r.usage))
  if (slides >= MIN_SLIDES && closed) break
}
