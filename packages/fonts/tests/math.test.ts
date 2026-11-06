// SPDX-License-Identifier: Apache-2.0
// docs/spec/fonts.md, The math font: Slides, Design and Sheets equation pictures carry the
// math font only when the page drew in it.
import { afterEach, expect, it, vi } from 'vitest'
import { MATH_FAMILY } from '../src/hosted'
import { mathPictureCss, resetMathPictureCss } from '../src/math'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  resetMathPictureCss()
})

/** a page whose document.fonts holds the math face with this status */
function page(status: FontFaceLoadStatus | null) {
  const faces = status ? [{ family: `"${MATH_FAMILY}"`, status }] : []
  vi.stubGlobal('document', {
    baseURI: 'https://gladoffice.com/editor.html',
    fonts: Object.assign(faces, { ready: Promise.resolve() }),
  })
  const fetch = vi.fn(async (url: string) =>
    url.endsWith('faces.json')
      ? new Response(
          JSON.stringify({ ranges: [], faces: [{ weight: [400, 400], file: 'm.woff2' }] }),
        )
      : new Response(new Uint8Array([119, 79, 70, 50])),
  )
  vi.stubGlobal('fetch', fetch)
  vi.stubEnv('GLADOFFICE_FONTS_URL', 'https://font0.gladoffice.com/')
  return fetch
}

it('an equation picture carries the math font only after the page drew in it', async () => {
  // Cambria Math drew: the math face was declared but never loaded
  page('unloaded')
  expect(await mathPictureCss()).toBe('')
  let fetch = page(null)
  expect(await mathPictureCss()).toBe('')
  expect(fetch).not.toHaveBeenCalled()

  fetch = page('loaded')
  const css = await mathPictureCss()
  expect(css).toBe(
    `@font-face{font-family:"${MATH_FAMILY}";src:url(data:font/woff2;base64,d09GMg==) format("woff2")}`,
  )
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    'https://font0.gladoffice.com/stixtwomath/faces.json',
    'https://font0.gladoffice.com/stixtwomath/m.woff2',
  ])
  // fetched once per page
  expect(await mathPictureCss()).toBe(css)
  expect(fetch).toHaveBeenCalledTimes(2)
})
