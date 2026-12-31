// SPDX-License-Identifier: Apache-2.0
// The one page the phone remote serves (docs/spec/phone-remote.md, Security): the same for every
// show and every phone. Words, notes and times come from the server and go in as text.
import { createHash } from 'node:crypto'

const STYLE = `
:root { color-scheme: light dark; --bg: #fff; --text: #16181d; --dim: #5b6270; --key: #e8eaef; --on: #1f5fd6; --on-text: #fff }
@media (prefers-color-scheme: dark) { :root { --bg: #101216; --text: #f1f3f6; --dim: #a2a9b6; --key: #272b33; --on: #8db4ff; --on-text: #101216 } }
* { box-sizing: border-box }
body { margin: 0; height: 100vh; height: 100dvh; display: flex; flex-direction: column; gap: 12px; padding: 12px max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left)); background: var(--bg); color: var(--text); font: 16px/1.5 system-ui, sans-serif; -webkit-text-size-adjust: 100% }
header { display: flex; flex-wrap: wrap; gap: 4px 16px; font-variant-numeric: tabular-nums }
#slide { font-weight: 600; margin-inline-end: auto }
#clock { color: var(--dim) }
#status { margin: 0 }
#status:empty { display: none }
#notes { flex: 1; min-height: 0; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 20px }
nav { display: grid; grid-template-columns: 1fr 1fr; gap: 12px }
button { min-height: 64px; border: 0; border-radius: 12px; background: var(--key); color: inherit; font: inherit; font-weight: 600; touch-action: manipulation }
button:focus-visible, #notes:focus-visible { outline: 3px solid var(--on); outline-offset: 2px }
button:disabled { opacity: .4 }
button[aria-pressed=true], #next { background: var(--on); color: var(--on-text) }
#next { grid-column: 1 / -1; min-height: 96px }
`

const SCRIPT = String.raw`
'use strict'
const at = location.pathname.replace(/\/$/, '')
const el = (id) => document.getElementById(id)
const buttons = ['back', 'black', 'next'].map(el)
let words = {}
let events
let timer
const post = (what) =>
  fetch(at + '/' + what, { method: 'POST', signal: AbortSignal.timeout(5000) })
function say(text, live) {
  el('status').textContent = text
  for (const button of buttons) button.disabled = !live
}
function show(change) {
  for (const [name, value] of Object.entries(change)) {
    if (name === 'black') el('black').setAttribute('aria-pressed', String(value))
    // a new connection sends the same notes again: they keep their place
    else if (el(name).textContent !== value) {
      el(name).textContent = value
      if (name === 'notes') el('notes').scrollTop = 0
    }
  }
}
function later() {
  say(words.lost || '\u2026', false)
  clearTimeout(timer)
  timer = setTimeout(connect, 1000)
}
let attempt = 0
async function connect() {
  const mine = ++attempt
  clearTimeout(timer)
  // no command against an old slide
  say(words.lost || '…', false)
  if (events) events.close()
  let answer
  let text
  try {
    answer = await post('join')
    text = await answer.text()
  } catch {
    if (mine === attempt) later()
    return
  }
  if (mine !== attempt) return
  if (answer.status !== 200) return say(answer.status === 409 ? text : words.ended || text, false)
  words = JSON.parse(text)
  document.documentElement.lang = words.lang
  document.documentElement.dir = words.dir
  for (const button of buttons) button.textContent = words[button.id]
  el('notes').setAttribute('aria-label', words.notes)
  const source = (events = new EventSource(at + '/events'))
  source.onmessage = (event) => {
    show(JSON.parse(event.data))
    say('', true)
  }
  source.addEventListener('end', () => {
    source.close()
    say(words.ended, false)
  })
  source.onerror = () => {
    source.close()
    if (source === events) later()
  }
}
for (const button of buttons)
  button.onclick = async () => {
    const answer = await post(button.id).catch(() => undefined)
    if (!answer?.ok && events.readyState !== 2) later()
  }
// a phone that slept may hold a dead connection without knowing it
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && events && events.readyState !== 2) connect()
})
connect()
`

export const PAGE = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>GladOffice</title>
<link rel="icon" href="data:,">
<style>${STYLE}</style>
</head>
<body>
<header><span id="slide"></span><span id="elapsed"></span><span id="clock"></span></header>
<p id="status" role="status"></p>
<main id="notes" dir="auto" tabindex="0"></main>
<nav><button id="back" disabled></button><button id="black" aria-pressed="false" disabled></button><button id="next" disabled></button></nav>
<script>${SCRIPT}</script>
</body>
</html>
`

const hash = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`

export const PAGE_CSP = [
  "default-src 'none'",
  `script-src ${hash(SCRIPT)}`,
  `style-src ${hash(STYLE)}`,
  "connect-src 'self'",
  'img-src data:',
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "require-trusted-types-for 'script'",
  "trusted-types 'none'",
].join('; ')
