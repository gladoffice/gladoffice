// SPDX-License-Identifier: Apache-2.0
// The page a phone gets (docs/spec/phone-remote.md, Security, 9), run in jsdom with a server
// that is only a script of answers.
import { createHash } from 'node:crypto'
import { JSDOM } from 'jsdom'
import { afterEach, expect, it, vi } from 'vitest'
import { PAGE, PAGE_CSP } from './phone-remote-page'

const words = {
  lang: 'ar',
  dir: 'rtl',
  next: 'Next',
  back: 'Back',
  black: 'Black screen',
  notes: 'Speaker notes',
  slides: 'Slides',
  slide: 'Slide {n} of {count}',
  point: 'Touch to point',
  lost: 'Lost',
  ended: 'Ended',
  taken: 'Taken',
}

const slides = [2, 2, 0.5].map((ratio, i) => ({ ratio, hidden: i === 1 }))

/** what is in view is what the test says */
class Seen {
  static see: (rows: Element[], isIntersecting?: boolean) => void
  rows = new Set<Element>()
  constructor(heard: (rows: { isIntersecting: boolean; target: Element }[]) => void) {
    Seen.see = (rows, isIntersecting = true) =>
      heard(rows.filter((r) => this.rows.has(r)).map((target) => ({ isIntersecting, target })))
  }
  observe(row: Element) {
    this.rows.add(row)
  }
  unobserve(row: Element) {
    this.rows.delete(row)
  }
  disconnect() {
    this.rows.clear()
  }
}

class Stream {
  static made: Stream[] = []
  readyState = 1
  onmessage?: (event: { data: string }) => void
  onerror?: () => void
  end?: () => void
  constructor(readonly url: string) {
    Stream.made.push(this)
  }
  addEventListener(_: string, heard: () => void) {
    this.end = heard
  }
  close() {
    this.readyState = 2
  }
}

let page: JSDOM | undefined
afterEach(() => {
  page?.window.close()
  Stream.made = []
})

function open(answer: (url: string) => { status: number; text: string } | Error) {
  const asked: string[] = []
  const images: HTMLImageElement[] = []
  page = new JSDOM(PAGE, {
    url: 'http://192.168.1.20:5000/token',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      Object.defineProperty(window.HTMLImageElement.prototype, 'src', {
        set(this: HTMLImageElement, src: string) {
          this.setAttribute('src', src)
          images.push(this)
        },
      })
      Object.assign(window, {
        EventSource: Stream,
        IntersectionObserver: Seen,
        AbortSignal,
        fetch: async (url: string, { method }: { method: string }) => {
          asked.push(`${method} ${url}`)
          const given = answer(url)
          if (given instanceof Error) throw given
          return { status: given.status, ok: given.status < 300, text: async () => given.text }
        },
      })
    },
  })
  const { document } = page.window
  const el = (id: string) => document.getElementById(id) as HTMLButtonElement
  return { asked, images, document, el }
}
const joined = () => ({ status: 200, text: JSON.stringify({ words, slides }) })
const stream = async (count = 1) => {
  await vi.waitFor(() => expect(Stream.made).toHaveLength(count), { timeout: 5_000 })
  return Stream.made.at(-1)!
}

it('the page has a strict policy, names no other site and holds no text of the show', () => {
  const inline = (tag: string) => new RegExp(`<${tag}>([^]*?)</${tag}>`).exec(PAGE)![1]!
  for (const [tag, rule] of [
    ['script', 'script-src'],
    ['style', 'style-src'],
  ] as const) {
    const hash = createHash('sha256').update(inline(tag)).digest('base64')
    expect(PAGE_CSP).toContain(`${rule} 'sha256-${hash}'`)
  }
  expect(PAGE_CSP).toContain("default-src 'none'")
  expect(PAGE_CSP).not.toMatch(/unsafe|\*|https?:/)
  expect(PAGE).not.toMatch(/https?:|\/\/\w|innerHTML|\son\w+=/)
  const { document } = open(() => new Error('no network'))
  document.querySelectorAll('script, style, title').forEach((one) => one.remove())
  expect(document.documentElement.textContent!.replace(/[\s…]/g, '')).toBe('')
})

it('the page shows notes as text, never as markup', async () => {
  const { asked, document, el } = open(joined)
  const show = await stream()
  expect(show.url).toBe('/token/events')
  expect(el('next').disabled).toBe(true)
  const notes = '<img src=x onerror="alert(1)"><script>alert(2)</script>\nline'
  const state = { slide: '<b>1</b>', notes, elapsed: '0:01', clock: '10:00', black: true }
  show.onmessage!({ data: JSON.stringify(state) })
  expect(el('notes').textContent).toBe(notes)
  expect(el('slide').textContent).toBe('<b>1</b>')
  expect(document.querySelector('img, b')).toBeNull()
  expect(el('black').getAttribute('aria-pressed')).toBe('true')
  expect([document.documentElement.lang, document.documentElement.dir]).toEqual(['ar', 'rtl'])
  for (const id of ['next', 'back', 'black']) el(id).click()
  expect(asked).toEqual([
    'POST /token/join',
    'POST /token/next',
    'POST /token/back',
    'POST /token/black',
  ])
})

it('the page asks for one picture at a time, the slide on show first', async () => {
  const { images, document, el } = open(joined)
  const show = await stream()
  show.onmessage!({ data: JSON.stringify({ index: 0 }) })
  const asked = () => images.map((img) => img.getAttribute('src')!.split('/').at(-1)).join()
  const arrives = () => images.at(-1)!.dispatchEvent(new page!.window.Event('load'))
  expect(asked()).toBe('0')
  expect(images[0]!.parentElement!.id).toBe('picture')
  expect(el('picture').style.getPropertyValue('--ratio')).toBe('2')

  el('slides').click()
  const rows = [...document.querySelectorAll<HTMLButtonElement>('#list button')]
  expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
    'Slide 1 of 3',
    'Slide 2 of 3',
    'Slide 3 of 3',
  ])
  expect(rows.map((row) => row.className)).toEqual(['', 'off', ''])
  expect(rows[0]!.getAttribute('aria-current')).toBe('true')
  Seen.see([rows[2]!])
  expect(asked(), 'the first is still on its way').toBe('0')
  arrives()
  expect(asked(), 'the next slide is drawn ahead').toBe('0,1')
  arrives()
  expect(asked(), 'then the rows in view').toBe('0,1,2')
  expect(images[2]!.parentElement).toBe(rows[2])
  Seen.see([rows[0]!, rows[1]!])
  show.onmessage!({ data: JSON.stringify({ index: 2 }) })
  arrives()
  expect(asked(), 'a new slide comes before the rows').toBe('0,1,2,2')
  expect(rows[2]!.getAttribute('aria-current')).toBe('true')
  arrives()
  arrives()
  arrives()
  expect(asked()).toBe('0,1,2,2,0,1')
})

it('a picture nobody waits for any more is not asked for', async () => {
  const { images, document, el } = open(joined)
  let show = await stream()
  const asked = () => images.map((img) => img.getAttribute('src')!.split('/').at(-1)).join()
  const loads = (img = images.at(-1)!) => img.dispatchEvent(new page!.window.Event('load'))
  show.onmessage!({ data: JSON.stringify({ index: 2 }) })
  el('slides').click()
  let rows = [...document.querySelectorAll('#list button')]
  Seen.see(rows)
  Seen.see([rows[0]!], false)
  loads()
  expect(asked(), 'the first row left the view').toBe('2,1')
  el('slides').click()
  loads()
  expect(asked(), 'the list is closed').toBe('2,1')

  // a slide added during the show has no picture, and the page goes on
  show.onmessage!({ data: JSON.stringify({ index: 3, notes: 'New' }) })
  expect(asked()).toBe('2,1')
  expect(el('notes').textContent).toBe('New')
  expect(el('picture').hidden).toBe(true)

  // a picture that never came does not hold up those of a new connection, and coming late
  // starts no second one beside it
  show.onmessage!({ data: JSON.stringify({ index: 0 }) })
  const late = images.at(-1)!
  document.dispatchEvent(new page!.window.Event('visibilitychange'))
  show = await stream(2)
  show.onmessage!({ data: JSON.stringify({ index: 0 }) })
  expect(asked()).toBe('2,1,0,0')
  loads(late)
  expect(asked()).toBe('2,1,0,0')

  // a new code: the old token must not count as a wrong one again and again
  el('slides').click()
  rows = [...document.querySelectorAll('#list button')]
  Seen.see([rows[1]!])
  show.end!()
  loads()
  Seen.see([rows[2]!])
  expect(asked()).toBe('2,1,0,0')
})

it('a slide chosen in the list, and a finger on the picture, reach the show', async () => {
  const { asked, el } = open(joined)
  const show = await stream()
  show.onmessage!({ data: JSON.stringify({ index: 0 }) })
  el('slides').click()
  expect(el('stage').hidden).toBe(true)
  ;(el('list').children[2] as HTMLButtonElement).click()
  expect(el('list').hidden).toBe(true)
  expect(asked.at(-1)).toBe('POST /token/go/2')

  const at = el('picture')
  at.setPointerCapture = () => {}
  at.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 100 }) as DOMRect
  const touch = (type: string, clientX = 0, clientY = 0) => {
    const event = new page!.window.MouseEvent(type, { clientX, clientY })
    at.dispatchEvent(Object.assign(event, { pointerId: 1 }))
  }
  asked.length = 0
  touch('pointermove', 50, 50)
  expect(asked, 'nothing before the finger is down').toEqual([])
  touch('pointerdown', 110, 45)
  touch('pointermove', 120, 45)
  touch('pointermove', 999, -5)
  touch('pointerup')
  await vi.waitFor(() => expect(asked.at(-1)).toBe('POST /token/point'))
  // while the first is on its way only the last place counts
  expect(asked).toEqual(['POST /token/point/500/250', 'POST /token/point'])

  asked.length = 0
  touch('pointerdown', 110, 45)
  show.end!()
  touch('pointermove', 50, 50)
  touch('pointerup')
  await Promise.resolve()
  expect(asked, 'after the end').toEqual(['POST /token/point/500/250'])
})

it('the page says when it is lost, taken or over', async () => {
  let answer: () => { status: number; text: string } | Error = joined
  const { document, el } = open(() => answer())
  const status = () => el('status').textContent
  let show = await stream()
  show.onmessage!({ data: '{}' })
  expect(status()).toBe('')
  expect(el('next').disabled).toBe(false)

  answer = () => new Error('no network')
  show.onerror!()
  expect(status()).toBe('Lost')
  expect(el('next').disabled).toBe(true)
  answer = joined
  show = await stream(2)
  show.onmessage!({ data: '{}' })
  expect(status()).toBe('')

  // a command that does not arrive is not lost in silence
  answer = () => new Error('no network')
  el('next').click()
  await vi.waitFor(() => expect(status()).toBe('Lost'))
  answer = joined
  show = await stream(3)
  show.onmessage!({ data: JSON.stringify({ notes: 'Long' }) })
  el('notes').scrollTop = 40

  // back from sleep: a new connection, without waiting for the old one to fail, and no command
  // against the old slide meanwhile
  document.dispatchEvent(new page!.window.Event('visibilitychange'))
  expect(el('next').disabled).toBe(true)
  show = await stream(4)
  expect(Stream.made[2]!.readyState).toBe(2)
  show.onmessage!({ data: JSON.stringify({ notes: 'Long' }) })
  expect(el('notes').scrollTop, 'the same notes keep their place').toBe(40)
  show.onmessage!({ data: JSON.stringify({ notes: 'Other' }) })
  expect(el('notes').scrollTop).toBe(0)

  show.end!()
  expect(status()).toBe('Ended')
  document.dispatchEvent(new page!.window.Event('visibilitychange'))
  expect(status()).toBe('Ended')

  page!.window.close()
  const other = open(() => ({ status: 409, text: 'Taken' }))
  await vi.waitFor(() => expect(other.el('status').textContent).toBe('Taken'))
  expect(Stream.made).toHaveLength(4)
})
