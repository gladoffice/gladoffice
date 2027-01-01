// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// The page /open (docs/spec/open-api.md, 2 and 4).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { allowedOrigin, shownName } from '../src/open-api/page/names'
import { openPage } from '../src/open-api/page/page'
import { en } from '../src/open-api/locales/en'
import { SITE, browserParts, button, heading, sendingSite } from './sending-site'

let site: ReturnType<typeof sendingSite>
let browser: ReturnType<typeof browserParts>
let opened: string[]

/** the page at `address`, with the site as its opener or none */
function page(address: string, { opener = site.opener as unknown, downloads = false } = {}) {
  vi.stubGlobal('__OPEN_DOWNLOADS__', downloads)
  history.replaceState(null, '', address)
  Object.defineProperty(window, 'opener', { configurable: true, value: opener })
  openPage({ en })
}
const deck = (name = 'deck.pptx') => ({ type: 'open', name, file: new ArrayBuffer(3) })
const text = () => document.body.textContent

beforeEach(() => {
  vi.useFakeTimers()
  document.body.replaceChildren()
  site = sendingSite()
  browser = browserParts()
  opened = []
  vi.stubGlobal('open', (address: string) => void opened.push(address))
  vi.stubGlobal('close', vi.fn())
})
afterEach(() => {
  browser.closeChannels()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('without a site that opened it the page says so and sends nothing', () => {
  page(`/open#from=${SITE}`, { opener: null })
  expect(heading()).toBe(en.openIdle)
  document.body.replaceChildren()
  page('/open')
  expect(heading()).toBe(en.openIdle)
  expect(site.heard).toEqual([])
})

it('it tells only the named origin that it is ready, and names the site and the file before anything opens', () => {
  page(`/open#from=${encodeURIComponent(SITE)}`)
  expect(site.heard).toEqual([{ message: { type: 'ready', version: 1 }, target: SITE }])
  expect(heading()).toBe('Waiting for the file from files.example.com…')
  site.say(deck())
  expect(heading()).toBe('files.example.com wants to open deck.pptx in GladOffice')
  expect(text()).toContain('goes back to files.example.com')
  expect(opened).toEqual([])
})

it('a message from another window, another origin or a second file changes nothing', () => {
  page(`/open#from=${SITE}`)
  site.say(deck(), { source: window })
  site.say(deck(), { origin: 'https://evil.example' })
  site.say(null)
  site.say({ type: 'open', name: 'deck.pptx', file: 'no file' })
  site.say({ type: 'saved', id: 'x' })
  expect(heading()).toContain('Waiting')
  site.say(deck())
  site.say(deck('other.pptx'))
  expect(heading()).toContain('deck.pptx')
})

it('only https origins and this machine may send', () => {
  expect(allowedOrigin('https://a.example/x')).toBe('https://a.example')
  expect(allowedOrigin('http://localhost:5173')).toBe('http://localhost:5173')
  expect(allowedOrigin('http://127.0.0.1:80')).toBe('http://127.0.0.1')
  // a name in another script is read as the browser writes it
  expect(allowedOrigin('https://\u0430pple.example')).toBe('https://xn--pple-43d.example')
  for (const no of [
    'http://a.example',
    'http://localhost.a.example',
    'null',
    '*',
    'data:,x',
    '',
    null,
  ])
    expect(allowedOrigin(no), String(no)).toBeUndefined()
})

it('Open can be pressed only after a moment, and Cancel tells the site', () => {
  page(`/open#from=${SITE}`)
  site.say(deck())
  button('Open')!.click()
  expect(opened).toEqual([])
  vi.advanceTimersByTime(1000)
  button('Open')!.click()
  expect(opened).toEqual([expect.stringMatching(/^\.\/#\/sent\/[\da-f-]{36}$/)])
  expect(heading()).toBe(en.openKeep)

  document.body.replaceChildren()
  site = sendingSite()
  page(`/open#from=${SITE}`)
  site.say(deck())
  button('Cancel')!.click()
  expect(site.heard.at(-1)).toEqual({ message: { type: 'cancelled' }, target: SITE })
  expect(heading()).toBe(en.openDone)
  expect(opened).toHaveLength(1)
})

it('Open rests again when the page comes to the front', () => {
  // the site lets the page wait under a window of its own, and closes that in a double click
  page(`/open#from=${SITE}`)
  site.say(deck())
  for (const [target, type] of [
    [window, 'focus'],
    [document, 'visibilitychange'],
  ] as const) {
    vi.advanceTimersByTime(5000)
    expect(button('Open')!.disabled).toBe(false)
    target.dispatchEvent(new Event(type))
    button('Open')!.click()
    vi.advanceTimersByTime(500)
    // and once more: the rest starts over
    target.dispatchEvent(new Event(type))
    vi.advanceTimersByTime(500)
    button('Open')!.click()
    expect(opened, type).toEqual([])
    expect(button('Cancel')!.disabled).toBe(false)
  }
  vi.advanceTimersByTime(300)
  button('Open')!.click()
  expect(opened).toHaveLength(1)
})

it('a file name cannot hide what it is', () => {
  expect(shownName('report\u202Efdp.exe')).toBe('reportfdp.exe')
  expect(shownName('../../a\n\u0000b.docx')).toBe('....ab.docx')
  const long = shownName(`${'x'.repeat(500)}.docx`)
  expect(long).toHaveLength(200)
  expect(long).toMatch(/x\.docx$/)
  expect(shownName('\u200b')).toBe('file')
})

it('with downloads off an address is ignored', () => {
  const fetched = vi.fn()
  vi.stubGlobal('fetch', fetched)
  page('/open?url=https://files.example.com/deck.pptx', { opener: null })
  expect(heading()).toBe(en.openIdle)
  expect(fetched).not.toHaveBeenCalled()
})

it('an address is asked for only after the user agreed, without cookies, and its host is shown', async () => {
  const fetched = vi.fn(async (..._: unknown[]) => new Response('bytes'))
  vi.stubGlobal('fetch', fetched)
  const address = 'https://files.example.com/a/My%20deck.pptx?key=1'
  page(`/open?url=${encodeURIComponent(address)}`, { opener: null, downloads: true })
  expect(heading()).toBe('Download My deck.pptx from files.example.com and open it in GladOffice?')
  vi.advanceTimersByTime(1000)
  expect(fetched).not.toHaveBeenCalled()
  button('Download')!.click()
  expect(String(fetched.mock.calls[0]![0])).toBe(address)
  expect(fetched.mock.calls[0]![1]).toMatchObject({
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  })
  await vi.waitFor(() => expect(heading()).toBe('My deck.pptx is downloaded'))
  await vi.advanceTimersByTimeAsync(1000)
  button('Open')!.click()
  expect(opened).toHaveLength(1)

  document.body.replaceChildren()
  fetched.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  page(`/open?url=${encodeURIComponent(address)}`, { opener: null, downloads: true })
  vi.advanceTimersByTime(1000)
  button('Download')!.click()
  await vi.waitFor(() => expect(heading()).toContain('could not be downloaded'))
})

it('an address with a password, or not https, is refused', () => {
  for (const address of [
    'https://me:secret@files.example.com/a.pptx',
    'http://files.example.com/a.pptx',
    'file:///etc/passwd',
    'a.pptx',
  ]) {
    document.body.replaceChildren()
    page(`/open?url=${encodeURIComponent(address)}`, { opener: null, downloads: true })
    expect(heading(), address).toBe(en.openIdle)
  }
})
