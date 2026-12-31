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
  lost: 'Lost',
  ended: 'Ended',
  taken: 'Taken',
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
  page = new JSDOM(PAGE, {
    url: 'http://192.168.1.20:5000/token',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      Object.assign(window, {
        EventSource: Stream,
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
  return { asked, document, el }
}
const joined = () => ({ status: 200, text: JSON.stringify(words) })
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
