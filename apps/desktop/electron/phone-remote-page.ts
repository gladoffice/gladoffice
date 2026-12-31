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
[hidden] { display: none !important }
main { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px }
#picture { align-self: center; aspect-ratio: var(--ratio); width: min(100%, calc(34vh * var(--ratio))); border-radius: 6px; background: var(--key); overflow: hidden; touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none }
#picture img { display: block; width: 100%; height: 100%; object-fit: contain; pointer-events: none }
#point { color: var(--dim); font-size: 13px; text-align: center }
#notes { flex: 1; min-height: 0; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 20px }
#list { flex: 1; min-height: 0; overflow: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 12px; align-content: start; padding: 4px }
#list button { min-height: 0; padding: 6px; font-weight: 400 }
#list button[aria-current] { outline: 3px solid var(--on) }
#list .off { opacity: .5 }
#list img { display: block; width: 100%; border-radius: 4px; background: var(--bg) }
nav { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 12px }
button { min-height: 64px; border: 0; border-radius: 12px; background: var(--key); color: inherit; font: inherit; font-weight: 600; touch-action: manipulation }
button:focus-visible, #notes:focus-visible { outline: 3px solid var(--on); outline-offset: 2px }
button:disabled { opacity: .4 }
button[aria-pressed=true], button[aria-expanded=true], #next { background: var(--on); color: var(--on-text) }
#next { grid-column: 1 / -1; min-height: 96px }
@media (orientation: landscape) and (max-height: 500px) {
  main { flex-direction: row }
  #picture { align-self: start; flex: none; width: min(45%, calc((100vh - 170px) * var(--ratio))) }
  #point { display: none }
  nav { grid-template-columns: repeat(4, 1fr) }
  #next { grid-column: auto; min-height: 64px }
}
`

const SCRIPT = String.raw`
'use strict'
const at = location.pathname.replace(/\/$/, '')
const el = (id) => document.getElementById(id)
const buttons = ['back', 'black', 'next'].map(el)
let words = {}
let slides = []
let index
let events
let timer
const post = (what) =>
  fetch(at + '/' + what, { method: 'POST', signal: AbortSignal.timeout(5000) })
// after the end the token is a wrong one, and ten of those shut this phone out of the next show
let live = false
function say(text, on) {
  live = on
  if (!live) pictures = []
  el('status').textContent = text
  for (const button of [...buttons, el('slides')]) button.disabled = !on
}

// one picture at a time: the computer draws them, and a browser has few connections to spare
let pictures = []
/** the one on its way */
let loading
function load() {
  const [slide, img] = (live && pictures.shift()) || []
  loading = img
  if (!img) return
  img.onload = img.onerror = () => loading === img && load()
  img.src = at + '/picture/' + slide
}
function newImage() {
  const img = document.createElement('img')
  img.alt = ''
  return img
}
function turn(to) {
  index = to
  const now = newImage()
  el('picture').replaceChildren(now)
  // what was asked for a slide that has gone is dropped, and the next slide is drawn ahead
  pictures = pictures.filter(([, , row]) => row)
  if (slides[to + 1]) pictures.unshift([to + 1, newImage()])
  // a slide added during the show is not among them
  el('picture').hidden = el('point').hidden = !slides[to]
  if (slides[to]) {
    el('picture').style.setProperty('--ratio', slides[to].ratio)
    pictures.unshift([to, now])
  }
  if (!loading) load()
  for (const row of el('list').children) mark(row)
}
function mark(row) {
  if (row.value === String(index)) row.setAttribute('aria-current', 'true')
  else row.removeAttribute('aria-current')
}

const seen = new IntersectionObserver((rows) => {
  for (const { isIntersecting, target } of rows) {
    pictures = pictures.filter(([, , row]) => row !== target)
    const img = target.firstChild
    if (isIntersecting && !img.hasAttribute('src')) pictures.push([target.value, img, target])
  }
  if (!loading) load()
})
function list(open) {
  el('slides').setAttribute('aria-expanded', String(open))
  el('stage').hidden = open
  el('list').hidden = !open
  seen.disconnect()
  pictures = pictures.filter(([, , row]) => !row)
  el('list').replaceChildren()
  if (!open) return
  for (const [slide, { ratio, hidden }] of slides.entries()) {
    const row = document.createElement('button')
    row.value = slide
    row.className = hidden ? 'off' : ''
    row.setAttribute(
      'aria-label',
      words.slide.replace('{n}', slide + 1).replace('{count}', slides.length),
    )
    const img = newImage()
    img.style.aspectRatio = ratio
    row.append(img, String(slide + 1))
    row.onclick = () => {
      send('go/' + slide)
      list(false)
    }
    mark(row)
    el('list').append(row)
    seen.observe(row)
  }
  el('list').querySelector('[aria-current]')?.scrollIntoView({ block: 'center' })
}

// the laser: the last place wins while a request is on its way
let place
let pointing = false
async function point(to) {
  place = to
  if (pointing) return
  pointing = true
  while (live && place !== undefined) {
    const next = place
    place = undefined
    await post('point' + next).catch(() => undefined)
  }
  pointing = false
}
const thousandths = (at, from, length) =>
  Math.round(Math.min(1, Math.max(0, (at - from) / length)) * 1000)
let finger
el('picture').onpointerdown = el('picture').onpointermove = (event) => {
  if (event.type === 'pointerdown' && !el('next').disabled) {
    finger = event.pointerId
    el('picture').setPointerCapture(finger)
  }
  if (event.pointerId !== finger) return
  const box = el('picture').getBoundingClientRect()
  point(
    '/' + thousandths(event.clientX, box.left, box.width) +
      '/' + thousandths(event.clientY, box.top, box.height),
  )
}
el('picture').onpointerup = el('picture').onpointercancel = (event) => {
  if (event.pointerId !== finger) return
  finger = undefined
  point('')
}

function show(change) {
  for (const [name, value] of Object.entries(change)) {
    if (name === 'index') {
      if (value !== index) turn(value)
    } else if (name === 'black') el('black').setAttribute('aria-pressed', String(value))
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
  ;({ words, slides } = JSON.parse(text))
  // a new connection asks again for a picture that the old one lost
  index = undefined
  loading = undefined
  list(false)
  document.documentElement.lang = words.lang
  document.documentElement.dir = words.dir
  for (const id of ['back', 'black', 'next', 'slides', 'point']) el(id).textContent = words[id]
  el('notes').setAttribute('aria-label', words.notes)
  const source = (events = new EventSource(at + '/events'))
  source.onmessage = (event) => {
    say('', true)
    show(JSON.parse(event.data))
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
async function send(what) {
  const answer = await post(what).catch(() => undefined)
  if (!answer?.ok && events.readyState !== 2) later()
}
for (const button of buttons) button.onclick = () => send(button.id)
el('slides').onclick = () => list(el('list').hidden)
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
<main id="stage"><div id="picture"></div><div id="point"></div><div id="notes" role="region" dir="auto" tabindex="0"></div></main>
<div id="list" hidden></div>
<nav><button id="back" disabled></button><button id="black" aria-pressed="false" disabled></button><button id="slides" aria-expanded="false" disabled></button><button id="next" disabled></button></nav>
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
  "img-src 'self' data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "require-trusted-types-for 'script'",
  "trusted-types 'none'",
].join('; ')
