// SPDX-License-Identifier: Apache-2.0
// The agent's slide master and layout ops (docs/spec/agent-editors.md, Slide masters and layouts).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Reply } from '@gladoffice/platform'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { layoutElements, layoutsOf } from '../layouts/layouts'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument, Template, TextElement } from '../types'
import { createDocument, createLine, createPage, docFromTemplate } from '../utils/factory'
import { applyDesignOps, designOpCatalogBody } from './design-ops'
import { destructiveDesignCall } from './destructive'
import { applyMasterOp, describeMasters, hasMasters } from './master-ops'
import { createArtboardAgentSurface } from './surface'

const TEMPLATES = join(__dirname, '../../../templates/templates')
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

/** a template deck: its masters are derived from its slides */
const template = (id = 'presentation-neighbour-paws-g31352') => {
  const doc = docFromTemplate(
    JSON.parse(readFileSync(join(TEMPLATES, `${id}.json`), 'utf8')) as Template,
  )
  doc.kind = 'deck'
  return doc
}

/** a deck made with New Slide: a title slide and two Title and Content slides (blank master) */
function blankDeck(): ArtboardDocument {
  const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  const layouts = layoutsOf(doc)
  const slide = (layout: string, id: string) => {
    const l = layouts.find((x) => x.id === layout)!
    return {
      ...createPage(),
      id,
      layout,
      elements: layoutElements(l).map((el) =>
        el.type === 'text' ? { ...el, text: `${id} ${el.placeholder}` } : el,
      ),
    }
  }
  doc.pages = [
    slide('title-slide', 's0'),
    slide('title-content', 's1'),
    slide('title-content', 's2'),
  ]
  return doc
}

const run = (doc: ArtboardDocument, ops: unknown[]) => {
  const out = applyDesignOps(doc, ops)
  if ('failure' in out) throw new Error(`${out.failure.op}: ${out.failure.error}`)
  return out
}
const refusal = (doc: ArtboardDocument, ops: unknown[]) => {
  const out = applyDesignOps(doc, ops)
  if (!('failure' in out)) throw new Error('not refused')
  return out.failure.error
}
const titleOf = (els: { type: string }[]) =>
  els.find((e): e is TextElement => e.type === 'text' && (e as TextElement).placeholder === 'title')

describe('slide master and layout ops', () => {
  it('design_read masters lists the master and layouts with their placeholders', () => {
    const doc = blankDeck()
    const masters = describeMasters(doc)
    expect(masters[0]).toMatchObject({ index: 0, kind: 'master', name: 'Slide Master' })
    const layouts = masters.filter((m) => m.kind === 'layout')
    expect(layouts.map((m) => m.layout)).toEqual(layoutsOf(doc).map((l) => l.id))
    const tc = layouts.find((m) => m.layout === 'title-content')!
    expect(tc.slides).toEqual([1, 2])
    expect(tc.elements.map((e) => e.placeholder)).toEqual(['title', 'body'])
    expect(tc.elements[0]).toMatchObject({ type: 'text', x: expect.any(Number) })
    // a template deck shows the masters derived from its design
    const derived = describeMasters(template())
    expect(derived[0]!.id).toBe('glad-master-page')
    expect(derived.some((m) => m.kind === 'layout' && m.slides!.length > 0)).toBe(true)
  })

  it("a blank deck's masters keep their ids from read to apply", () => {
    const doc = blankDeck()
    const first = describeMasters(doc)
    expect(describeMasters(doc)).toEqual(first)
    const title = first[0]!.elements.find((e) => e.placeholder === 'title')!
    const { doc: after } = run(doc, [
      { op: 'editMasters', ops: [{ op: 'move', id: title.id, y: 20 }] },
    ])
    const master = after.masters!.find((m) => m.kind === 'master')!
    expect(master.page.id).toBe(first[0]!.id)
    expect(master.page.elements.find((e) => e.id === title.id)!.y).toBe(20)
  })

  it('editMasters adds a logo to the master and every slide shows it', () => {
    const doc = template()
    const { doc: after, records } = run(doc, [
      {
        op: 'editMasters',
        ops: [
          {
            op: 'addElement',
            page: 0,
            element: {
              type: 'shape',
              id: 'logo',
              x: 1760,
              y: 40,
              width: 120,
              height: 120,
              fill: '#e4572e',
            },
          },
        ],
      },
    ])
    expect(records[0]).toMatchObject({ op: 'editMasters', records: [{ created: 'logo' }] })
    const master = after.masters!.find((m) => m.kind === 'master')!
    expect(master.page.elements.some((e) => e.id === 'logo')).toBe(true)
    for (const [i, page] of after.pages.entries()) {
      const lp = after.masters!.find((m) => m.kind === 'layout' && m.layout === page.layout)
      if (lp?.hidesMaster) continue
      const copy = page.elements.find((e) => e.master && e.type === 'shape' && e.x === 1760)
      expect(copy, `slide ${i}`).toMatchObject({ locked: true, width: 120 })
    }
  })

  it("editMasters changes the default title font and the slides' titles follow", () => {
    const doc = blankDeck()
    const title = describeMasters(doc)[0]!.elements.find((e) => e.placeholder === 'title')!
    const { doc: after } = run(doc, [
      {
        op: 'editMasters',
        ops: [{ op: 'updateElement', id: title.id, set: { fontFamily: 'Lora' } }],
      },
    ])
    for (const lp of after.masters!.filter((m) => m.kind === 'layout'))
      expect(titleOf(lp.page.elements)?.fontFamily ?? 'Lora').toBe('Lora')
    for (const page of after.pages) expect(titleOf(page.elements)!.fontFamily).toBe('Lora')
    // the text the slides had stays
    expect(titleOf(after.pages[1]!.elements)!.text).toBe('s1 title')
  })

  it('editMasters moves a layout placeholder and the slides on it follow', () => {
    const doc = blankDeck()
    const tc = describeMasters(doc).find((m) => m.layout === 'title-content')!
    const body = tc.elements.find((e) => e.placeholder === 'body')!
    const { doc: after } = run(doc, [
      { op: 'editMasters', ops: [{ op: 'move', id: body.id, x: 300, y: 400 }] },
    ])
    const bodyOf = (i: number) =>
      after.pages[i]!.elements.find((e) => (e as TextElement).placeholder === 'body')!
    expect([bodyOf(1).x, bodyOf(1).y]).toEqual([300, 400])
    expect([bodyOf(2).x, bodyOf(2).y]).toEqual([300, 400])
    // the title slide is on another layout
    expect(after.pages[0]!.elements.map((e) => [e.x, e.y])).toEqual(
      doc.pages[0]!.elements.map((e) => [e.x, e.y]),
    )
    expect(layoutsOf(after).find((l) => l.id === 'title-content')!.placeholders[1]).toMatchObject({
      role: 'body',
      x: 300,
      y: 400,
    })
  })

  it('editMasters refuses ops that are not element ops', () => {
    const doc = blankDeck()
    expect(refusal(doc, [{ op: 'editMasters', ops: [{ op: 'addPage' }] }])).toMatch(
      /editMasters ops\[0\]: addPage .*not taken/,
    )
    expect(
      refusal(doc, [{ op: 'editMasters', ops: [{ op: 'removeElement', id: 'nope' }] }]),
    ).toMatch(/^editMasters ops\[0\] \(removeElement\): /)
  })

  it('addLayout renameLayout and removeLayout change the layouts slides can use', () => {
    const doc = blankDeck()
    const { doc: added, records } = run(doc, [
      { op: 'addLayout', name: 'Quote', placeholders: ['title', 'body'] },
      { op: 'addLayout', name: 'Wide copy', copy: 'Title and Content' },
    ])
    expect(records.map((r) => r.created)).toEqual(['custom-1', 'custom-2'])
    const quote = added.masters!.find((m) => m.layout === 'custom-1')!
    expect(quote.page.elements.map((e) => (e as TextElement).placeholder)).toEqual([
      'title',
      'body',
    ])
    expect(layoutsOf(added).map((l) => l.id)).toContain('custom-2')
    // a slide goes on the new layout
    const { doc: moved } = run(added, [
      { op: 'setSlideLayout', page: 2, layout: 'Quote' },
      { op: 'renameLayout', layout: 'custom-1', name: 'Big quote' },
      { op: 'removeLayout', layout: 'Wide copy' },
    ])
    expect(moved.pages[2]!.layout).toBe('custom-1')
    expect(layoutsOf(moved).find((l) => l.id === 'custom-1')!.name).toBe('Big quote')
    expect(layoutsOf(moved).some((l) => l.id === 'custom-2')).toBe(false)
    expect(moved.masters!.some((m) => m.layout === 'custom-2')).toBe(false)
  })

  it('removeLayout refuses a layout slides are on', () => {
    expect(refusal(blankDeck(), [{ op: 'removeLayout', layout: 'title-content' }])).toMatch(
      /slides 1, 2 are on it/,
    )
    expect(refusal(blankDeck(), [{ op: 'renameLayout', layout: 'nope', name: 'x' }])).toMatch(
      /no layout "nope"/,
    )
  })

  it('master ops refuse a document that is not a deck', () => {
    const doc = createDocument({ width: 1080, height: 1080 })
    expect(refusal(doc, [{ op: 'addLayout', name: 'X' }])).toMatch(/only a deck/)
  })
})

describe('master ops keep the rest of the deck right', () => {
  const logo = (id: string, x = 1700) => ({
    op: 'addElement',
    page: 0,
    element: { type: 'shape', id, x, y: 40, width: 100, height: 100 },
  })

  it('the destructive check counts element removals inside editMasters', () => {
    const ids = Array.from({ length: 10 }, (_, i) => `m${i}`)
    const { doc } = run(blankDeck(), [{ op: 'editMasters', ops: ids.map((id) => logo(id)) }])
    const removals = ids.map((id) => ({ op: 'removeElement', id }))
    expect(
      destructiveDesignCall('design_apply', { ops: [{ op: 'editMasters', ops: removals }] }, doc),
    ).toEqual({ kind: 'delete-content', count: 10, unit: 'elements' })
    // the alias counts as what it stands for
    expect(
      destructiveDesignCall(
        'design_apply',
        { ops: [{ op: 'editMasters', ops: ids.map((id) => ({ op: 'deleteElement', id })) }] },
        doc,
      ),
    ).toMatchObject({ kind: 'delete-content', count: 10 })
    // a deleted layout takes its elements with it
    const { doc: busy } = run(blankDeck(), [{ op: 'addLayout', name: 'Busy' }])
    const page = busy.masters!.find((m) => m.name === 'Busy')!.page.id
    const { doc: big } = run(busy, [
      { op: 'editMasters', ops: ids.map((id) => ({ ...logo(id), page })) },
    ])
    expect(
      destructiveDesignCall('design_apply', { ops: [{ op: 'removeLayout', layout: 'Busy' }] }, big),
    ).toMatchObject({ kind: 'delete-content', count: 11 })
  })

  it('a slide on no layout takes the master shapes too', () => {
    const { doc } = run(blankDeck(), [
      { op: 'addLayout', name: 'Quote' },
      { op: 'addPage', name: 'loose' },
      { op: 'editMasters', ops: [logo('logo')] },
    ])
    const loose = doc.pages.find((p) => p.name === 'loose')!
    expect(loose.layout).toBeUndefined()
    expect(loose.elements.some((e) => e.master && e.x === 1700)).toBe(true)
  })

  it('a deck whose layouts are a PowerPoint file adds and deletes layouts', () => {
    const { doc: withMasters } = run(blankDeck(), [{ op: 'addLayout', name: 'Spare' }])
    // layout ids as an import gives them: the parts' paths (the save writes the parts)
    const opened = {
      ...withMasters,
      masters: withMasters.masters!.map((m) =>
        m.kind === 'layout' ? { ...m, layout: `ppt/slideLayouts/slideLayout${m.layout}.xml` } : m,
      ),
    }
    const added = run(opened, [{ op: 'addLayout', name: 'X' }]).doc
    expect(added.masters).toHaveLength(opened.masters.length + 1)
    const spare = opened.masters.find((m) => m.name === 'Spare')!.layout!
    expect(run(opened, [{ op: 'removeLayout', layout: spare }]).doc.masters).toHaveLength(
      opened.masters.length - 1,
    )
  })

  it("a slide put on a layout shows the layout's shapes and placeholder fonts", () => {
    const { doc } = run(blankDeck(), [
      { op: 'addLayout', name: 'Quote', placeholders: ['title', 'body'] },
    ])
    const quote = describeMasters(doc).find((m) => m.layout === 'custom-1')!
    const body = quote.elements.find((e) => e.placeholder === 'body')!
    const { doc: after } = run(doc, [
      {
        op: 'editMasters',
        ops: [
          { ...logo('mark', 20), page: quote.index },
          { op: 'updateElement', id: body.id, set: { fontFamily: 'Lora' } },
        ],
      },
      { op: 'setSlideLayout', page: 0, layout: 'custom-1' },
    ])
    const slide = after.pages[0]!
    expect(slide.layout).toBe('custom-1')
    expect(slide.elements.some((e) => e.master && e.x === 20)).toBe(true)
    // the title slide had no body: the new one takes the layout's font
    const added = slide.elements.find((e) => (e as TextElement).placeholder === 'body')
    expect((added as TextElement).fontFamily).toBe('Lora')
  })

  it('a master background picture reaches the slides and hiding graphics hides the master', () => {
    const { doc } = run(blankDeck(), [
      {
        op: 'editMasters',
        ops: [logo('logo'), { op: 'setBackground', page: 0, picture: { src: PNG } }],
      },
    ])
    for (const page of doc.pages) expect(page.backgroundImage?.src).toBe(PNG)
    expect(describeMasters(doc)[0]!.backgroundPicture).toBeTruthy()
    const tc = describeMasters(doc).find((m) => m.layout === 'title-content')!
    const { doc: hidden } = run(doc, [
      { op: 'editMasters', ops: [{ op: 'setBackground', page: tc.index, hideGraphics: true }] },
    ])
    expect(hidden.masters!.find((m) => m.layout === 'title-content')!.hidesMaster).toBe(true)
    expect(hidden.pages[1]!.elements.some((e) => e.master)).toBe(false)
    expect(hidden.pages[0]!.elements.some((e) => e.master)).toBe(true)
  })

  it('a copied layout keeps its connectors glued to the copies', () => {
    const { doc } = run(blankDeck(), [
      { op: 'editMasters', ops: [{ ...logo('tbox', 300), page: 1 }] },
    ])
    const wire = Object.assign(createLine({ x: 0, y: 0, width: 100, height: 100 }), {
      id: 'wire',
      connector: { kind: 'straight' as const, start: { id: 'tbox', site: 0 } },
    })
    doc.masters!.find((m) => m.layout === 'title-slide')!.page.elements.push(wire)
    const { doc: copied } = run(doc, [{ op: 'addLayout', name: 'Copy', copy: 'title-slide' }])
    const copy = copied.masters!.find((m) => m.layout === 'custom-1')!
    // it says which layout it was copied from, and which element is the copy of which
    const from = copied.masters!.find((m) => m.layout === 'title-slide')!
    expect(copy.copyOf!.id).toBe(from.id)
    expect(from.page.elements.map((e) => copy.copyOf!.elements[e.id])).toEqual(
      copy.page.elements.map((e) => e.id),
    )
    expect(parseGladOfficeFile(serializeDoc(copied)).masters).toEqual(copied.masters)
    const broken = structuredClone(copied)
    broken.masters!.find((m) => m.id === copy.id)!.copyOf = { id: 'x', elements: [1] } as never
    const read = parseGladOfficeFile(serializeDoc(broken)).masters!
    expect(read).toHaveLength(copied.masters!.length)
    expect(read.find((m) => m.id === copy.id)!.copyOf).toBeUndefined()
    const line = copy.page.elements.find((e) => e.type === 'line')!
    const box = copy.page.elements.find((e) => e.type === 'shape' && e.x === 300)!
    expect(box.id).not.toBe('tbox')
    expect(line.type === 'line' && line.connector?.start?.id).toBe(box.id)
  })

  it('editMasters refuses what would break the deck or act elsewhere', () => {
    const deck = blankDeck()
    // an element the design check refuses on a master page
    expect(
      refusal(deck, [
        {
          op: 'editMasters',
          ops: [
            {
              op: 'addElement',
              page: 1,
              element: {
                type: 'group',
                id: 'empty',
                x: 0,
                y: 0,
                width: 10,
                height: 10,
                children: [],
              },
            },
          ],
        },
      ]),
    ).toMatch(/group/)
    for (const inner of [
      { op: 'makeRamp', color: '#336699' },
      { op: 'setLink', id: 'glad-master-0', link: { page: 0 } },
    ])
      expect(refusal(deck, [{ op: 'editMasters', ops: [inner] }])).toMatch(/not taken/)
    // an inner failure keeps its facts
    const out = applyDesignOps(deck, [
      { op: 'editMasters', ops: [{ op: 'setBackground', page: 99, fill: '#ffffff' }] },
    ])
    expect('failure' in out && out.failure).toMatchObject({ reason: 'out_of_range' })
    // inner ops take aliases and refuse fields they do not have
    const { doc } = run(deck, [{ op: 'editMasters', ops: [logo('x')] }])
    expect(
      run(doc, [
        { op: 'editMasters', ops: [{ op: 'deleteElement', id: 'x' }] },
      ]).doc.masters![0]!.page.elements.some((e) => e.id === 'x'),
    ).toBe(false)
    expect(
      refusal(doc, [{ op: 'editMasters', ops: [{ op: 'move', id: 'x', x: 1, colour: 'red' }] }]),
    ).toMatch(/unknown field "colour"/)
    // bounded input
    expect(
      refusal(deck, [{ op: 'addLayout', name: 'Two bodies', placeholders: ['body', 'body'] }]),
    ).toMatch(/once/)
    expect(
      refusal(deck, [
        { op: 'editMasters', ops: Array.from({ length: 201 }, (_, i) => logo(`n${i}`)) },
      ]),
    ).toMatch(/ops/)
  })

  it('a layout id goes before a layout name, and an ambiguous name is refused', () => {
    const { doc, records } = run(blankDeck(), [
      { op: 'renameLayout', layout: 'title-slide', name: 'custom-1' },
      { op: 'addLayout', name: 'Fresh' },
      { op: 'setSlideLayout', page: 2, layout: 'custom-1' },
    ])
    expect(records[1]!.created).toBe('custom-1')
    expect(doc.pages[2]!.layout).toBe('custom-1')
    const { doc: twins } = run(doc, [{ op: 'renameLayout', layout: 'Fresh', name: 'Same' }])
    const again = run(twins, [{ op: 'addLayout', name: 'Same' }]).doc
    expect(refusal(again, [{ op: 'renameLayout', layout: 'Same', name: 'X' }])).toMatch(/ambiguous/)
    // setSlideLayout says the name is ambiguous, as a refusal of its own kind
    const out = applyDesignOps(again, [{ op: 'setSlideLayout', page: 0, layout: 'Same' }])
    expect('failure' in out && out.failure).toMatchObject({ reason: 'op_rejected' })
    expect('failure' in out && out.failure.error).toMatch(/two layouts are named "Same"/)
  })

  it('a rename to a name another layout has is refused', () => {
    expect(
      refusal(blankDeck(), [
        { op: 'renameLayout', layout: 'title-slide', name: 'title and content' },
      ]),
    ).toMatch(/another layout is named "title and content"/)
    // its own name, in another case, is fine
    expect(
      run(blankDeck(), [{ op: 'renameLayout', layout: 'title-slide', name: 'TITLE SLIDE' }]).doc,
    ).toBeTruthy()
  })

  it('Reset Background on a layout shows the master shapes again', () => {
    const { doc } = run(blankDeck(), [
      {
        op: 'editMasters',
        ops: [
          logo('logo'),
          { op: 'setBackground', page: 'glad-layout-title-content-page', hideGraphics: true },
        ],
      },
    ])
    expect(doc.masters!.find((m) => m.layout === 'title-content')!.hidesMaster).toBe(true)
    const { doc: reset } = run(doc, [
      {
        op: 'editMasters',
        ops: [{ op: 'setBackground', page: 'glad-layout-title-content-page', reset: true }],
      },
    ])
    expect(reset.masters!.find((m) => m.layout === 'title-content')!.hidesMaster).toBeUndefined()
    expect(reset.pages[1]!.elements.some((e) => e.master && e.x === 1700)).toBe(true)
  })

  it('editMasters keeps a master page an inner op replaced, and refuses form controls', () => {
    const doc = blankDeck()
    const replaced = { ...createPage('#123456'), id: 'glad-master-page' }
    // a stand-in runner that replaces the page, as a relaid-out page is (relayIn)
    const editing = {
      catalog: designOpCatalogBody,
      run: (view: ArtboardDocument) => {
        view.pages[0] = replaced
        return { records: [] }
      },
    }
    const op = { op: 'editMasters' as const, ops: [{ op: 'setFill', page: 0, fill: '#123456' }] }
    applyMasterOp(doc, op, editing)
    expect(doc.masters![0]!.page).toBe(replaced)
    expect(
      refusal(blankDeck(), [
        { op: 'editMasters', ops: [{ op: 'addFormControl', page: 0, control: 'text' }] },
      ]),
    ).toMatch(/addFormControl is not taken/)
  })

  it('a document without a kind that reads as a deck has masters too', () => {
    const doc = blankDeck()
    delete doc.kind
    expect(hasMasters(doc)).toBe(true)
    expect(describeMasters(doc)[0]!.kind).toBe('master')
    expect(hasMasters(createDocument({ width: 1080, height: 1080 }))).toBe(false)
  })
})

describe('master ops through the agent surface', () => {
  beforeEach(() => editor.loadDoc(createDocument({ width: 100, height: 100 })))

  const value = <T>(reply: Reply<T>): T => {
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return reply.value
  }
  async function surface(doc: ArtboardDocument, runId: string) {
    editor.loadDoc(doc)
    const agent = createArtboardAgentSurface()
    await agent.inspect({})
    value(await agent.beginRun({ runId, attachmentIds: [] }))
    const call = async (name: string, input: Record<string, unknown>) =>
      value(await agent.execute({ runId, call: { id: name, name, input } }))
    return { agent, call }
  }

  it('master ops through the surface are one undo step', async () => {
    const { agent, call } = await surface(blankDeck(), 'masters')
    const read = await call('design_read', { masters: true })
    const { masters } = JSON.parse(read.output) as { masters: ReturnType<typeof describeMasters> }
    expect(masters[0]!.kind).toBe('master')
    const before = serializeDoc(editor.doc)
    const past = editor.past.length
    const title = masters[0]!.elements.find((e) => e.placeholder === 'title')!
    const result = await call('design_apply', {
      ops: [
        {
          op: 'editMasters',
          ops: [{ op: 'updateElement', id: title.id, set: { fontFamily: 'Lora' } }],
        },
        { op: 'addLayout', name: 'Quote' },
      ],
    })
    expect(result.isError, result.output).toBeFalsy()
    // one step in the history, before the run ends and merges its steps
    expect(editor.past.length).toBe(past + 1)
    expect(titleOf(editor.doc.pages[1]!.elements)!.fontFamily).toBe('Lora')
    expect(editor.doc.masters!.some((m) => m.layout === 'custom-1')).toBe(true)
    value(await agent.endRun({ runId: 'masters' }))
    expect(value(await agent.undoRun({ runId: 'masters' }))).toBe('undone')
    expect(serializeDoc(editor.doc)).toBe(before)
  })

  it('a layout rename keeps the slides as they are', async () => {
    const { doc } = run(blankDeck(), [{ op: 'addLayout', name: 'Quote' }])
    const { call } = await surface(doc, 'rename')
    const pages = editor.doc.pages
    const result = await call('design_apply', {
      ops: [{ op: 'renameLayout', layout: 'custom-1', name: 'Big quote' }],
    })
    expect(result.isError, result.output).toBeFalsy()
    editor.doc.pages.forEach((page, i) => expect(page).toBe(pages[i]))
  })

  it('a master read too large at once lists the pages, and a page is read alone', async () => {
    const { doc } = run(blankDeck(), [
      {
        op: 'editMasters',
        ops: [
          {
            op: 'addElement',
            page: 2,
            element: { type: 'text', id: 'long', text: 'word '.repeat(10_000), x: 0, y: 0 },
          },
        ],
      },
    ])
    const { call } = await surface(doc, 'big')
    const whole = JSON.parse((await call('design_read', { masters: true })).output) as {
      masters: { index: number; elements: unknown }[]
      note?: string
    }
    expect(whole.note).toMatch(/page/)
    expect(whole.masters.every((m) => typeof m.elements === 'number')).toBe(true)
    const one = JSON.parse((await call('design_read', { masters: true, page: 1 })).output) as {
      masters: { index: number }[]
    }
    expect(one.masters.map((m) => m.index)).toEqual([1])
    // a master page by its id too; another value says what page takes
    const byId = JSON.parse(
      (await call('design_read', { masters: true, page: 'glad-master-page' })).output,
    ) as { masters: { index: number }[] }
    expect(byId.masters.map((m) => m.index)).toEqual([0])
    const wrong = await call('design_read', { masters: true, page: 'nope' })
    expect(wrong.isError).toBe(true)
    expect(wrong.output).toMatch(/0-based master page index or its page id/)
  })
})
