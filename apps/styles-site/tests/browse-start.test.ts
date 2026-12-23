// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Home's browser before its script runs (docs/spec/styles-site.md, Browsing the styles).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import Browse from '../src/components/Browse.svelte'

const links = { preview: '', use: '', style: '', calendarPage: '' }
const strings = new Proxy({}, { get: () => 'text' })
let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  vi.unstubAllGlobals()
})

it('the filters take no input until the browser runs', () => {
  vi.stubGlobal('fetch', () => new Promise(() => {}))
  history.replaceState(null, '', '/styles/')
  component = mount(Browse, {
    target: document.body,
    props: {
      lang: 'en',
      defs: { families: [], era: [], regions: [], uses: [], axes: [] },
      index: '',
      search: '',
      synonyms: '',
      pictureSites: [],
      subPage: '',
      page: 1,
      tally: {},
      occasionStrings: strings as never,
      occasionLinks: links,
      strings: strings as never,
    },
  })
  const parts = () =>
    ['.browse-toggle', '.browse-panel'].map(
      (part) => document.querySelector<HTMLElement>(part)!.inert,
    )
  // as the server draws it: the mount effects have not run
  expect(parts()).toEqual([true, true])
  flushSync()
  expect(parts()).toEqual([false, false])
})
