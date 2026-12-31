// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The veil while a batch of the AI's edits runs (docs/spec/agent-editors.md, The veil).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PictureHit, TemplateLibrary } from '../config'
import { createArtboardAgentSurface } from '../../agent/surface'
import { editor } from '../../store/editorStore.svelte'
import type { ImageElement } from '../../types'
import { createDocument, createImage } from '../../utils/factory'
import { lazyParts } from '../lazy-parts'
import Overlays from './AgentVeil.probe.svelte'

const hit = { name: 'coins.jpg', subject: 'coins', styles: [], aspect: 1.5, thumb: true }
const templates = {
  index: [],
  pictures: {
    choose: async () => [],
    candidates: async () => [],
    url: () => 'https://pictures.test/coins.jpg',
    search: async () => [hit as unknown as PictureHit],
  },
} as unknown as TemplateLibrary

let viewport: HTMLElement
let app: ReturnType<typeof mount>
let load: (response: Response) => void
let asked: Promise<void>
const veil = () => viewport.querySelector<HTMLElement>('[data-agent-veil]')
const status = () => veil()!.querySelector('[role="status"]')!
const later = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms)
  flushSync()
}
// not a Blob: jsdom's has no stream for Node's Response
const picture = () => new Response('x', { headers: { 'Content-Type': 'image/png' } })

beforeAll(async () => {
  await lazyParts.agentVeil.load()
})
beforeEach(() => {
  vi.useFakeTimers()
  const doc = createDocument({ width: 400, height: 400 })
  doc.pages[0]!.elements = [
    Object.assign(createImage({ src: '', x: 0, y: 0, width: 200, height: 200 }), { id: 'photo' }),
  ]
  editor.loadDoc(doc)
  asked = new Promise((fetching) => {
    vi.stubGlobal('fetch', () => {
      fetching()
      return new Promise<Response>((resolve) => (load = resolve))
    })
  })
  viewport = document.body.appendChild(document.createElement('div'))
  viewport.className = 'artboard-viewport'
  viewport.tabIndex = -1
  app = mount(Overlays, { target: viewport })
  flushSync()
})
afterEach(() => {
  void unmount(app)
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** one edit that waits for its picture, as a batch waits for its files */
async function batch() {
  const agent = createArtboardAgentSurface({ templates })
  await agent.inspect({})
  await agent.beginRun({ runId: 'r', attachmentIds: [] })
  const call = {
    id: 'c',
    name: 'picture_replace',
    input: { id: 'photo', name: 'coins.jpg' },
  }
  const done = agent.execute({ runId: 'r', call })
  await asked
  return { agent, call, done }
}
const source = () => (editor.doc.pages[0]!.elements[0] as ImageElement).src

describe('the veil over the canvas while the AI edits', () => {
  it('a batch over half a second shows the veil, which goes with the batch', async () => {
    const { done } = await batch()
    await later(499)
    expect(veil()).toBeNull()
    await later(1)
    expect(veil()).not.toBeNull()
    load(picture())
    await done
    flushSync()
    expect(veil()).toBeNull()
    expect(source()).toMatch(/^data:/)
  })

  it('a batch under half a second shows nothing, then or later', async () => {
    const { done } = await batch()
    await later(400)
    load(picture())
    await done
    await later(1000)
    expect(veil()).toBeNull()
  })

  it('Stop takes the veil away, changes nothing and ends the run', async () => {
    const { agent, call, done } = await batch()
    await later(500)
    veil()!.querySelector<HTMLButtonElement>('[data-agent-veil-stop]')!.click()
    flushSync()
    expect(veil()).toBeNull()
    load(picture())
    expect(await done).toMatchObject({ ok: true, value: { stopped: true, isError: true } })
    expect(source()).toBe('')
    expect(await agent.execute({ runId: 'r', call })).toMatchObject({ value: { stopped: true } })
  })

  it('the veil is announced once and leaves the focus where it is', async () => {
    const typing = document.body.appendChild(document.createElement('input'))
    typing.focus()
    const { done } = await batch()
    await later(500)
    // the live region is there before its text, and the text then stays
    const said: string[] = []
    const seen = new MutationObserver(() => said.push(status().textContent!))
    seen.observe(status(), { childList: true, characterData: true, subtree: true })
    await later(2000)
    expect(said).toEqual(['AI is editing…'])
    expect(document.activeElement).toBe(typing)
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    veil()!.dispatchEvent(press)
    expect(press.defaultPrevented).toBe(true)
    seen.disconnect()
    load(picture())
    await done
  })

  it('the canvas under the veil still scrolls, and takes no press', async () => {
    const { done } = await batch()
    await later(500)
    const reached: string[] = []
    for (const type of ['wheel', 'pointerdown', 'pointermove', 'dblclick', 'contextmenu', 'drop'])
      viewport.addEventListener(type, (e) => reached.push(`${type} ${(e as MouseEvent).button}`))
    veil()!.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
    for (const type of ['pointerdown', 'dblclick', 'contextmenu', 'drop'])
      veil()!.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }))
    veil()!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 1 }))
    // a pan that began is followed on the window
    veil()!.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
    expect(reached).toEqual(['wheel 0', 'pointerdown 1', 'pointermove 0'])
    load(picture())
    await done
  })
})
