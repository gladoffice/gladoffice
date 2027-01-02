// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import type { PmDocSource, PmNode } from '@gladoffice/docs-core/editor/convert'
import {
  PHASED_CONTENT_SETTLED_EVENT,
  PHASE1_BLOCKS,
  PHASE_CHUNK_MAX_BLOCKS,
  PHASE_CHUNK_MIN_BLOCKS,
  PHASED_MIN_BLOCKS,
  cancelPhasedContent,
  isPhasedContentPending,
  setContentPhased,
  waitForFullContent,
  type PhasedContentHost,
} from '@gladoffice/docs-core/phased-content'

const docOf = (blocks: number): PmNode => ({
  type: 'doc',
  content: Array.from({ length: blocks }, (_, i) => ({
    type: 'docParagraph',
    attrs: { docxIndex: i },
  })),
})

/** host that records events; appends mark dirty like the editor's onUpdate does */
function makeHost(destroyed = false) {
  const state = {
    mounted: [] as PmNode[],
    events: [] as string[],
    dirty: false,
    loading: false,
  }
  const host: PhasedContentHost = {
    setContent: (d) => {
      state.mounted = [...(d.content ?? [])]
      state.events.push(`set:${state.mounted.length}`)
    },
    appendNodes: (nodes) => {
      state.mounted.push(...nodes)
      state.dirty = true
      state.events.push(`append:${nodes.length}`)
    },
    isDestroyed: () => destroyed,
    resetHistory: () => state.events.push('resetHistory'),
    setLoading: (v) => {
      state.loading = v
      state.events.push(`loading:${v}`)
    },
    getDirty: () => state.dirty,
    setDirty: (v) => {
      state.dirty = v
    },
  }
  return { host, state }
}

/** scheduler the test drains manually, one chunk per drain() call */
function makeScheduler() {
  const queue: Array<() => void> = []
  return {
    schedule: (cb: () => void) => queue.push(cb),
    drain: () => queue.shift()?.(),
    pending: () => queue.length,
  }
}

describe('setContentPhased', () => {
  it('mounts small documents in one pass without the loading flag', () => {
    const { host, state } = makeHost()
    const s = makeScheduler()
    setContentPhased(host, docOf(PHASED_MIN_BLOCKS), s.schedule)
    expect(state.events).toEqual([`set:${PHASED_MIN_BLOCKS}`])
    expect(s.pending()).toBe(0)
  })

  it('streams a large document in chunks and lands the full content', async () => {
    const blocks = PHASE1_BLOCKS + PHASE_CHUNK_MAX_BLOCKS * 2 + 7
    const { host, state } = makeHost()
    const s = makeScheduler()
    setContentPhased(host, docOf(blocks), s.schedule)
    expect(state.mounted.length).toBe(PHASE1_BLOCKS)
    expect(state.loading).toBe(true)
    while (s.pending() > 0) s.drain()
    expect(state.mounted.length).toBe(blocks)
    // every block landed exactly once, in order
    expect(state.mounted.map((n) => n.attrs?.docxIndex)).toEqual(
      Array.from({ length: blocks }, (_, i) => i),
    )
    expect(state.loading).toBe(false)
    expect(state.events).toContain('resetHistory')
    await expect(waitForFullContent()).resolves.toBeUndefined()
  })

  it('streaming is not an edit: the dirty flag survives every chunk', () => {
    const { host, state } = makeHost()
    const s = makeScheduler()
    setContentPhased(host, docOf(PHASED_MIN_BLOCKS + 50), s.schedule)
    while (s.pending() > 0) s.drain()
    expect(state.dirty).toBe(false)
  })

  it('cancelPhasedContent drops the pending tail and releases the save gate', async () => {
    const blocks = PHASE1_BLOCKS + PHASE_CHUNK_MAX_BLOCKS * 3
    const { host, state } = makeHost()
    const s = makeScheduler()
    setContentPhased(host, docOf(blocks), s.schedule)
    s.drain() // first chunk lands
    const landed = state.mounted.length
    cancelPhasedContent()
    while (s.pending() > 0) s.drain()
    expect(state.mounted.length).toBe(landed)
    expect(state.loading).toBe(false)
    await expect(waitForFullContent()).resolves.toBeUndefined()
  })

  it('a second phased mount cancels the first tail', () => {
    const blocks = PHASE1_BLOCKS + PHASE_CHUNK_MAX_BLOCKS * 3
    const first = makeHost()
    const s1 = makeScheduler()
    setContentPhased(first.host, docOf(blocks), s1.schedule)
    const second = makeHost()
    const s2 = makeScheduler()
    setContentPhased(second.host, docOf(blocks), s2.schedule)
    while (s1.pending() > 0) s1.drain()
    while (s2.pending() > 0) s2.drain()
    // the first document keeps only its phase-1 mount; the second is complete
    expect(first.state.mounted.length).toBe(PHASE1_BLOCKS)
    expect(second.state.mounted.length).toBe(blocks)
    expect(first.state.loading).toBe(false)
    expect(second.state.loading).toBe(false)
  })

  it('a rejected chunk falls back to the one-pass mount and releases the save gate', async () => {
    const blocks = PHASE1_BLOCKS + PHASE_CHUNK_MAX_BLOCKS * 2
    const { host, state } = makeHost()
    const { appendNodes, setContent } = host
    let appends = 0
    host.appendNodes = (nodes) => {
      if (++appends === 2) throw new Error('schema refused')
      appendNodes(nodes)
    }
    host.setContent = (d) => {
      setContent(d)
      state.dirty = true
    }
    const s = makeScheduler()
    setContentPhased(host, docOf(blocks), s.schedule, () => 0)
    state.dirty = false
    while (s.pending() > 0) s.drain()
    expect(state.mounted.length).toBe(blocks)
    expect(state.events.at(-3)).toBe(`set:${blocks}`)
    // the remount is not an edit either
    expect(state.dirty).toBe(false)
    expect(state.loading).toBe(false)
    await expect(waitForFullContent()).resolves.toBeUndefined()
  })

  it('reports a pending tail only while chunks remain', () => {
    const { host } = makeHost()
    const s = makeScheduler()
    setContentPhased(host, docOf(PHASED_MIN_BLOCKS), s.schedule)
    expect(isPhasedContentPending()).toBe(false)
    setContentPhased(host, docOf(PHASED_MIN_BLOCKS + 1), s.schedule)
    expect(isPhasedContentPending()).toBe(true)
    while (s.pending() > 0) s.drain()
    expect(isPhasedContentPending()).toBe(false)
    setContentPhased(host, docOf(PHASED_MIN_BLOCKS + 1), s.schedule)
    cancelPhasedContent()
    expect(isPhasedContentPending()).toBe(false)
  })

  it('announces the settled tail on document, and only then', () => {
    const { host } = makeHost()
    const { schedule, drain, pending } = makeScheduler()
    let announced = 0
    const onSettled = () => announced++
    document.addEventListener(PHASED_CONTENT_SETTLED_EVENT, onSettled)
    try {
      // a free block (no measured cost) fills the largest chunk: exactly two
      setContentPhased(host, docOf(PHASE1_BLOCKS + PHASE_CHUNK_MAX_BLOCKS * 2), schedule, () => 0)
      expect(announced).toBe(0)
      drain()
      expect(announced).toBe(0)
      drain()
      expect(pending()).toBe(0)
      expect(announced).toBe(1)
      // small documents mount in one pass without a tail: nothing to announce
      setContentPhased(host, docOf(3), schedule)
      expect(announced).toBe(1)
    } finally {
      document.removeEventListener(PHASED_CONTENT_SETTLED_EVENT, onSettled)
    }
  })

  it('sizes each streamed chunk to the time budget', () => {
    const { host, state } = makeHost()
    let clock = 0
    let msPerBlock = 0.5
    const { setContent, appendNodes } = host
    host.setContent = (d) => {
      clock += (d.content?.length ?? 0) * msPerBlock
      setContent(d)
    }
    host.appendNodes = (nodes) => {
      clock += nodes.length * msPerBlock
      appendNodes(nodes)
      // the document gets cheaper after the first chunk
      msPerBlock = 0.1
    }
    const s = makeScheduler()
    setContentPhased(host, docOf(PHASED_MIN_BLOCKS + 400), s.schedule, () => clock)
    s.drain()
    s.drain()
    // 12 ms at the phase-1 cost of 0.5 ms a block, then at the first chunk's 0.5 ms,
    // then at 0.1 ms a block
    expect(state.events.filter((e) => e.startsWith('append'))).toEqual(['append:24', 'append:24'])
    s.drain()
    expect(state.events.at(-1)).toBe('append:120')
  })

  it('appends at least a few blocks per chunk however slow a block is', () => {
    const { host, state } = makeHost()
    let clock = 0
    const { setContent, appendNodes } = host
    host.setContent = (d) => {
      clock += (d.content?.length ?? 0) * 50
      setContent(d)
    }
    host.appendNodes = (nodes) => {
      clock += nodes.length * 50
      appendNodes(nodes)
    }
    const s = makeScheduler()
    const blocks = PHASED_MIN_BLOCKS + 1
    setContentPhased(host, docOf(blocks), s.schedule, () => clock)
    s.drain()
    expect(state.events.at(-1)).toBe(`append:${PHASE_CHUNK_MIN_BLOCKS}`)
    while (s.pending() > 0) s.drain()
    expect(state.mounted.length).toBe(blocks)
  })

  it('a long document that is dear to append to comes in fewer, larger chunks', () => {
    const appends = (blocks: number) => {
      const { host, state } = makeHost()
      let clock = 0
      const { appendNodes } = host
      // what an append costs is the document around it: the walks and the layout that follow it
      host.appendNodes = (nodes) => {
        clock += state.mounted.length
        appendNodes(nodes)
      }
      const s = makeScheduler()
      setContentPhased(host, docOf(blocks), s.schedule, () => clock)
      while (s.pending() > 0) s.drain()
      expect(state.mounted).toHaveLength(blocks)
      return state.events.filter((e) => e.startsWith('append')).length
    }
    // eight times the blocks, not eight times the appends
    expect(appends(8000)).toBeLessThan(appends(1000) * 8)
  })

  it('converts the tail chunk by chunk, not before the first paint', () => {
    const { host, state } = makeHost()
    const full = docOf(PHASE1_BLOCKS + PHASE_CHUNK_MAX_BLOCKS * 2)
    const converted: Array<[number, number]> = []
    const source: PmDocSource = {
      size: full.content!.length,
      nodes: (from, to) => {
        converted.push([from, to])
        return full.content!.slice(from, to)
      },
      doc: () => {
        throw new Error('the whole document was converted')
      },
    }
    const s = makeScheduler()
    setContentPhased(host, source, s.schedule, () => 0)
    expect(converted).toEqual([[0, PHASE1_BLOCKS]])
    s.drain()
    expect(converted.at(-1)).toEqual([PHASE1_BLOCKS, PHASE1_BLOCKS + PHASE_CHUNK_MAX_BLOCKS])
    s.drain()
    expect(converted).toHaveLength(3)
    expect(state.mounted.map((n) => n.attrs?.docxIndex)).toEqual(
      full.content!.map((n) => n.attrs?.docxIndex),
    )
  })
})
