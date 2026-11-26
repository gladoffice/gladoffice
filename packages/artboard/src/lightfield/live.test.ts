// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Where a light field plays live outside a video (docs/spec/editors/design-objects.md, Light
// fields): the show and the page preview; its picture elsewhere. The player is a fake.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { embedLiveContext } from '../embed/preview.svelte'
import type { LightFieldElement } from '../types'
import { createPage } from '../utils/factory'
import { lightFieldUi, liveLightFieldsContext, previewFieldsMs } from './live.svelte'
import LightFieldBody from './LightFieldBody.svelte'

const played = vi.hoisted(() => ({
  calls: [] as { canvas: HTMLCanvasElement; still?: boolean; picture?: HTMLElement | null }[],
  stops: 0,
}))
vi.mock('./play', () => ({
  playField: (
    canvas: HTMLCanvasElement,
    _field: unknown,
    _drawing: unknown,
    opts: { still?: boolean; picture?: HTMLElement | null },
  ) => {
    played.calls.push({ canvas, ...opts })
    return () => void played.stops++
  },
}))
vi.mock('./draw', () => ({ drawField: () => {} }))
vi.mock('./sample', () => ({ sampleField: async () => ({}) }))

const el = (): LightFieldElement => ({
  id: 'f',
  type: 'lightfield',
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  rotation: 0,
  opacity: 1,
  field: { still: 1200, layers: [{ kind: 'strands' }] },
})

const apps: ReturnType<typeof mount>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) void unmount(app)
  document.body.replaceChildren()
  played.calls.length = 0
  played.stops = 0
  lightFieldUi.preview = false
  vi.restoreAllMocks()
})

function show(context?: Map<symbol, unknown>) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
  const host = document.body.appendChild(document.createElement('div'))
  apps.push(
    mount(LightFieldBody, { target: host, props: { el: el() }, ...(context ? { context } : {}) }),
  )
  flushSync()
  return host
}

describe('a live light field', () => {
  it('a light field is live in the show and in the page preview, and its picture on the editing canvas', async () => {
    // the show: a canvas over the picture, played at full motion
    const inShow = show(liveLightFieldsContext('full'))
    const live = inShow.querySelector<HTMLCanvasElement>('canvas[data-lightfield-live]')
    expect(live).not.toBeNull()
    await vi.waitFor(() => expect(played.calls).toHaveLength(1))
    expect(played.calls[0]!.canvas).toBe(live)
    expect(played.calls[0]!.still).toBe(false)
    // the picture under it (here its still moment, the poster not being fresh) is handed in
    const picture = played.calls[0]!.picture
    expect(picture?.querySelector('canvas')).not.toBeNull()
    expect(picture?.contains(live)).toBe(false)
    // a show under reduced motion draws the still moment
    show(liveLightFieldsContext('reduced'))
    await vi.waitFor(() => expect(played.calls).toHaveLength(2))
    expect(played.calls[1]!.still).toBe(true)
    // the editing canvas: its picture, until the page preview plays
    const canvas = show(embedLiveContext())
    expect(canvas.querySelector('[data-lightfield-live]')).toBeNull()
    lightFieldUi.preview = true
    flushSync()
    expect(canvas.querySelector('[data-lightfield-live]')).not.toBeNull()
    await vi.waitFor(() => expect(played.calls).toHaveLength(3))
    lightFieldUi.preview = false
    flushSync()
    expect(canvas.querySelector('[data-lightfield-live]')).toBeNull()
    expect(played.stops).toBe(1)
    // anywhere else (a thumbnail, an export's page): the picture only, preview or not
    lightFieldUi.preview = true
    const elsewhere = show()
    expect(elsewhere.querySelector('[data-lightfield-live]')).toBeNull()
  })
})

it('the page preview gives a slower field time to finish its keys', () => {
  const field = el()
  field.field.speed = 0.5
  field.field.keys = { exposure: [{ at: 2400, value: 1 }] }
  const page = createPage()
  page.elements = [field]
  expect(previewFieldsMs(page)).toBe(5800)
})
