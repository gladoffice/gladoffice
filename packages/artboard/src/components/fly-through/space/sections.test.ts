// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, waitFor, within } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { setLang } from '../../../i18n'
import { model3dHost } from '../../../model3d/host'
import { OBJECT_SIZE } from '../../../fly-through/space/motion'
import { findPlace } from '../../../fly-through/space/places'
import { editor } from '../../../store/editorStore.svelte'
import type { SpaceFlyThrough } from '../../../types-fly-through'
import { createDocument } from '../../../utils/factory'
import Panel from './Panel.svelte'

const space = () => editor.doc.flyThrough as SpaceFlyThrough
const start = { at: [10, 20, 30], turn: [0, 25, 0], scale: 2 } as const

beforeEach(() => {
  const doc = createDocument({ width: 1920, height: 1080 })
  const first = doc.pages[0]!
  doc.pages = ['a', 'b'].map((id) => ({ ...first, id, elements: [] }))
  doc.flyThrough = {
    kind: 'space',
    stops: {
      b: { duration: 2400, view: { eye: [400, 1700, -600], target: [400, 500, -600] } },
    },
  }
  editor.loadDoc(doc)
})

afterEach(async () => {
  model3dHost.pickLibraryModel = undefined
  await setLang('en')
})

function panel(stop = 'b') {
  return render(Panel, { props: { target: {}, stop } })
}

async function enter(input: HTMLElement, value: string) {
  await fireEvent.input(input, { target: { value } })
  await fireEvent.blur(input)
}

it('Add Earth puts an Earth in view of the current stop, one undo step', async () => {
  const { getByRole, queryByRole } = panel()
  const add = getByRole('button', { name: 'Add Earth' }) as HTMLButtonElement
  const past = editor.past.length
  await fireEvent.click(add)
  expect(getByRole('button', { name: 'Earth' })).toBeTruthy()
  expect(space().objects).toEqual([
    { id: expect.any(String), body: 'earth', pose: { at: [400, 500, -600], scale: 1 } },
  ])
  expect(add.disabled).toBe(true)
  expect(editor.past.length).toBe(past + 1)

  flushSync(() => editor.undo())
  expect(queryByRole('button', { name: 'Earth' })).toBeNull()
  expect(add.disabled).toBe(false)
})

it("an object's pose and motion here write this stop's entry; Same as previous removes it", async () => {
  const doc = editor.doc
  editor.loadDoc({
    ...doc,
    flyThrough: {
      ...space(),
      objects: [
        { id: 'moon', body: 'moon', pose: { at: [...start.at], turn: [...start.turn], scale: 2 } },
      ],
    },
  })
  const view = panel()
  const objects = within(view.getByRole('region', { name: 'Objects' }))
  await fireEvent.click(objects.getByRole('button', { name: 'Moon' }))
  const x = objects.getByRole<HTMLInputElement>('textbox', { name: 'X' })
  const reset = objects.getByRole<HTMLButtonElement>('button', { name: 'Same as previous' })
  const past = editor.past.length
  expect(x.value).toBe('10')
  expect(reset.disabled).toBe(true)

  await enter(x, '120')
  await fireEvent.click(objects.getByRole('button', { name: 'Spin 360' }))
  expect(space().objects![0]).toMatchObject({
    pose: start,
    poses: { b: { ...start, at: [120, 20, 30], motion: 'spin' } },
  })
  expect(objects.getByRole('button', { name: 'Spin 360' }).getAttribute('aria-pressed')).toBe(
    'true',
  )
  expect(editor.past.length).toBe(past + 2)

  await fireEvent.click(reset)
  expect(space().objects![0]!.poses?.b).toBeUndefined()
  expect(x.value).toBe('10')
  expect(reset.disabled).toBe(true)
  expect(editor.past.length).toBe(past + 3)

  await view.rerender({ stop: 'a' })
  await enter(x, '60')
  await enter(objects.getByRole('textbox', { name: 'Spin' }), '400')
  expect(space().objects![0]).toMatchObject({ pose: { ...start, at: [60, 20, 30] }, spin: 360 })
  expect(space().objects![0]!.poses?.a).toBeUndefined()
  expect(editor.past.length).toBe(past + 5)

  await fireEvent.click(objects.getByRole('button', { name: 'Remove' }))
  expect(objects.queryByRole('button', { name: 'Moon' })).toBeNull()
  expect(space().objects).toEqual([])
  expect(editor.past.length).toBe(past + 6)
})

it('the model library puts the picked GLB in view and the Sun sits behind the target', async () => {
  const bytes = readFileSync(
    resolve(
      import.meta.dirname,
      '../../../../../../e2e/fixtures/conversion-matrix/viewers/cube.glb',
    ),
  )
  model3dHost.pickLibraryModel = async () => ({ name: 'Cube.glb', bytes: new Uint8Array(bytes) })
  const { getByRole, findByRole } = panel()
  const past = editor.past.length
  await fireEvent.click(getByRole('button', { name: 'Add from the model library' }))
  await findByRole('button', { name: 'Cube' }, { timeout: 15_000 })
  await fireEvent.click(getByRole('button', { name: 'Add Sun' }))
  const [model, sun] = space().objects!
  expect(model).toMatchObject({
    name: 'Cube',
    src: `data:model/gltf-binary;base64,${bytes.toString('base64')}`,
    bounds: { center: [0.5, 0.5, 0.5], radius: Math.sqrt(3) / 2 },
    pose: { at: [400, 500, -600], scale: 1 },
  })
  expect(sun).toMatchObject({ body: 'sun', pose: { at: [400, -19500, -600], scale: 3 } })
  expect(sun!.id).not.toBe(model!.id)
  expect(editor.past.length).toBe(past + 2)
})

it('the sky, stars, fog and clouds write the environment and keep its other fields', async () => {
  const preserved = { theme: 'night', light: { intensity: 0.4 } }
  editor.loadDoc({
    ...editor.doc,
    flyThrough: { ...space(), environment: { ...preserved, sky: 'aurora' } },
  })
  const { getByRole, getByLabelText } = panel()
  const sky = getByRole('combobox', { name: 'Sky' }) as HTMLSelectElement
  const stars = getByRole('slider', { name: 'Stars' })
  const fog = getByRole('checkbox', { name: 'Fog' }) as HTMLInputElement
  const clouds = getByRole('combobox', { name: 'Clouds' })
  const past = editor.past.length
  expect(sky.selectedOptions[0]!.text).toBe('aurora')
  await fireEvent.change(stars, { target: { value: '0.6' } })
  expect(space().environment?.sky).toBe('aurora')
  await fireEvent.change(sky, { target: { value: 'space' } })
  await fireEvent.click(fog)
  expect(space().environment?.fog).toEqual({ near: 2000, far: 20000 })
  await fireEvent.change(getByLabelText('Fog colour'), { target: { value: '#123456' } })
  await fireEvent.change(clouds, { target: { value: 'particles' } })
  expect(space().environment).toEqual({
    ...preserved,
    sky: 'space',
    stars: 0.6,
    fog: { near: 2000, far: 20000, color: '#123456' },
    clouds: [{ kind: 'particles', at: [400, 500, -600], spread: [8000, 1500, 8000] }],
  })
  expect(editor.past.length).toBe(past + 5)

  await fireEvent.change(clouds, { target: { value: '' } })
  expect(space().environment?.clouds).toBeUndefined()
  await fireEvent.click(fog)
  expect(fog.checked).toBe(false)
  expect(space().environment?.fog).toBeFalsy()
  expect(editor.past.length).toBe(past + 7)
})

it.each([
  ['zh', '维也纳'],
  ['ru', 'Вена'],
  ['ar', 'فيينا'],
])(
  'in %s the picker finds a city by its local name, shows it so, and the document keeps the English name',
  async (lang, local) => {
    const { getByRole, container } = panel()
    await fireEvent.click(getByRole('button', { name: 'Add Earth' }))
    await setLang(lang)
    const search = within(container).getByRole<HTMLInputElement>('searchbox')
    const before = JSON.stringify(editor.doc)

    await fireEvent.input(search, { target: { value: local } })
    const shown = new RegExp(`^${local} · `)
    await waitFor(() => expect(getByRole('button', { name: shown })).toBeTruthy())
    expect(JSON.stringify(editor.doc)).toBe(before)

    await fireEvent.click(getByRole('button', { name: shown }))
    expect(space().stops?.b?.globe).toMatchObject({ name: 'Vienna', lat: 48.21, lon: 16.37 })
    expect(search.value).toBe(local)

    // the English name still finds the city, listed by its local name
    await fireEvent.input(search, { target: { value: 'vienna' } })
    expect(getByRole('button', { name: shown })).toBeTruthy()
    expect(space().stops?.b?.globe?.name).toBe('Vienna')
  },
)

it("picking a city writes the stop's globe", async () => {
  const { getByRole, queryByRole } = panel()
  expect(queryByRole('region', { name: 'Globe stop' })).toBeNull()
  await fireEvent.click(getByRole('button', { name: 'Add Earth' }))
  const globe = within(getByRole('region', { name: 'Globe stop' }))
  const search = globe.getByRole<HTMLInputElement>('searchbox', { name: 'Search a city' })
  const past = editor.past.length
  await fireEvent.input(search, { target: { value: 'paris' } })
  await fireEvent.click(globe.getByRole('button', { name: 'Paris · City' }))
  expect(space().stops?.b).toMatchObject({
    duration: 2400,
    globe: { lat: 48.86, lon: 2.35, name: 'Paris' },
  })
  expect(search.value).toBe('Paris')
  expect(globe.getByRole<HTMLInputElement>('textbox', { name: 'Latitude' }).value).toBe('48.86')
  expect(editor.past.length).toBe(past + 1)

  await enter(globe.getByRole('textbox', { name: 'Altitude' }), '700')
  expect(space().stops?.b?.globe).toEqual({ lat: 48.86, lon: 2.35, name: 'Paris', alt: 700 })
  await fireEvent.click(globe.getByRole('button', { name: 'Not over the globe' }))
  expect(space().stops?.b?.globe).toBeUndefined()
  expect(search.value).toBe('')
  expect(editor.past.length).toBe(past + 3)
})

it('picking a country fills lat, lon and alt and the result shows its type', async () => {
  const { getByRole } = panel()
  await fireEvent.click(getByRole('button', { name: 'Add Earth' }))
  const globe = within(getByRole('region', { name: 'Globe stop' }))
  const search = globe.getByRole<HTMLInputElement>('searchbox', { name: 'Search a city' })
  await fireEvent.input(search, { target: { value: 'fran' } })
  await waitFor(() => globe.getByRole('button', { name: 'France · Country or region' }))
  await fireEvent.input(search, { target: { value: 'europe' } })
  expect(globe.getByRole('button', { name: 'Europe · Continent' })).toBeTruthy()
  await fireEvent.input(search, { target: { value: 'pacific' } })
  expect(globe.getByRole('button', { name: 'Pacific Ocean · Ocean' })).toBeTruthy()

  await fireEvent.input(search, { target: { value: 'france' } })
  await fireEvent.click(globe.getByRole('button', { name: 'France · Country or region' }))
  const france = findPlace('France')!
  const earth = space().objects!.find(({ body }) => body === 'earth')!
  const radius = (OBJECT_SIZE / 2) * (earth.pose.scale ?? 1)
  expect(space().stops?.b?.globe).toEqual({
    lat: france.lat,
    lon: france.lon,
    alt: expect.closeTo(france.alt! * radius, 3),
    name: 'France',
  })
  expect(search.value).toBe('France')
})
