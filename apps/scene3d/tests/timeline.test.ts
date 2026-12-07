// SPDX-License-Identifier: Apache-2.0
// The timeline panel (docs/spec/scene3d.md, Phase 2: animation › Timeline) on a real
// SceneDoc and Player from core.
import { flushSync, tick } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SceneDoc } from '@gladoffice/scene3d-core/doc'
import type { Player } from '@gladoffice/scene3d-core/anim'
import { mountTimeline, timelineStrings, type TimelineHandle } from '../src/timeline/index'

// jsdom has no ResizeObserver (`bind:clientHeight`)
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let handle: TimelineHandle | undefined
let target: HTMLElement
afterEach(() => {
  handle?.dispose()
  handle = undefined
  target?.remove()
})

async function setup(selection: string[] = []) {
  const doc = SceneDoc.create()
  await doc.apply([
    { op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box', name: 'Box' } },
    { op: 'add', id: 's', node: { kind: 'primitive', shape: 'sphere', name: 'Ball' } },
    { op: 'key', id: 'b', property: 'position', time: 0, value: [0, 0, 0] },
    { op: 'key', id: 'b', property: 'position', time: 1, value: [2, 0, 0] },
  ])
  target = document.body.appendChild(document.createElement('div'))
  let driven: Player | undefined
  const onPose = vi.fn()
  const onTime = vi.fn()
  handle = mountTimeline({
    target,
    strings: timelineStrings,
    lang: 'en',
    doc,
    selection: () => selection,
    onTime,
    onPose,
    frames: (player) => {
      driven = player
      return () => (driven = undefined)
    },
  })
  flushSync()
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
    target.querySelector<T>(selector)
  const $$ = (selector: string) => [...target.querySelectorAll<HTMLElement>(selector)]
  const settle = async () => {
    await handle!.state.idle()
    for (let i = 0; i < 3; i++) await tick()
    flushSync()
  }
  const key = (el: Element, k: string, init: KeyboardEventInit = {}) => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }))
    flushSync()
  }
  const pointer = (el: EventTarget, type: string, clientX: number, init: PointerEventInit = {}) => {
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX, ...init }))
    flushSync()
  }
  return {
    doc,
    state: handle.state,
    $,
    $$,
    settle,
    key,
    pointer,
    onPose,
    onTime,
    driven: () => driven,
  }
}

const times = (doc: SceneDoc) => doc.describeAnimation().tracks[0]?.keys.map((k) => k.time)

describe('timeline', () => {
  it('the timeline lists animated nodes and drags a key in time', async () => {
    const { doc, state, $, $$, settle, pointer } = await setup()
    // the animated box has a row; the ball has none
    const nodeRows = $$('[data-row="node"]')
    expect(nodeRows.map((r) => r.dataset.id)).toEqual(['b'])
    expect(nodeRows[0]!.textContent).toContain('Box')
    // open its tracks
    $('[data-row="node"] [data-head]')!.click()
    flushSync()
    const track = $('[data-row="track"]')!
    expect(track.textContent).toContain('Position')
    const keys = [...track.querySelectorAll<HTMLElement>('[data-key]')]
    expect(keys.map((k) => Number(k.dataset.time))).toEqual([0, 1])

    // drag the key at 1 s by 52 px at 100 px a second: 1.52 s, snapped to frame 46 (1.533333 s)
    expect(state.zoom).toBe(100)
    pointer(keys[1]!, 'pointerdown', 300)
    pointer(window, 'pointermove', 330)
    pointer(window, 'pointermove', 352)
    // while dragging the key shows where it lands
    expect($('[data-row="track"] [data-key][data-time="1"]')!.style.left).toBe(
      `${(46 / 30) * 100}px`,
    )
    pointer(window, 'pointerup', 352)
    await settle()
    expect(times(doc)).toEqual([0, 1.533333])
    expect($$('[data-row="track"] [data-key]').map((k) => k.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
    ])
    // one undo step for the whole drag
    doc.undo()
    await settle()
    expect(times(doc)).toEqual([0, 1])
  })

  it("a node row's Show tracks and Hide tracks open and close its tracks without editing", async () => {
    const { doc, $, $$ } = await setup()
    const head = $<HTMLButtonElement>('[data-row="node"] .tl-expand')!
    const before = doc.describeAnimation()
    expect(head.getAttribute('aria-expanded')).toBe('false')
    expect(head.title).toBe('Show tracks')
    expect($$('[data-row="track"]')).toHaveLength(0)
    head.click()
    flushSync()
    const open = $<HTMLButtonElement>('[data-row="node"] .tl-expand')!
    expect(open.getAttribute('aria-expanded')).toBe('true')
    expect(open.title).toBe('Hide tracks')
    expect($$('[data-row="track"]').map((r) => r.textContent!.trim())).toEqual(['Position'])
    open.click()
    flushSync()
    expect($$('[data-row="track"]')).toHaveLength(0)
    expect($('[data-row="node"] .tl-expand')!.getAttribute('aria-expanded')).toBe('false')
    expect(doc.describeAnimation()).toEqual(before)
  })

  it('space plays and pauses', async () => {
    const { state, $, key, driven, onPose } = await setup()
    const panel = $('[data-testid="timeline"]')!
    const play = $('[data-testid="tl-play"]')!
    expect(play.getAttribute('aria-label')).toBe('Play')
    key(panel, ' ')
    expect(state.playing).toBe(true)
    expect(play.getAttribute('aria-label')).toBe('Pause')
    driven()!.update(0.5)
    flushSync()
    expect(state.time).toBeCloseTo(0.5)
    expect(onPose).toHaveBeenCalled()
    expect($('[data-testid="tl-time"]')!.textContent).toBe('0.50 s · frame 15')
    key(panel, ' ')
    expect(state.playing).toBe(false)
    expect(driven()).toBeUndefined()
    expect(play.getAttribute('aria-label')).toBe('Play')
    // not while typing in a field
    key($('[data-testid="tl-duration"]')!, ' ')
    expect(state.playing).toBe(false)
  })

  it("the timeline stays out of the editor's first open", () => {
    // Nothing under apps/scene3d/src outside timeline/ imports the timeline statically:
    // only `import('./timeline')` (a separate chunk) may name it.
    // the editor's sources outside timeline/, read by Vite (no Node types in this package)
    const sources = import.meta.glob<string>(
      ['../src/**/*.{ts,svelte,js}', '!../src/timeline/**'],
      { query: '?raw', import: 'default', eager: true },
    )
    const files = Object.keys(sources)
    const staticImport =
      /(?:^|\n)\s*(?:(?:import|export)\b[^;(]*?from\s*|import\s*)['"][^'"]*\/timeline(?:\/[^'"]*)?['"]/
    // the check catches every static form, and lets the lazy one and type queries through
    for (const code of [
      "import { mountTimeline } from './timeline'",
      "import type { TimelineHandle } from './timeline/index'",
      "  import Timeline from './timeline/Timeline.svelte'",
      "export { timelineStrings } from '../timeline/strings.en'",
      "import {\n  mountTimeline,\n} from './timeline'",
      "import './timeline'",
    ])
      expect(staticImport.test(code), code).toBe(true)
    for (const code of [
      "const { mountTimeline } = await import('./timeline')",
      "export type TimelineHandle = import('./timeline').TimelineHandle",
    ])
      expect(staticImport.test(code), code).toBe(false)
    // the editor does open it lazily
    expect(files.some((file) => sources[file]!.includes("import('./timeline')"))).toBe(true)
    const statics = files.filter((file) => staticImport.test(sources[file]!))
    expect(statics).toEqual([])
  })

  it('scrubbing the ruler poses the scene at the playhead', async () => {
    const { doc, state, $, pointer, onPose, onTime } = await setup()
    const ruler = $('[data-testid="tl-ruler"]')!
    // the ruler starts after the 200 px name column
    pointer(ruler, 'pointerdown', 250)
    expect(state.time).toBeCloseTo(0.5)
    expect(doc.node('b')!.position.x).toBeCloseTo(1)
    pointer(window, 'pointermove', 300)
    pointer(window, 'pointerup', 300)
    expect(state.time).toBeCloseTo(1)
    expect(doc.node('b')!.position.x).toBeCloseTo(2)
    expect(onTime).toHaveBeenLastCalledWith(1)
    expect(onPose).toHaveBeenCalled()
  })

  it('set key, auto key and frame steps from the transport', async () => {
    const { doc, state, $, settle } = await setup(['s'])
    $('[data-testid="tl-next"]')!.click()
    $('[data-testid="tl-next"]')!.click()
    flushSync()
    expect(state.frame).toBe(2)
    $('[data-testid="tl-prev"]')!.click()
    flushSync()
    expect($('[data-testid="tl-time"]')!.textContent).toBe('0.03 s · frame 1')
    $('[data-testid="tl-setkey"]')!.click()
    await settle()
    expect(
      doc
        .describeAnimation()
        .tracks.filter((t) => t.id === 's')
        .map((t) => t.keys.map((k) => k.time)),
    ).toEqual([[0.033333], [0.033333], [0.033333]])
    const auto = $('[data-testid="tl-autokey"]')!
    auto.click()
    flushSync()
    expect(auto.getAttribute('aria-pressed')).toBe('true')
    expect(state.applyOptions()).toEqual({ autoKey: state.time })
  })

  it('the key menu changes the ease, copies, pastes and deletes', async () => {
    const { doc, state, $, $$, settle, pointer } = await setup()
    const summary = $$('[data-row="node"] [data-key]')
    expect(summary.length).toBe(2)
    summary[1]!.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }),
    )
    flushSync()
    await tick()
    expect($('[data-testid="tl-key-menu"]')).not.toBeNull()
    $('[data-ease="step"]')!.click()
    await settle()
    expect(doc.describeAnimation().tracks[0]!.keys[1]!.ease).toBe('step')
    expect($('[data-testid="tl-key-menu"]')).toBeNull()

    // select the key at 0 with a click, copy it from the menu, paste it at 2 s
    pointer(summary[0]!, 'pointerdown', 200)
    pointer(window, 'pointerup', 200)
    expect(state.selected).toEqual([{ id: 'b', property: 'position', time: 0 }])
    summary[0]!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    flushSync()
    $('[data-testid="tl-copy"]')!.click()
    flushSync()
    state.seek(2)
    summary[0]!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    flushSync()
    $('[data-testid="tl-paste"]')!.click()
    await settle()
    expect(times(doc)).toEqual([0, 1, 2])
    // Delete removes the pasted (selected) key
    const pasted = $('[data-row="node"] [data-key][data-time="2"]')!
    pasted.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await settle()
    expect(times(doc)).toEqual([0, 1])
  })

  it('arrow keys move between keys and rows', async () => {
    const { $, $$, key } = await setup()
    $('[data-row="node"] [data-head]')!.click()
    flushSync()
    const head = $('[data-row="node"] [data-head]')!
    head.focus()
    key(head, 'ArrowRight')
    expect(document.activeElement).toBe($$('[data-row="node"] [data-key]')[0])
    key(document.activeElement!, 'ArrowRight')
    expect((document.activeElement as HTMLElement).dataset.time).toBe('1')
    key(document.activeElement!, 'ArrowDown')
    const now = document.activeElement as HTMLElement
    expect(now.closest('[data-row]')!.getAttribute('data-row')).toBe('track')
    expect(now.dataset.time).toBe('1')
    key(now, 'Enter')
    expect(now.getAttribute('aria-pressed')).toBe('true')
  })

  it('clip toggle and trim from the clip row', async () => {
    const { animatedModel } = await import('../../../packages/scene3d-core/tests/anim-helpers')
    const { doc, state, $$, settle, pointer } = await setup()
    const asset = await doc.addAsset(await animatedModel(), 'arm.glb')
    await doc.apply([{ op: 'add', id: 'm', node: { kind: 'model', asset, name: 'Arm' } }])
    await settle()
    expect($$('[data-row="node"]').map((r) => r.dataset.id)).toEqual(['b', 'm'])
    const clip = state.info.clips.find((c) => !c.scene && c.model === 'm' && c.playing)!
    const row = $$('[data-row="clip"]').find((r) => r.textContent?.includes(clip.name))!
    row.querySelector<HTMLElement>('[data-testid="tl-clip-play"]')!.click()
    await settle()
    expect(state.info.clips.find((c) => c.id === clip.id)!.playing).toBe(false)
    row.querySelector<HTMLElement>('[data-testid="tl-clip-loop"]')!.click()
    await settle()
    expect(state.info.clips.find((c) => c.id === clip.id)!.loop).toBe(!clip.loop)
    // drag the end handle 20 px left at 100 px a second and speed 1: 0.2 s shorter
    const end = row.querySelector<HTMLElement>('[data-testid="tl-trim-end"]')!
    pointer(end, 'pointerdown', 500)
    pointer(window, 'pointermove', 480)
    pointer(window, 'pointerup', 480)
    await settle()
    expect(state.info.clips.find((c) => c.id === clip.id)!.end).toBeCloseTo(clip.end - 0.2)
    // one frame on by keyboard
    const start = row.querySelector<HTMLElement>('[data-testid="tl-trim-start"]')!
    start.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await settle()
    expect(state.info.clips.find((c) => c.id === clip.id)!.start).toBeCloseTo(1 / 30)
    doc.undo()
    doc.undo()
    await settle()
    expect(state.info.clips.find((c) => c.id === clip.id)).toMatchObject({
      start: 0,
      end: clip.end,
    })
  })

  it('Loop wraps playing at the end; off, playing stops there', async () => {
    const { state, $, driven } = await setup()
    const loop = $('[data-testid="tl-loop"]')!
    expect(loop.getAttribute('aria-pressed')).toBe('true')
    const end = state.duration
    $('[data-testid="tl-play"]')!.click()
    flushSync()
    driven()!.update(end + 0.5)
    flushSync()
    expect(state.playing).toBe(true)
    expect(state.time).toBeCloseTo(0.5)
    $('[data-testid="tl-play"]')!.click()
    loop.click()
    flushSync()
    expect(loop.getAttribute('aria-pressed')).toBe('false')
    expect(state.player.loop).toBe(false)
    state.seek(0)
    $('[data-testid="tl-play"]')!.click()
    flushSync()
    driven()!.update(end + 0.5)
    flushSync()
    expect(state.time).toBeCloseTo(end)
  })

  it('the ruler keys step a frame and go to either end', async () => {
    const { state, $, key } = await setup()
    const ruler = $('[data-testid="tl-ruler"]')!
    key(ruler, 'ArrowRight')
    key(ruler, 'ArrowRight')
    expect(state.frame).toBe(2)
    key(ruler, 'ArrowLeft')
    expect(state.frame).toBe(1)
    key(ruler, 'End')
    expect(state.time).toBeCloseTo(state.duration)
    expect(ruler.getAttribute('aria-valuenow')).toBe(String(state.duration))
    key(ruler, 'Home')
    expect(state.time).toBe(0)
  })

  it('K sets a key at the playhead; Ctrl+C and Ctrl+V copy keys to it; Escape clears the key selection', async () => {
    const { doc, state, $, $$, key, settle, pointer } = await setup(['s'])
    const panel = $('[data-testid="timeline"]')!
    state.seek(0.5)
    key(panel, 'k')
    await settle()
    const ball = doc.describeAnimation().tracks.filter((t) => t.id === 's')
    expect(ball.map((t) => t.keys.map((k) => k.time))).toEqual([[0.5], [0.5], [0.5]])
    // the box's key at 0, copied and pasted at 2 s
    const summary = $$('[data-row="node"][data-id="b"] [data-key]')
    pointer(summary[0]!, 'pointerdown', 200)
    pointer(window, 'pointerup', 200)
    expect(state.selected).toEqual([{ id: 'b', property: 'position', time: 0 }])
    key(panel, 'c', { ctrlKey: true })
    state.seek(2)
    key(panel, 'v', { ctrlKey: true })
    await settle()
    expect(times(doc)).toEqual([0, 1, 2])
    expect(state.selected.length).toBeGreaterThan(0)
    key(panel, 'Escape')
    expect(state.selected).toEqual([])
  })

  it("the key menu's Delete keys removes the selected keys in one step", async () => {
    const { doc, state, $, $$, settle, pointer } = await setup()
    const summary = $$('[data-row="node"] [data-key]')
    pointer(summary[1]!, 'pointerdown', 300)
    pointer(window, 'pointerup', 300)
    expect(state.selected).toEqual([{ id: 'b', property: 'position', time: 1 }])
    summary[1]!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    flushSync()
    $('[data-testid="tl-delete"]')!.click()
    await settle()
    expect(times(doc)).toEqual([0])
    doc.undo()
    await settle()
    expect(times(doc)).toEqual([0, 1])
  })

  it('the length and frame-rate fields and a clip speed typed in change the animation', async () => {
    const { animatedModel } = await import('../../../packages/scene3d-core/tests/anim-helpers')
    const { doc, state, $, $$, settle } = await setup()
    const duration = $<HTMLInputElement>('[data-testid="tl-duration"]')!
    duration.value = '8'
    duration.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(doc.describeAnimation().duration).toBe(8)
    // the frame rate is the shared Select: open its list and pick the row
    const fps = $<HTMLButtonElement>('[data-testid="tl-fps"]')!
    fps.click()
    flushSync()
    fps
      .closest('.menu-select')!
      .querySelector<HTMLElement>('[role="option"][data-value="24"]')!
      .click()
    await settle()
    expect(doc.describeAnimation().fps).toBe(24)
    const asset = await doc.addAsset(await animatedModel(), 'arm.glb')
    await doc.apply([{ op: 'add', id: 'm', node: { kind: 'model', asset, name: 'Arm' } }])
    await settle()
    const clip = state.info.clips.find((c) => !c.scene && c.model === 'm')!
    const row = $$('[data-row="clip"]').find((r) => r.textContent?.includes(clip.name))!
    const speed = row.querySelector<HTMLInputElement>('[data-testid="tl-clip-speed"]')!
    speed.value = '2'
    speed.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(state.info.clips.find((c) => c.id === clip.id)!.speed).toBe(2)
    // a speed out of its limits is refused and the field shows the clip's speed again
    speed.value = '1000'
    speed.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(state.info.clips.find((c) => c.id === clip.id)!.speed).toBe(2)
    expect(speed.value).toBe('2')
  })

  it('zooms with the buttons and Ctrl+wheel', async () => {
    const { state, $ } = await setup()
    $('[data-testid="tl-zoom-in"]')!.click()
    flushSync()
    expect(state.zoom).toBe(150)
    $('[data-testid="tl-zoom-out"]')!.click()
    flushSync()
    expect(state.zoom).toBe(100)
    const scroller = $('[data-testid="tl-ruler"]')!.closest('.tl-scroll')!
    scroller.dispatchEvent(
      new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true }),
    )
    flushSync()
    expect(state.zoom).toBe(150)
  })

  it('draws only the rows in view when there are many', async () => {
    const { doc, $$, settle } = await setup()
    const ops = Array.from({ length: 300 }, (_, i) => [
      { op: 'add' as const, id: `x${i}`, node: { kind: 'group' as const } },
      { op: 'key' as const, id: `x${i}`, property: 'position' as const, time: 0 },
    ]).flat()
    await doc.apply(ops)
    await settle()
    const drawn = $$('[data-row]').length
    expect(drawn).toBeGreaterThan(0)
    expect(drawn).toBeLessThan(100)
  })
})
