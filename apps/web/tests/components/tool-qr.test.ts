// SPDX-License-Identifier: Apache-2.0
// The QR code tool (docs/spec/tools.md, QR code).
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/** what the reader finds in the next pictures; an error is thrown */
const found = vi.hoisted(() => ({ value: [] as (string[] | Error)[] }))
const saved = vi.hoisted(() => vi.fn(async () => {}))
const picked = vi.hoisted(() => vi.fn<() => Promise<File[]>>())
vi.mock('../../src/tools/qr/picture', () => ({
  pngOf: async () => new Blob(['png'], { type: 'image/png' }),
  pictureOf: async (file: File) => {
    if (file.name === 'broken.png') throw new Error('broken')
    return file
  },
  pixelsOf: () => ({}),
  loadReader: async () => async () => {
    const next = found.value.shift() ?? []
    if (next instanceof Error) throw next
    return next
  },
}))
vi.mock('@gladoffice/platform/browser', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform/browser')>()),
  downloadFile: saved,
  inputFiles: picked,
}))

import { forgetKept } from '../../src/tools/kept.svelte'
import Tool from '../../src/tools/qr/Tool.svelte'

let component: ReturnType<typeof mount> | undefined
let stopped = 0
let hidden = false
const ask = vi.fn<(asked: MediaStreamConstraints) => Promise<MediaStream>>()

beforeEach(() => {
  forgetKept()
  found.value = []
  stopped = 0
  hidden = false
  saved.mockClear()
  ask.mockReset()
  ask.mockImplementation(async () => {
    const track = {
      stop: () => stopped++,
      addEventListener: () => {},
      getSettings: () => ({ deviceId: 'back' }),
    }
    return { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream
  })
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: ask,
      enumerateDevices: async () => [
        { kind: 'videoinput', deviceId: 'back', label: 'Back' },
        { kind: 'videoinput', deviceId: 'front', label: 'Front' },
        { kind: 'audioinput', deviceId: 'mic', label: 'Microphone' },
      ],
    },
  })
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  for (const [name, value] of Object.entries({ videoWidth: 640, videoHeight: 480 }))
    Object.defineProperty(HTMLVideoElement.prototype, name, { configurable: true, value })
  location.hash = '#/tools/qr'
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

function show(hash = '#/tools/qr') {
  location.hash = hash
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(Tool, { target })
  flushSync()
  return { target, page: within(target) }
}
const type = (input: HTMLElement, value: string) => {
  fireEvent.input(input, { target: { value } })
  flushSync()
}
const press = (element: HTMLElement) => {
  fireEvent.click(element)
  flushSync()
}
const code = (target: HTMLElement) => target.querySelector('[data-qr-code] path')?.getAttribute('d')
const picture = (name = 'code.png') => new File(['x'], name, { type: 'image/png' })
function paste(file: File) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.assign(event, { clipboardData: { files: [file] } })
  window.dispatchEvent(event)
  flushSync()
}

it('draws the code as the text is typed, and saves it', async () => {
  const { target, page } = show()
  const save = page.getByRole<HTMLButtonElement>('button', { name: 'Save SVG' })
  expect(save.disabled).toBe(true)
  expect(code(target)).toBeUndefined()
  type(page.getByLabelText('Type or paste it here'), 'https://example.com')
  const first = code(target)
  expect(first).toBeTruthy()
  type(page.getByLabelText('Type or paste it here'), 'https://example.com/a')
  expect(code(target)).not.toBe(first)
  press(save)
  press(page.getByRole('button', { name: 'Save PNG' }))
  await vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(2))
  expect(saved.mock.calls).toMatchObject([
    [{ name: 'qr-code.svg', mimeType: 'image/svg+xml' }],
    [{ name: 'qr-code.png', mimeType: 'image/png' }],
  ])
})

it('says so when the text is too long', () => {
  const { target, page } = show()
  type(page.getByLabelText('Type or paste it here'), 'x'.repeat(2400))
  expect(code(target)).toBeUndefined()
  expect(page.getByRole('alert').textContent).toMatch(/too long/)
})

it('a Wi-Fi code waits for its password unless the network is open', () => {
  const { target, page } = show()
  press(page.getByRole('radio', { name: 'Wi-Fi' }))
  type(page.getByLabelText('Network name'), 'Home')
  expect(code(target)).toBeUndefined()
  type(page.getByLabelText('Password'), 'secret')
  const shown = code(target)
  expect(shown).toBeTruthy()
  press(page.getByRole('checkbox', { name: 'Hidden network' }))
  expect(code(target)).not.toBe(shown)
})

it('what was typed stays while a code is read', () => {
  const { target, page } = show()
  press(page.getByRole('radio', { name: 'Contact' }))
  type(page.getByLabelText('First name'), 'Ana')
  const shown = code(target)
  press(page.getByRole('tab', { name: 'Read' }))
  expect(location.hash).toBe('#/tools/qr?do=read')
  press(page.getByRole('tab', { name: 'Make' }))
  expect(location.hash).toBe('#/tools/qr')
  expect(code(target)).toBe(shown)
})

it('a web address is a link to press, with its host; nothing is opened', async () => {
  const open = vi.spyOn(window, 'open')
  const { target, page } = show('#/tools/qr?do=read')
  picked.mockResolvedValueOnce([picture()])
  found.value = [['https://bank.example@evil.test/a']]
  press(page.getByRole('button', { name: 'Choose picture' }))
  const link = await vi.waitFor(() => page.getByRole<HTMLAnchorElement>('link'))
  expect(link.getAttribute('href')).toBe('https://bank.example@evil.test/a')
  expect([link.target, link.rel]).toEqual(['_blank', 'noopener noreferrer'])
  expect(target.querySelector('.host')?.textContent).toBe('evil.test')
  expect(open).not.toHaveBeenCalled()
  expect(ask).not.toHaveBeenCalled()
})

it('Wi-Fi and contact codes show their fields, not their text; every code of a picture shows', async () => {
  const { target, page } = show('#/tools/qr?do=read')
  found.value = [
    ['WIFI:T:WPA;S:Home;P:secret;;', 'MECARD:N:Sato,Yuki;TEL:0312;;', 'javascript:alert(1)'],
  ]
  paste(picture())
  await vi.waitFor(() => expect(target.querySelectorAll('[data-qr-found]')).toHaveLength(3))
  const fields = [...target.querySelectorAll('dd')].map((dd) => dd.textContent!.trim())
  expect(fields).toEqual(['Home', 'secret', 'WPA, WPA2 or WPA3', 'Yuki Sato', '0312'])
  expect(target.textContent).not.toMatch(/WIFI:|MECARD:/)
  expect(page.queryByRole('link')).toBeNull()
})

it.each([
  ['a picture without a code', picture(), [[]], 'noCode'],
  ['a file that is no picture', picture('broken.png'), [], 'notPicture'],
  ['a reader that does not load', picture(), [new Error('offline')], 'notRead'],
] as const)('says what is wrong with %s', async (_, file, answers, problem) => {
  const { target } = show('#/tools/qr?do=read')
  found.value = [...answers] as (string[] | Error)[]
  paste(file)
  await vi.waitFor(() =>
    expect(target.querySelector('[data-qr-problem]')?.getAttribute('data-qr-problem')).toBe(
      problem,
    ),
  )
})

const cameraOn = async (target: HTMLElement) =>
  vi.waitFor(() => {
    const video = target.querySelector('[data-qr-camera]')
    expect(video).toBeTruthy()
    return video!
  })

it('the camera is asked for only after the press, looks until it reads a code, then stops', async () => {
  const { target, page } = show('#/tools/qr?do=read')
  expect(ask).not.toHaveBeenCalled()
  found.value = [[], [], ['hello']]
  press(page.getByRole('button', { name: 'Use camera' }))
  await vi.waitFor(() => expect(target.querySelector('[data-qr-found]')).toBeTruthy())
  expect(ask).toHaveBeenCalledOnce()
  expect(ask.mock.calls[0]![0]).toMatchObject({ video: { facingMode: 'environment' } })
  expect(ask.mock.calls[0]![0].audio).toBeUndefined()
  expect(stopped).toBe(1)
  expect(target.querySelector('[data-qr-camera]')).toBeNull()
})

it('another camera can be chosen', async () => {
  const { target, page } = show('#/tools/qr?do=read')
  press(page.getByRole('button', { name: 'Use camera' }))
  await cameraOn(target)
  press(await vi.waitFor(() => page.getByRole('combobox', { name: 'Camera' })))
  press(await vi.waitFor(() => within(document.body).getByRole('option', { name: 'Front' })))
  await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2))
  expect(ask.mock.calls[1]![0]).toMatchObject({ video: { deviceId: { exact: 'front' } } })
  expect(stopped).toBe(1)
})

it.each([
  [
    'the tab is hidden',
    () => ((hidden = true), fireEvent(document, new Event('visibilitychange'))),
  ],
  [
    'Make is opened',
    (target: HTMLElement) => press(within(target).getByRole('tab', { name: 'Make' })),
  ],
  [
    'the tool is left',
    async () => {
      await unmount(component!)
      component = undefined
    },
  ],
])('the camera stops when %s', async (_, leave) => {
  const { target, page } = show('#/tools/qr?do=read')
  press(page.getByRole('button', { name: 'Use camera' }))
  await cameraOn(target)
  expect(stopped).toBe(0)
  await leave(target)
  await vi.waitFor(() => expect(stopped).toBe(1))
})

it('a camera allowed after the tool was left is let go', async () => {
  const { page } = show('#/tools/qr?do=read')
  let allow = () => {}
  const stream = await ask({})
  ask.mockImplementationOnce(() => new Promise((resolve) => (allow = () => resolve(stream))))
  press(page.getByRole('button', { name: 'Use camera' }))
  await unmount(component!)
  component = undefined
  allow()
  await vi.waitFor(() => expect(stopped).toBe(1))
})

it.each([
  ['refused', new DOMException('no', 'NotAllowedError'), /not allowed/],
  ['missing', new DOMException('none', 'NotFoundError'), /No camera was found/],
])('says so when the camera is %s', async (_, error, words) => {
  const { page } = show('#/tools/qr?do=read')
  ask.mockRejectedValueOnce(error)
  press(page.getByRole('button', { name: 'Use camera' }))
  await vi.waitFor(() => page.getByText(words))
})
