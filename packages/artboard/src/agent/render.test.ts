// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-editors.md, Render. jsdom draws nothing: the rasterizer and the
// encoder are stubbed here; the browser test draws real pixels.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Reply, ToolExecution } from '@gladoffice/platform'
import { editor } from '../store/editorStore.svelte'
import { ruledRatio } from '@gladoffice/platform/agent-render'
import { createDocument, createLine, createPage, createShape, createText } from '../utils/factory'
import { createArtboardAgentSurface } from './surface'

const drawn = vi.hoisted(() => [] as { number?: number; scale?: number; width: number }[])
const fontSets = vi.hoisted(() => [] as unknown[])
vi.mock('../export/rasterize', () => ({
  pictureFonts: () => async () => false,
  rasterizePageToCanvas: async (
    _page: unknown,
    width: number,
    height: number,
    { fonts, ...opts }: { scale?: number; number?: number; fonts?: unknown },
  ) => {
    drawn.push({ width, ...opts })
    fontSets.push(fonts)
    return { width: Math.round(width * opts.scale!), height: Math.round(height * opts.scale!) }
  },
}))
const ruled = vi.hoisted(
  () => [] as { width: number; height: number; grid?: boolean; marks?: unknown[] }[],
)
vi.mock('@gladoffice/platform/agent-render', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform/agent-render')>()),
  canvasImage: async (canvas: { width: number }) => ({
    base64: btoa(`w${canvas.width}`),
    mime: 'image/png',
  }),
  // jsdom has no pixels: the rulers add their bands to the size only
  ruledCanvas: (
    canvas: { width: number; height: number },
    width: number,
    height: number,
    opts: { grid?: boolean; marks?: unknown[] } = {},
  ) => {
    ruled.push({ width, height, ...opts })
    return { width: canvas.width + 60, height: canvas.height + 24 }
  },
  sheetCanvas: (tiles: { label: string }[]) => {
    sheets.push(tiles.map((tile) => tile.label))
    return { width: 1568, height: 441 }
  },
}))
const sheets = vi.hoisted(() => [] as string[][])

function open() {
  const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages.push(createPage(), createPage())
  editor.loadDoc(doc)
  editor.pageIndex = 1
  return createArtboardAgentSurface()
}
const value = <T>(reply: Reply<T>): T => {
  if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
  return reply.value
}
async function render(input: Record<string, unknown>): Promise<Reply<ToolExecution>> {
  const agent = open()
  await agent.inspect({})
  value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
  return agent.execute({ runId: 'r', call: { id: 'c', name: 'render', input } })
}

beforeEach(() => {
  sheets.length = 0
  ruled.length = 0
  drawn.length = 0
  fontSets.length = 0
})

describe('artboard render', () => {
  it('render draws the current slide at the default size', async () => {
    const result = value(await render({ rulers: false }))
    expect(drawn).toEqual([{ width: 1920, number: 2, scale: 1568 / 1920 }])
    expect(result.images).toEqual([{ base64: btoa('w1568'), mime: 'image/png' }])
    expect(result.output).toContain('page 1: 1920×1080 px drawn at 1568×882')
    expect(result.mutated).toBeUndefined()
  })

  it('render draws rulers by default and leaves them out on request', async () => {
    const result = value(await render({ grid: true }))
    // the page is drawn smaller by the left band, so the picture keeps its long side
    expect(drawn[0]!.scale).toBeCloseTo(ruledRatio(1920, 1080, 1))
    expect(drawn[0]!.scale).toBeLessThan(1568 / 1920)
    expect(ruled).toEqual([{ width: 1920, height: 1080, grid: true, marks: undefined }])
    expect(result.output).toMatch(/rulers in page px/)
    ruled.length = 0
    value(await render({ rulers: false }))
    expect(ruled).toEqual([])
  })

  it('render draws the listed pages at the asked scale', async () => {
    const result = value(await render({ pages: [0, 2], scale: 0.5, rulers: false }))
    expect(drawn.map((d) => d.number)).toEqual([1, 3])
    expect(drawn[0]!.scale).toBeCloseTo(784 / 1920)
    expect(result.images).toHaveLength(2)
  })

  it('render draws its pages with one set of picture fonts', async () => {
    value(await render({ pages: [0, 1, 2] }))
    expect(fontSets).toHaveLength(3)
    expect(fontSets[0]).toBeTypeOf('function')
    expect(new Set(fontSets).size).toBe(1)
  })

  it('render rejects pages that do not exist and scales out of range', async () => {
    expect(await render({ pages: [3] })).toMatchObject({
      ok: false,
      code: 'invalid',
      message: 'Page 3 does not exist; pages run from 0 to 2.',
    })
    expect(await render({ pages: [0, 1, 2, 0, 1] })).toMatchObject({ ok: false, code: 'invalid' })
    expect(await render({ scale: 3 })).toMatchObject({ ok: false, code: 'invalid' })
    expect(drawn).toEqual([])
  })

  it('render stays available in Slide Master view, where edits are refused', async () => {
    const agent = open()
    editor.enterMasterView()
    try {
      const context = value(await agent.inspect({}))
      expect(context.manifest.tools.map((t) => t.name)).toContain('render')
      value(await agent.beginRun({ runId: 'm', attachmentIds: [] }))
      const result = value(
        await agent.execute({ runId: 'm', call: { id: 'c', name: 'render', input: {} } }),
      )
      // the slide the view left, from the slides as saved
      expect(drawn.map((d) => d.number)).toEqual([2])
      expect(result.images).toHaveLength(1)
    } finally {
      editor.closeMasterView()
    }
  })

  it('design_check returns findings and an overlay picture', async () => {
    const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
    doc.kind = 'deck'
    doc.pages[0]!.elements = [
      Object.assign(createShape({ x: 100, y: 100, width: 300, height: 100 }), { id: 'a' }),
      Object.assign(createShape({ x: 102, y: 260, width: 300, height: 100 }), { id: 'b' }),
      Object.assign(createText({ text: 'Fine print', fontSize: 14, y: 600 }), { id: 'tiny' }),
    ]
    doc.pages.push(createPage())
    editor.loadDoc(doc)
    const agent = createArtboardAgentSurface()
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'k', attachmentIds: [] }))
    const call = (input: Record<string, unknown>) =>
      agent.execute({ runId: 'k', call: { id: 'c', name: 'design_check', input } })
    const plain = value(await call({}))
    const out = JSON.parse(plain.output) as {
      valid: boolean
      issues: { n: number; check: string; ids: string[]; box: number[]; fix: string }[]
      counts: Record<string, number>
    }
    expect(out.valid).toBe(true)
    expect(out.issues.map((i) => i.check)).toEqual(
      expect.arrayContaining(['small-text', 'misaligned']),
    )
    expect(out.issues[0]!.n).toBe(1)
    expect(plain.images).toBeUndefined()
    // only the grounds behind the text were drawn, small, one a page
    expect(drawn.map((d) => d.number)).toEqual([1, 2])
    for (const d of drawn) expect(d.scale).toBeCloseTo(640 / 1920)
    expect(ruled).toEqual([])
    const drawnCheck = value(await call({ overlay: true }))
    // one picture: only the first page has issues, with every issue marked
    expect(drawnCheck.images).toHaveLength(1)
    expect(ruled).toHaveLength(1)
    expect(ruled[0]!.marks).toHaveLength(out.issues.length)
    expect(await call({ pages: [5] })).toMatchObject({ ok: false, code: 'invalid' })
  })

  it('design_check reports the style rules the design service gives', async () => {
    const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
    doc.kind = 'deck'
    const card = Object.assign(createShape({ x: 100, y: 100, width: 400, height: 300 }), {
      id: 'card',
      deco: 'card' as const,
      shadow: { x: 0, y: 6, blur: 20, color: '#00000030' },
    })
    doc.pages[0]!.elements = [card]
    doc.design = { items: { colour: 'from-style:swiss', shapes: 'card-shadow' }, version: 1 }
    editor.loadDoc(doc)
    const asked: string[] = []
    editor.setDesignService({
      apply: async () => {
        throw new Error('not used')
      },
      styleRules: async (style) => {
        asked.push(style)
        return {
          style,
          never: { shapes: ['card-shadow'], flags: ['shadow'] },
          own: { shapes: 'square' },
        }
      },
    })
    try {
      const agent = createArtboardAgentSurface()
      await agent.inspect({})
      value(await agent.beginRun({ runId: 's', attachmentIds: [] }))
      const result = value(
        await agent.execute({ runId: 's', call: { id: 'c', name: 'design_check', input: {} } }),
      )
      const out = JSON.parse(result.output) as {
        issues: { check: string; ids: string[]; fix: string }[]
      }
      const style = out.issues.filter((i) => i.check === 'style')
      expect(asked).toEqual(['swiss'])
      expect(style.map((i) => i.ids)).toEqual([['card'], ['card']])
      expect(style[0]!.fix).toContain('"shapes":"square"')
      // rules that cannot be read (offline) say the check did not run, never a clean result
      editor.setDesignService({
        apply: async () => {
          throw new Error('not used')
        },
        styleRules: async () => {
          throw new Error('offline')
        },
      })
      const offline = JSON.parse(
        value(
          await agent.execute({ runId: 's', call: { id: 'd', name: 'design_check', input: {} } }),
        ).output,
      ) as { styleCheck?: string; issues: { check: string }[] }
      expect(offline.styleCheck).toMatch(/^not run: the swiss style's rules could not be read/)
      expect(offline.issues.filter((i) => i.check === 'style')).toEqual([])
    } finally {
      editor.setDesignService(null)
    }
  })

  it('design_check with a brief lists the facts and draws a contact sheet first', async () => {
    // docs/spec/agent-editors.md, Design critic, the dock's inputs
    const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
    doc.kind = 'deck'
    doc.pages[0]!.elements = [
      Object.assign(createText({ text: 'Solo $6 a month', fontSize: 96, y: 100 }), { id: 't0' }),
    ]
    doc.pages.push(createPage())
    editor.loadDoc(doc)
    const agent = createArtboardAgentSurface()
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'f', attachmentIds: [] }))
    // the run writes the second page; the first was the user's before the run
    const element = {
      type: 'text',
      id: 't1',
      text: '50 GB free on iOS',
      x: 100,
      y: 100,
      width: 1200,
      height: 200,
      fontSize: 96,
    }
    value(
      await agent.execute({
        runId: 'f',
        call: {
          id: 'a',
          name: 'design_apply',
          input: { ops: [{ op: 'addElement', page: 1, element }] },
        },
      }),
    )
    const result = value(
      await agent.execute({
        runId: 'f',
        call: { id: 'c', name: 'design_check', input: { brief: 'Team $10', sheet: true } },
      }),
    )
    const out = JSON.parse(result.output) as {
      facts: { notInBrief: { page: number; value: string }[]; missing: { value: string }[] }
      measures: { errors: number; notInBrief: number; missing: number; badness: number }
      sheet: string
    }
    expect(out.facts.notInBrief.map((item) => item.value)).toEqual(
      expect.arrayContaining(['50 GB', 'free', 'iOS']),
    )
    expect(out.facts.notInBrief.every((item) => item.page === 1)).toBe(true)
    expect(out.facts.missing.map((item) => item.value)).toEqual(['$10', 'Team'])
    expect(out.measures.badness).toBe(
      out.measures.errors + out.measures.notInBrief + 2 * out.measures.missing,
    )
    // one sheet of both pages, numbered, the first picture
    expect(sheets).toEqual([['1', '2']])
    expect(out.sheet).toBeTruthy()
    expect(result.images?.[0]).toEqual({ base64: btoa('w1568'), mime: 'image/png' })
  })

  it('design_check views draw pages with findings or lines near text', async () => {
    // docs/spec/agent-editors.md, Design critic, the dock's inputs (views)
    const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
    doc.kind = 'deck'
    const big = (id: string, text: string, y: number) =>
      Object.assign(createText({ text, fontSize: 64, x: 100, y, width: 1400 }), { id })
    // page 1: a timeline rule under a label, clear of it; page 2: text alone; page 3: text over text
    doc.pages[0]!.elements = [
      big('label', 'General availability', 400),
      Object.assign(createLine({ x: 100, y: 520, width: 1400, height: 8 }), { id: 'rule' }),
    ]
    const alone = createPage()
    alone.elements = [big('alone', 'Field notes', 400)]
    const clash = createPage()
    clash.elements = [big('a', 'Offline first', 400), big('b', 'Offline first', 410)]
    doc.pages.push(alone, clash)
    editor.loadDoc(doc)
    const agent = createArtboardAgentSurface()
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'v', attachmentIds: [] }))
    const result = value(
      await agent.execute({
        runId: 'v',
        call: { id: 'c', name: 'design_check', input: { sheet: true, views: true } },
      }),
    )
    const out = JSON.parse(result.output) as { views: string }
    // the sheet, then the page with findings, then the page with a line near text
    expect(out.views).toMatch(/pages 3, 1\b/)
    expect(result.images).toHaveLength(3)
    expect(ruled.map((r) => r.marks?.length ?? 0)[0]).toBeGreaterThan(0)
    // drawn 1280 px on the long side
    expect(drawn.at(-1)!.scale).toBeLessThanOrEqual(1280 / 1920)
  })

  it("design_check restores the run's snapshot as one undoable step", async () => {
    const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
    doc.kind = 'deck'
    doc.pages[0]!.elements = [
      Object.assign(createText({ text: 'Before', fontSize: 96, y: 100 }), { id: 'title' }),
    ]
    editor.loadDoc(doc)
    const agent = createArtboardAgentSurface()
    await agent.inspect({})
    value(await agent.beginRun({ runId: 's', attachmentIds: [] }))
    const call = (name: string, input: Record<string, unknown>) =>
      agent.execute({ runId: 's', call: { id: name, name, input } })
    const titleText = () => JSON.stringify(editor.doc.pages[0]!.elements[0])
    // no snapshot yet: nothing to restore
    expect(JSON.parse(value(await call('design_check', { restore: true })).output)).toMatchObject({
      restored: false,
    })
    value(await call('design_check', { snapshot: true }))
    const before = titleText()
    value(await call('design_apply', { ops: [{ op: 'setText', id: 'title', text: 'After' }] }))
    expect(titleText()).toContain('After')
    const restored = value(await call('design_check', { restore: true }))
    expect(restored.mutated).toBe(true)
    expect(JSON.parse(restored.output)).toMatchObject({ restored: true })
    expect(titleText()).toBe(before)
    // the restore is one step of the editor's history
    editor.undo()
    expect(titleText()).toContain('After')
  })

  it('a restore never takes back what the person did after the snapshot', async () => {
    const setup = async () => {
      const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
      doc.kind = 'deck'
      doc.pages[0]!.elements = [
        Object.assign(createText({ text: 'Before', fontSize: 96, y: 100 }), { id: 'title' }),
      ]
      editor.loadDoc(doc)
      const agent = createArtboardAgentSurface()
      await agent.inspect({})
      value(await agent.beginRun({ runId: 'p', attachmentIds: [] }))
      const call = async (name: string, input: Record<string, unknown>, turn?: 'app') =>
        value(await agent.execute({ runId: 'p', call: { id: name, name, input, turn } }))
      return {
        read: () => call('design_read', {}),
        // the app's own calls, as the design review makes them
        snapshot: () => call('design_check', { snapshot: true }, 'app'),
        fix: (text: string) =>
          call('design_apply', { ops: [{ op: 'setText', id: 'title', text }] }),
        restore: async () =>
          JSON.parse((await call('design_check', { restore: true }, 'app')).output) as unknown,
      }
    }
    const addSlide = () =>
      editor.mapDocument((d) => void d.pages.push({ ...createPage(), name: 'Mine' }))
    const mine = () => editor.doc.pages.some((page) => page.name === 'Mine')

    // before, between and after the run's two steps
    for (const at of [0, 1, 2]) {
      const run = await setup()
      await run.snapshot()
      if (at === 0) addSlide()
      await run.read()
      await run.fix('One')
      if (at === 1) addSlide()
      await run.read()
      await run.fix('Two')
      if (at === 2) addSlide()
      const now = editor.doc
      expect(await run.restore()).toEqual({ restored: false, reason: 'edited' })
      expect(editor.doc).toBe(now)
      expect(mine()).toBe(true)
    }

    // the person undid a step of the run, and put their own in its place
    const undone = await setup()
    await undone.snapshot()
    await undone.fix('One')
    editor.undo()
    addSlide()
    expect(await undone.restore()).toEqual({ restored: false, reason: 'edited' })
    expect(mine()).toBe(true)

    // the person is typing: their words are in no history step yet
    const typing = await setup()
    await typing.snapshot()
    await typing.fix('One')
    editor.beginGesture()
    editor.mapDocument((d) => void (d.pages[0]!.name = 'Typed'))
    expect(await typing.restore()).toEqual({ restored: false, reason: 'edited' })
    expect(editor.doc.pages[0]!.name).toBe('Typed')
    editor.endGesture()

    // fixes that changed nothing are no edit of the person's
    const idle = await setup()
    await idle.snapshot()
    await idle.fix('Before')
    expect(await idle.restore()).toEqual({ restored: false, reason: 'unchanged' })

    // what the person did before the snapshot is part of it
    const earlier = await setup()
    await earlier.fix('One')
    addSlide()
    await earlier.snapshot()
    await earlier.read()
    await earlier.fix('Two')
    expect(await earlier.restore()).toMatchObject({ restored: true })
    expect(mine()).toBe(true)
    expect(JSON.stringify(editor.doc.pages[0])).toContain('One')
  })
})
