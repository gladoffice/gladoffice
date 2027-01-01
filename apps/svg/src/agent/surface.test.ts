// SPDX-License-Identifier: Apache-2.0
import type { AgentContext, ToolExecution } from '@gladoffice/platform'
import { SAVE_THROUGH_WORKSPACE } from '@gladoffice/platform/agent-surface'
import { MAX_HISTORY_BYTES } from '@gladoffice/platform/history-size'
import { describe, expect, it, vi } from 'vitest'
import { boneWorldMatrices, partMatrix, poseAt } from '../bones/pose'
import { exportLottie } from '../io/lottie-export'
import { createBlankProject } from '../model/factories'
import { applyMatrix, getNodeWorldBBox } from '../model/geometry'
import { Editor } from '../store/editor.svelte'
import { createSvgAgentSurface, type SvgSurfaceOptions } from './surface'
import { registerLocale } from '../i18n'
import { createImage, createRect } from '../model/factories'
import { AddNodeCommand } from '../store/structure-commands'
import type { ShapeNode } from '../model/types'
import { newShapeNode } from '../shapes/shape-path'

// counts the agent's loads of the shape gallery, and runs `before` while one is pending
const galleryLoads = vi.hoisted(() => ({ count: 0, before: undefined as (() => void) | undefined }))
vi.mock('./shape-ops', async (original) => {
  const actual = await original<typeof import('./shape-ops')>()
  return {
    ...actual,
    importShapeKit: async () => {
      galleryLoads.count += 1
      galleryLoads.before?.()
      return actual.importShapeKit()
    },
  }
})

// jsdom has no module workers: importVector's pages are read in the test, PDFium from disk
vi.mock('../io/vector-run', async () => {
  const [{ vectorDrawings }, { testPdfium }] = await Promise.all([
    import('../io/vector-file'),
    import('../io/vector-testing'),
  ])
  return {
    runVectorImport: async (request: { bytes: Uint8Array; name: string; pages?: number[] }) =>
      vectorDrawings(await testPdfium(), request.bytes, request.name, request.pages),
  }
})

function setup(options: Partial<SvgSurfaceOptions> = {}) {
  const editor = new Editor({ project: createBlankProject() })
  const surface = createSvgAgentSurface({ editor, ...options })
  let calls = 0
  const begin = async (runId: string) => {
    await surface.inspect({})
    expect((await surface.beginRun({ runId, attachmentIds: [] })).ok).toBe(true)
  }
  const call = async (runId: string, name: string, input: Record<string, unknown>) => {
    const reply = await surface.execute({ runId, call: { id: `c${++calls}`, name, input } })
    if (!reply.ok) throw new Error(reply.message)
    return reply.value as ToolExecution
  }
  const end = (runId: string) => surface.endRun({ runId })
  return { editor, surface, begin, call, end }
}

describe('svg agent surface', () => {
  it('svg_apply adds, styles, aligns and animates shapes in one undo step', async () => {
    const { editor, surface, begin, call, end } = setup()
    const context = await surface.inspect({})
    expect(context.ok).toBe(true)
    const manifest = (context as { value: AgentContext }).value.manifest
    expect(manifest.domain).toBe('svg')
    // the editor prompt sends saving and exporting to the workspace tools
    expect(manifest.systemPrompt).toContain(SAVE_THROUGH_WORKSPACE)
    expect(manifest.systemPrompt).not.toContain('Never save, export')
    expect(manifest.tools.map((tool) => tool.name)).toEqual([
      'svg_read',
      'svg_apply',
      'guide',
      'svg_trace',
      'svg_asset_search',
      'svg_asset_insert',
    ])
    expect(manifest.readTools).toEqual(['svg_read', 'guide', 'svg_asset_search'])

    await begin('r1')
    const result = await call('r1', 'svg_apply', {
      ops: [
        { op: 'addRect', id: 'card', x: 100, y: 100, width: 200, height: 120 },
        { op: 'addEllipse', id: 'dot', cx: 500, cy: 300, rx: 20, ry: 20 },
        { op: 'setStyle', ids: ['card'], fill: '#ffeecc', stroke: { paint: '#333333', width: 2 } },
        { op: 'align', ids: ['card', 'dot'], to: 'top' },
        {
          op: 'setKeys',
          node: 'dot',
          property: 'x',
          keys: [
            { time: 0, value: 500, easing: 'easeInOutCubic' },
            { time: 1000, value: 700 },
          ],
        },
      ],
    })
    // the change list says what happened in the interface language, never the tool name
    expect(result).toMatchObject({ mutated: true, summary: 'Edited the drawing (5 operations)' })
    expect(JSON.parse(result.output)).toMatchObject({
      applied: true,
      created: ['card', 'dot'],
      changes: { added: ['card', 'dot'], tracks: 1 },
    })
    const project = editor.document.project
    expect(project.nodes.card!.fill).toEqual({ kind: 'solid', color: '#ffeecc' })
    expect(getNodeWorldBBox(project, 'dot').y).toBeCloseTo(100, 6)
    expect(project.tracks).toHaveLength(1)
    // the read tool sees what was written
    const read = JSON.parse((await call('r1', 'svg_read', {})).output)
    expect(read.tracks).toEqual([
      {
        node: 'dot',
        property: 'x',
        keys: [
          [0, 500, 'easeInOutCubic'],
          [1000, 700],
        ],
      },
    ])
    await end('r1')

    // one step of the editor's history: one Undo takes all of it back
    expect(editor.document.canUndo()).toBe(true)
    editor.document.undo()
    expect(editor.document.project.nodes).toEqual({})
    expect(editor.document.canUndo()).toBe(false)
    editor.document.redo()
    expect(Object.keys(editor.document.project.nodes)).toEqual(['card', 'dot'])
    // and the dock's Undo run does the same while it is the latest change
    expect(await surface.undoRun({ runId: 'r1' })).toEqual({ ok: true, value: 'undone' })
    expect(editor.document.project.nodes).toEqual({})
  })

  it('a rejected op names its index and usage and changes nothing (in the app)', async () => {
    const { editor, begin, call } = setup()
    await begin('r')
    const result = await call('r', 'svg_apply', {
      ops: [
        { op: 'addRect', id: 'a', x: 0, y: 0, width: 10, height: 10 },
        { op: 'setStyle', ids: ['b'], fill: '#000000' },
      ],
    })
    expect(result.isError).toBe(true)
    expect(result.summary).toBe('Drawing edit rejected')
    expect(JSON.parse(result.output)).toMatchObject({
      applied: false,
      failure: { index: 1, op: 'setStyle', reason: 'target_not_found' },
    })
    expect(editor.document.project.nodes).toEqual({})
    expect(editor.document.canUndo()).toBe(false)
  })

  it('svg_apply rigs a two-bone leg with IK and keys it', async () => {
    const { editor, surface, begin, call, end } = setup()
    await begin('leg')
    const result = await call('leg', 'svg_apply', {
      ops: [
        { op: 'addRect', id: 'thighPart', x: 395, y: 300, width: 10, height: 80 },
        { op: 'addRect', id: 'shinPart', x: 395, y: 380, width: 10, height: 80 },
        { op: 'addBone', id: 'hip', name: 'Hip', from: { x: 400, y: 300 } },
        {
          op: 'addBone',
          id: 'thigh',
          parent: 'hip',
          from: { x: 400, y: 300 },
          to: { x: 400, y: 380 },
        },
        {
          op: 'addBone',
          id: 'shin',
          parent: 'thigh',
          from: { x: 400, y: 380 },
          to: { x: 400, y: 460 },
        },
        { op: 'attach', ids: ['thighPart'], bone: 'thigh' },
        { op: 'attach', ids: ['shinPart'], bone: 'shin' },
        { op: 'addIk', bone: 'shin', id: 'legIk', target: 'foot' },
        { op: 'setTiming', duration: 1000 },
        {
          op: 'setKeys',
          bone: 'foot',
          property: 'x',
          keys: [
            { time: 0, value: 400 },
            { time: 500, value: 440, easing: 'easeInOutQuad' },
            { time: 1000, value: 400 },
          ],
        },
        {
          op: 'setKeys',
          bone: 'foot',
          property: 'y',
          keys: [
            { time: 0, value: 460 },
            { time: 500, value: 420 },
            { time: 1000, value: 460 },
          ],
        },
      ],
    })
    expect(JSON.parse(result.output)).toMatchObject({
      applied: true,
      created: expect.arrayContaining(['hip', 'thigh', 'shin', 'legIk', 'foot']),
    })
    const project = editor.document.project
    expect(project.ik).toEqual([
      expect.objectContaining({ id: 'legIk', boneIds: ['thigh', 'shin'], targetId: 'foot' }),
    ])
    // in the setup pose nothing moved; half-way the knee bends and the shin follows
    const pose0 = poseAt(project, 0)
    const pose500 = poseAt(project, 500)
    expect(pose500.foot).toMatchObject({ x: 440, y: 420 })
    expect(pose500.thigh!.rotation).not.toBeCloseTo(pose0.thigh!.rotation, 1)
    // the shin's tip reaches the keyed target, and the attached part goes with it
    const shin = boneWorldMatrices(project, pose500).get('shin')!
    const tip = applyMatrix(shin, { x: project.bones!.shin!.length, y: 0 })
    expect(tip.x).toBeCloseTo(440, 6)
    expect(tip.y).toBeCloseTo(420, 6)
    const part = partMatrix(project, 'shinPart', pose500)
    expect(applyMatrix(part, { x: 400, y: 460 }).x).toBeCloseTo(440, 6)
    await end('leg')
    // one step: the whole rig and its keys go with one Undo run
    expect(await surface.undoRun({ runId: 'leg' })).toEqual({ ok: true, value: 'undone' })
    expect(editor.document.project.bones ?? {}).toEqual({})
    expect(editor.document.project.nodes).toEqual({})
  })

  it('Undo run takes back every batch of a run, and only while it is the latest change', async () => {
    const { editor, surface, begin, call, end } = setup()
    await begin('a')
    await call('a', 'svg_apply', {
      ops: [{ op: 'addRect', id: 'one', x: 0, y: 0, width: 5, height: 5 }],
    })
    await call('a', 'svg_apply', {
      ops: [{ op: 'addRect', id: 'two', x: 9, y: 0, width: 5, height: 5 }],
    })
    await end('a')
    editor.selection.select(['one'])
    await begin('b')
    await call('b', 'svg_apply', { ops: [{ op: 'remove', ids: ['one'] }] })
    await end('b')
    // the deleted layer leaves the selection
    expect(editor.selection.selectedIds).toEqual([])
    expect(await surface.undoRun({ runId: 'a' })).toEqual({ ok: true, value: 'not-latest' })
    expect(await surface.undoRun({ runId: 'b' })).toEqual({ ok: true, value: 'undone' })
    expect(await surface.undoRun({ runId: 'a' })).toEqual({ ok: true, value: 'undone' })
    expect(editor.document.project.nodes).toEqual({})
  })

  it('a run whose first step left the undo history is not undone in part', async () => {
    const { editor, surface, begin, call, end } = setup()
    const size = MAX_HISTORY_BYTES / 2
    const ids = ['a', 'b', 'c']
    for (const id of ids) {
      const href = `data:,${id.repeat(size)}`
      editor.document.execute(AddNodeCommand({ ...createImage({ href }), id }))
    }
    await begin('heavy')
    for (const id of ids) await call('heavy', 'svg_apply', { ops: [{ op: 'remove', ids: [id] }] })
    await end('heavy')
    expect(await surface.undoRun({ runId: 'heavy' })).toEqual({ ok: true, value: 'gone' })
    expect(editor.document.project.nodes).toEqual({})
  })

  it('svg_apply setDocumentInfo is one history step and svg_read shows it', async () => {
    const { editor, surface, begin, call, end } = setup()
    expect(editor.document.isDirty()).toBe(false)
    await begin('info')
    const set = await call('info', 'svg_apply', {
      ops: [
        { op: 'setDocumentInfo', title: 'Harbour', authors: [{ name: 'Ada', role: 'artist' }] },
        { op: 'setDocumentInfo', license: 'CC0-1.0', language: ['en'] },
      ],
    })
    expect(set.isError).toBeFalsy()
    const info = {
      title: 'Harbour',
      authors: [{ name: 'Ada', role: 'artist' }],
      license: 'CC0-1.0',
      language: ['en'],
    }
    expect(editor.document.project.info).toEqual(info)
    expect(editor.document.isDirty()).toBe(true)
    const read = await call('info', 'svg_read', {})
    expect(JSON.parse(read.output).info).toEqual(info)
    // an Office-only field is refused with the reason, and nothing changes
    const refused = await call('info', 'svg_apply', {
      ops: [{ op: 'setDocumentInfo', subject: 'Boats' }],
    })
    expect(refused.isError).toBe(true)
    expect(refused.output).toContain('only Office documents and designs have it')
    // the same Info again is no change
    const same = await call('info', 'svg_apply', {
      ops: [{ op: 'setDocumentInfo', title: 'Harbour' }],
    })
    expect(JSON.parse(same.output)).toMatchObject({ applied: true, changed: false })
    await end('info')
    expect(await surface.undoRun({ runId: 'info' })).toEqual({ ok: true, value: 'undone' })
    expect(editor.document.project.info).toBeUndefined()
  })

  it('svg_read offers a picture only when the model reads pictures', async () => {
    const picture = vi.fn(async () => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]))
    let reads = false
    const { surface, begin, call } = setup({ picture, pictures: () => reads })
    const schema = async () => {
      const context = await surface.inspect({})
      const tool = (context as { value: AgentContext }).value.manifest.tools[0]!
      return tool.inputSchema as { properties: Record<string, unknown> }
    }
    expect((await schema()).properties.picture).toBeUndefined()
    reads = true
    expect((await schema()).properties.picture).toBeDefined()
    await begin('p')
    const result = await call('p', 'svg_read', { picture: true, time: 250 })
    expect(picture).toHaveBeenCalledWith(expect.objectContaining({ width: 800 }), 250, 1568)
    expect(result.images).toEqual([{ base64: 'iVBORw0KGgo=', mime: 'image/png' }])
    // an unknown layer is a tool error naming it
    const missing = await call('p', 'svg_read', { ids: ['nope'] })
    expect(missing).toMatchObject({ isError: true, output: 'no layer "nope"' })
  })

  it('guide answers a topic and the context outlines the drawing with the selection', async () => {
    const { editor, surface, begin, call } = setup()
    editor.document.replaceProject({ ...editor.document.project, name: 'x' }, true)
    await begin('g')
    const guide = await call('g', 'guide', { topic: 'bones' })
    expect(guide.output).toContain('addIk')
    expect(guide.output).toContain('walk cycle')
    await call('g', 'svg_apply', {
      ops: [{ op: 'addEllipse', id: 'sun', name: 'Sun', cx: 1, cy: 1, rx: 1, ry: 1 }],
    })
    await surface.endRun({ runId: 'g' })
    editor.selection.select(['sun'])
    const context = await surface.inspect({})
    const value = (context as { value: AgentContext }).value
    expect(value.selection?.summary).toBe('Sun')
    expect(JSON.parse(value.document)).toMatchObject({
      layers: [{ id: 'sun', name: 'Sun' }],
      selection: { layers: ['sun'] },
      playhead: 0,
    })
  })

  it('the change list names each step in the interface language, never by tool name', async () => {
    const { editor, begin, call } = setup()
    // a stand-in German dictionary, registered before the editor switches to it
    registerLocale('de', {
      'agent.edited': 'Zeichnung bearbeitet ({count})',
      'agent.read': 'Zeichnung gelesen',
      'agent.readGuide': 'Anleitung gelesen',
    })
    await editor.setLang('de')
    await begin('s')
    const steps = [
      await call('s', 'svg_read', {}),
      await call('s', 'guide', { topic: 'shapes' }),
      await call('s', 'svg_apply', {
        ops: [{ op: 'addRect', id: 'a', x: 0, y: 0, width: 1, height: 1 }],
      }),
    ].map((step) => step.summary)
    expect(steps).toEqual(['Zeichnung gelesen', 'Anleitung gelesen', 'Zeichnung bearbeitet (1)'])
  })
})

describe('svg agent and attached pictures', () => {
  const PNG =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  const files: Record<string, { name: string; bytes: Uint8Array }> = {
    a: { name: 'logo.png', bytes: Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0)) },
    b: { name: 'art.png', bytes: new TextEncoder().encode('<svg onload="x()"/>') },
  }
  const attached = (runId: string, ids: string[]) => {
    const setUp = setup({
      readAttachment: async ({ attachmentId }) => ({ ok: true, value: files[attachmentId]! }),
    })
    return {
      ...setUp,
      begin: async () => {
        await setUp.surface.inspect({})
        expect((await setUp.surface.beginRun({ runId, attachmentIds: ids })).ok).toBe(true)
      },
    }
  }

  it('addImage embeds an attached picture as its data URL', async () => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }))
    const { editor, begin, call } = attached('r', ['a'])
    await begin()
    const result = await call('r', 'svg_apply', {
      ops: [
        { op: 'addImage', id: 'logo', href: 'attachment:0', x: 0, y: 0, width: 80, height: 80 },
      ],
    })
    expect(result.isError, result.output).toBeFalsy()
    expect(editor.document.project.nodes.logo).toMatchObject({
      type: 'image',
      href: `data:image/png;base64,${PNG}`,
    })
    vi.unstubAllGlobals()
  })

  it('addImage refuses an attachment that is not a picture', async () => {
    const { editor, begin, call } = attached('r', ['a', 'b'])
    await begin()
    const before = editor.document.project
    const result = await call('r', 'svg_apply', {
      ops: [
        { op: 'addRect', id: 'card', x: 0, y: 0, width: 10, height: 10 },
        { op: 'addImage', href: 'attachment:1', x: 0, y: 0, width: 80, height: 80 },
      ],
    })
    expect(result.isError).toBe(true)
    expect(JSON.parse(result.output).failure).toMatchObject({ index: 1, op: 'addImage' })
    expect(result.output).toContain('is not a PNG, JPEG or WebP picture')
    expect(editor.document.project).toBe(before)
  })

  it('importLottie replaces the drawing with an attached Lottie file in one undo step', async () => {
    const lottie = exportLottie({ ...createBlankProject(), width: 320, height: 240 }).lottie
    files.c = { name: 'intro.json', bytes: new TextEncoder().encode(JSON.stringify(lottie)) }
    const { editor, begin, call } = attached('r', ['c'])
    await begin()
    const before = editor.document.project
    const result = await call('r', 'svg_apply', {
      ops: [{ op: 'importLottie', file: 'attachment:0' }],
    })
    expect(result.isError, result.output).toBeFalsy()
    expect(editor.document.project).toMatchObject({ width: 320, height: 240, name: before.name })
    editor.document.undo()
    expect(editor.document.project).toBe(before)
  })

  it('importVector replaces the drawing with a page of an attached .ai in one undo step', async () => {
    const { testPdf } = await import('../io/vector-testing')
    files.c = { name: 'logo.ai', bytes: await testPdf('0 0 10 10 re f', '1 0 0 rg 0 0 50 50 re f') }
    const { editor, begin, call } = attached('r', ['c'])
    await begin()
    const before = editor.document.project
    const result = await call('r', 'svg_apply', {
      ops: [{ op: 'importVector', file: 'attachment:0', page: 2 }],
    })
    expect(result.isError, result.output).toBeFalsy()
    expect(editor.document.project).toMatchObject({ width: 200, height: 100, name: before.name })
    editor.document.undo()
    expect(editor.document.project).toBe(before)
  })

  it('addImage takes an attachment under any accepted spelling of the op', async () => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }))
    const { editor, begin, call } = attached('r', ['a'])
    await begin()
    const result = await call('r', 'svg_apply', {
      ops: [{ op: 'add_image', id: 'logo', href: 'attachment:0', x: 0, y: 0, width: 8, height: 8 }],
    })
    expect(result.isError, result.output).toBeFalsy()
    expect(editor.document.project.nodes.logo).toMatchObject({
      href: `data:image/png;base64,${PNG}`,
    })
    vi.unstubAllGlobals()
  })

  it('a Stop while an attached picture decodes adds nothing', async () => {
    const { editor, surface, begin } = attached('r', ['a'])
    await begin()
    vi.stubGlobal('createImageBitmap', async () => {
      surface.abortRun()
      return { width: 1, height: 1, close() {} }
    })
    const before = editor.document.project
    const reply = await surface.execute({
      runId: 'r',
      call: {
        id: 's',
        name: 'svg_apply',
        input: { ops: [{ op: 'addImage', href: 'attachment:0', x: 0, y: 0, width: 8, height: 8 }] },
      },
    })
    expect(reply.ok && !reply.value.isError).toBe(false)
    expect(editor.document.project).toBe(before)
    vi.unstubAllGlobals()
  })

  it('the gallery loads for a drawing or a batch with shapes, never for one without', async () => {
    const box = createRect({ id: 'box', width: 40, height: 20 })
    const { editor, begin, call } = setup()
    editor.document.replaceProject(
      { ...createBlankProject(), nodes: { box }, rootIds: ['box'] },
      true,
    )
    galleryLoads.count = 0
    await begin('r')
    const rect = await call('r', 'svg_apply', { ops: [{ op: 'update', id: 'box', width: 120 }] })
    expect(rect.isError, rect.output).toBeFalsy()
    expect(editor.document.project.nodes.box).toMatchObject({ width: 120 })
    expect(galleryLoads.count).toBe(0)
    // a copy of a shape that takes a rectangle's id is updated as the shape it is
    const star: ShapeNode = newShapeNode(
      'star-5',
      { x: 0, y: 0, width: 50, height: 50 },
      { id: 'star' },
    )
    editor.document.replaceProject(
      { ...createBlankProject(), nodes: { star, box }, rootIds: ['star', 'box'] },
      true,
    )
    await call('r', 'svg_read', {})
    const reused = await call('r', 'svg_apply', {
      ops: [
        { op: 'remove', ids: ['box'] },
        { op: 'duplicate', id: 'star', newId: 'box' },
        { op: 'update', id: 'box', width: 80 },
      ],
    })
    expect(reused.isError, reused.output).toBeFalsy()
    expect(editor.document.project.nodes.box).toMatchObject({ type: 'shape', width: 80 })
    expect(galleryLoads.count).toBe(1)
  })

  it('a Stop while the shape gallery loads adds nothing', async () => {
    const { editor, surface, begin } = setup()
    await begin('r')
    galleryLoads.before = () => surface.abortRun()
    const before = editor.document.project
    const reply = await surface.execute({
      runId: 'r',
      call: {
        id: 's',
        name: 'svg_apply',
        input: { ops: [{ op: 'addShape', shapeId: 'star-5', x: 0, y: 0, width: 50, height: 50 }] },
      },
    })
    galleryLoads.before = undefined
    expect(reply.ok && !reply.value.isError).toBe(false)
    expect(editor.document.project).toBe(before)
  })
})
