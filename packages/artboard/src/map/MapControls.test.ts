// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The map panel's off-page warning (docs/spec/map-element.md, Box) and its live language.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { GEO } from './fixtures/geo'
import { applyDesignOps } from '../agent/design-ops'
import { createDocument } from '../utils/factory'
import { editor } from '../store/editorStore.svelte'
import type { GroupElement, MapSpec } from '../types'
import MapControls from './MapControls.svelte'
import { setLang } from '../i18n'

const toast = vi.hoisted(() => vi.fn())
vi.mock('../components/overlays.svelte', async (original) => ({
  ...(await original<object>()),
  toast,
}))
vi.mock('../agent/map-context', async (original) => ({
  ...(await original<object>()),
  loadGeo: async () => GEO,
}))

const apps: ReturnType<typeof mount>[] = []
const unmountAll = () => {
  for (const app of apps.splice(0)) void unmount(app)
}
afterEach(() => {
  unmountAll()
  toast.mockClear()
})

async function removeParisFrom(box: { x: number; y: number; width: number }) {
  unmountAll()
  const r = applyDesignOps(
    createDocument({ width: 1920, height: 1080 }),
    [
      { op: 'addMap', page: 0, id: 'm', ...box },
      { op: 'addMapPlace', id: 'm', name: 'Paris' },
      { op: 'addMapPlace', id: 'm', name: 'Lyon', lat: 45.76, lon: 4.84 },
    ],
    { geo: GEO },
  )
  if ('failure' in r) throw new Error(JSON.stringify(r.failure))
  editor.loadDoc(r.doc)
  const el = editor.doc.pages[0]!.elements[0] as GroupElement & { map: MapSpec }
  apps.push(mount(MapControls, { target: document.body, props: { el } }))
  document.querySelector<HTMLElement>('[data-map-controls]')!.click()
  flushSync()
  document.querySelector<HTMLElement>('[data-map-place="Paris"] button')!.click()
  await vi.waitFor(() => {
    const map = editor.doc.pages[0]!.elements[0] as GroupElement & { map: MapSpec }
    expect(map.map.places?.map((p) => p.name)).toEqual(['Lyon'])
  })
}

it('the map panel warns when its change leaves the map off the page', async () => {
  await removeParisFrom({ x: 100, y: -300, width: 1200 })
  expect(toast).toHaveBeenCalledWith('The map reaches off the page; move or resize it')
  toast.mockClear()
  await removeParisFrom({ x: 100, y: 100, width: 1200 })
  // a full-bleed map reaches off the page on purpose
  await removeParisFrom({ x: -240, y: -40, width: 2400 })
  expect(toast).not.toHaveBeenCalled()
})

it("the map panel's vehicles and colours follow a language switch", async () => {
  const r = applyDesignOps(
    createDocument({ width: 1920, height: 1080 }),
    [
      { op: 'addMap', page: 0, id: 'm' },
      { op: 'addMapRoute', id: 'm', from: 'Paris', to: 'Rome', vehicle: 'plane' },
    ],
    { geo: GEO },
  )
  if ('failure' in r) throw new Error(JSON.stringify(r.failure))
  editor.loadDoc(r.doc)
  const el = editor.doc.pages[0]!.elements[0] as GroupElement & { map: MapSpec }
  apps.push(mount(MapControls, { target: document.body, props: { el } }))
  document.querySelector<HTMLElement>('[data-map-controls]')!.click()
  flushSync()
  try {
    await setLang('de')
    flushSync()
    await vi.waitFor(() => {
      expect(document.body.innerHTML).toContain('Flugzeug')
      expect(document.body.innerHTML).toContain('Landfläche')
    })
  } finally {
    await setLang('en')
  }
})

it('the map panel tells an unknown or repeated place in the interface language', async () => {
  const r = applyDesignOps(
    createDocument({ width: 1920, height: 1080 }),
    [
      { op: 'addMap', page: 0, id: 'm' },
      { op: 'addMapPlace', id: 'm', name: 'Paris' },
    ],
    { geo: GEO },
  )
  if ('failure' in r) throw new Error(JSON.stringify(r.failure))
  editor.loadDoc(r.doc)
  const el = editor.doc.pages[0]!.elements[0] as GroupElement & { map: MapSpec }
  apps.push(mount(MapControls, { target: document.body, props: { el } }))
  document.querySelector<HTMLElement>('[data-map-controls]')!.click()
  flushSync()
  const add = async (name: string, selector = '[data-map-place-input]') => {
    toast.mockClear()
    const input = document.querySelector<HTMLInputElement>(selector)!
    input.value = name
    input.dispatchEvent(new Event('input'))
    input.form!.requestSubmit()
    await vi.waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
    return toast.mock.calls[0]![0] as string
  }
  expect(await add('Atlantis')).toBe('No city or country called Atlantis in the map data')
  expect(await add('paris')).toBe('The map already has Paris')
  expect(await add('Atlantis', '[data-map-highlight-input]')).toBe(
    'No city or country called Atlantis in the map data',
  )
  expect(await add('Atlantis', '[data-map-camera-input]')).toBe(
    'No city or country called Atlantis in the map data',
  )
})
