// SPDX-License-Identifier: Apache-2.0
import {
  addChart,
  setSlideAnimations,
  addElement,
  addTable,
  createBlankPptx,
  groupElements,
  elementAltText,
  elementDurableId,
  elementSpid,
  patchNvPrTag,
  type GroupElement,
  openPptx,
  PackageArchive,
  type OpenedPptx,
  relsPathFor,
  savePptx,
  setSlideNotes,
  solidPng,
} from '@gladoffice/pptx-engine'
import { beforeEach, describe, expect, it } from 'vitest'
import { OP_DOCS, opGuide } from '../../src/op-docs'
import { type Op, runTxn } from '../../src/ops'

let opened: OpenedPptx
beforeEach(async () => {
  opened = await openPptx(await createBlankPptx())
})
const target = { slide: 0 }
const offset = { x: 0, y: 0, cx: 4572000, cy: 4572000 }
const chart = {
  op: 'addChart',
  target,
  offset,
  categories: ['A', 'B'],
  series: [{ name: 'S', values: [1, 2] }],
}
const run = (...ops: Op[]) => runTxn(opened, { ops })
const drawn = () => {
  const el = opened.deck.slides[0]!.elements.at(-1)!
  return el.type === 'chart' ? el.chart : undefined
}

describe('our additions to the ops', () => {
  it('a bar chart lies on its side, a column chart stands up', () => {
    run({ ...chart, kind: 'bar' })
    expect(drawn()).toMatchObject({ kind: 'bar', barDir: 'bar' })
    run({ ...chart, kind: 'column' })
    expect(drawn()).toMatchObject({ kind: 'bar', barDir: 'col' })
  })

  it('addChart and setChart keep alternative text separate from chart editing', async () => {
    const op = { ...chart, kind: 'line' }
    run(op)
    const last = () => opened.deck.slides[0]!.elements.at(-1)!
    expect(last().anchor.originalXml).not.toContain('descr=')
    const descr = 'Sales & costs'
    run({ ...op, descr })
    opened = await openPptx(await savePptx(opened))
    expect(elementAltText(last())).toBe(descr)
    expect(
      run({ op: 'setChart', target: { slide: 0, el: last().id }, patch: { title: 'Sales' } })
        .applied,
    ).toBe(true)
    opened = await openPptx(await savePptx(opened))
    expect(elementAltText(last())).toBe(descr)
    expect(drawn()?.title).toBe('Sales')
  })

  it('addChart sets the legend, labels and text; a wrong field is refused', () => {
    const op = {
      ...chart,
      kind: 'line',
      dataLabelFmt: '0%',
      valAxisFmt: '0.0%',
      legend: 'right',
      dataLabels: true,
      fontSize: 16,
    }
    expect(run(op).records![0]!.op).toEqual(op)
    expect(drawn()).toMatchObject({ kind: 'line', legendPos: 'r', dataLabels: true })
    expect(drawn()).toMatchObject({ dataLabelFmt: '0%', valAxis: { numFmt: '0.0%' } })
    const el = opened.deck.slides[0]!.elements.at(-1)!.id
    expect(
      run({ op: 'setChart', target: { slide: 0, el }, patch: { valAxisFmt: '0.00' } }).applied,
    ).toBe(true)
    expect(drawn()).toMatchObject({ dataLabelFmt: '0%', valAxis: { numFmt: '0.00' } })
    expect(run({ ...op, fontSize: 200 }).failures![0]!.error).toMatch(/6 to 72/)
    expect(
      run({ op: 'setChart', target: { slide: 0, el: 'x' }, patch: { colors: [] } }).applied,
    ).toBe(false)
  })

  it('chart colours go by one name, and the older names mean the same', () => {
    const red = '#AA1122'
    const blue = '#1122AA'
    const two = {
      ...chart,
      kind: 'column',
      series: [chart.series[0]!, { name: 'T', values: [3, 4] }],
    }
    const colors = () => drawn()!.series.map((s) => s.color?.toUpperCase())
    const patch = (fields: object) => {
      const el = opened.deck.slides[0]!.elements.at(-1)!.id
      const r = run({ op: 'setChart', target: { slide: 0, el }, patch: fields })
      expect(r.applied, JSON.stringify(r.failures)).toBe(true)
    }
    for (const name of ['colors', 'colorScheme', 'palette', 'seriesColors']) {
      expect(run({ ...two, [name]: [red, blue] }).applied, name).toBe(true)
      expect(colors(), name).toEqual([red, blue])
      patch({ [name]: { 1: red } })
      expect(colors(), name).toEqual([red, red])
    }
    const own = [two.series[0]!, { ...two.series[1]!, color: blue }]
    expect(run({ ...two, series: own, colors: [red] }).applied).toBe(true)
    expect(colors()).toEqual([red, blue])
    // one slice of a pie; the others keep the theme's
    expect(run({ ...chart, kind: 'pie', colors: { 1: blue } }).applied).toBe(true)
    expect(drawn()!.series[0]!.pointColors?.[1]?.toUpperCase()).toBe(blue)
    expect(drawn()!.series[0]!.pointColors?.[0]).not.toBe(blue)
    expect(run({ ...two, colors: { first: red } }).failures![0]!.error).toMatch(/"colors" is a/)
  })

  it('setChart colours a series it adds', () => {
    const green = '#11AA22'
    run({ ...chart, kind: 'column', colors: ['#AA1122'] })
    const el = opened.deck.slides[0]!.elements.at(-1)!.id
    const series = [chart.series[0]!, { name: 'T', values: [3, 4] }]
    for (const patch of [
      { series, colors: { 1: green } },
      { series: [series[0]!, { ...series[1]!, color: green }] },
    ]) {
      expect(run({ op: 'setChart', target: { slide: 0, el }, patch }).applied).toBe(true)
      expect(drawn()!.series.map((s) => s.color?.toUpperCase())).toEqual(['#AA1122', green])
      run({ op: 'setChart', target: { slide: 0, el }, patch: { series: chart.series } })
    }
  })

  it('addChart and setChart hide an axis and set the gap between bars', () => {
    const op = { ...chart, kind: 'column', gapWidthPct: 40, valAxisHidden: true }
    expect(run({ ...op, catAxisTitle: 'Plan' }).applied).toBe(true)
    expect(drawn()!.catAxis?.title).toBe('Plan')
    expect(drawn()).toMatchObject({ gapWidthPct: 40, valAxis: { hidden: true } })
    expect(drawn()!.catAxis?.hidden).toBeFalsy()
    const el = opened.deck.slides[0]!.elements.at(-1)!.id
    const patch = { catAxisHidden: true, valAxisHidden: false }
    expect(run({ op: 'setChart', target: { slide: 0, el }, patch }).applied).toBe(true)
    expect(drawn()).toMatchObject({ gapWidthPct: 40, catAxis: { hidden: true } })
    expect(drawn()!.valAxis?.hidden).toBeFalsy()
  })

  it('setChart keeps gaps distinct from zero when rebuilding a chart', async () => {
    addChart(opened, 0, {
      kind: 'line',
      offset,
      categories: ['A', 'B', 'C'],
      series: [{ name: 'S', values: [0, null, 3] }],
    })
    const book = () => [...opened.archive.entries].find(([p]) => p.endsWith('.xlsx'))!
    const edit = async (patch: object) => {
      const el = opened.deck.slides[0]!.elements.at(-1)!.id
      const result = run({ op: 'setChart', target: { slide: 0, el }, patch })
      expect(result.applied, JSON.stringify(result.failures)).toBe(true)
      opened = await openPptx(await savePptx(opened))
    }
    opened.archive.entries.delete(book()[0])
    await edit({ title: 'Results' })
    const xml = opened.archive.readText('ppt/charts/chart1.xml')!
    const values = xml.split('<c:val>')[1]!.split('</c:val>')[0]
    expect(values).toContain('<c:pt idx="0"><c:v>0</c:v>')
    expect(values).not.toContain('idx="1"')
    const original = book()[1]
    const sheet = (await PackageArchive.open(original)).readText('xl/worksheets/sheet1.xml')
    expect(sheet).toContain('r="B2"><v>0</v>')
    expect(sheet).not.toContain('r="B3"')
    await edit({ title: 'Latest' })
    expect(book()[1]).toEqual(original)
    await edit({ series: [{ name: 'S', values: [1, null, 3] }] })
    await edit({ switchRowCol: true })
    expect(drawn()?.series.map((s) => s.values)).toEqual([[1], [null], [3]])
  })

  it('setChart takes a chart in a group, and warns when its workbook could not be kept', async () => {
    const deck = await openPptx(await createBlankPptx())
    const chart = addChart(deck, 0, {
      kind: 'bar',
      categories: ['A'],
      series: [{ name: 'S', values: [1] }],
      offset,
    })!.elementId
    const edit = (patch: object, more: object = {}, el = chart) =>
      runTxn(deck, { ops: [{ op: 'setChart', target: { slide: 0, el }, patch, ...more }] })
    const book = [...deck.archive.entries.keys()].find((p) => p.startsWith('ppt/embeddings/'))!
    const data = { categories: ['B'], series: [{ name: 'S', values: [2] }] }
    expect(edit(data).records![0]!.warning).toBeUndefined()
    deck.archive.entries.set(book, new Uint8Array([1, 2, 3]))
    expect(edit({ title: 'T' }).records![0]!.warning).toBeUndefined()
    expect(edit({ categories: ['C'] }).records![0]!.warning).toMatch(/replaced by a new workbook/)

    addElement(deck.deck.slides[0]!, { kind: 'rect', offset })
    const els = deck.deck.slides[0]!.elements.map((e) => e.id)
    runTxn(deck, { ops: [{ op: 'groupElements', target: { slide: 0 }, els }] })
    const group = deck.deck.slides[0]!.elements.find((e) => e.type === 'group') as GroupElement
    const member = group.children.find((e) => e.type === 'chart')!.id
    const r = edit({ categories: ['D'] }, { group: group.id }, member)
    expect(r.failures ?? []).toEqual([])
    expect(r.records![0]!.warning).toBeUndefined()
  })

  it('setChart sets the text of a chart in a group, and a later edit keeps it', async () => {
    const deck = await openPptx(await createBlankPptx())
    for (const _ of [1, 2])
      addChart(deck, 0, {
        kind: 'bar',
        categories: ['A'],
        series: [{ name: 'S', values: [1] }],
        offset,
      })
    const ids = deck.deck.slides[0]!.elements.filter((e) => e.type === 'chart').map((e) => e.id)
    const group = groupElements(deck, 0, ids)!.groupId
    const edit = (patch: object) => {
      const el = (deck.deck.slides[0]!.elements.at(-1) as GroupElement).children[0]!.id
      const op = { op: 'setChart', target: { slide: 0, el }, group, patch }
      expect(runTxn(deck, { ops: [op] }).applied).toBe(true)
      return [...deck.archive.entries]
        .filter(([path]) => /charts\/chart\d+\.xml$/.test(path))
        .map(([path]) => deck.archive.readText(path)!)
        .filter((xml) => xml.includes('sz="2000"') && xml.includes('val="112233"')).length
    }
    expect(edit({ fontSize: 20, color: '#112233' })).toBe(1)
    expect(edit({ title: 'T' })).toBe(1)
  })

  it('setElementAltText and setTableCellTextDirection reach the saved file, and are refused with nothing to do', async () => {
    addElement(opened.deck.slides[0]!, { kind: 'rect', offset })
    addTable(opened, 0, { rows: 1, cols: 2, offset })
    const [box, table] = opened.deck.slides[0]!.elements.map((e) => ({
      slide: 0,
      el: elementDurableId(e)!,
    }))
    const alt = { op: 'setElementAltText', target: box!, text: ' A <plan> ' }
    const turn = {
      op: 'setTableCellTextDirection',
      target: table!,
      cells: [{ row: 0, col: 1 }],
      vert: 'vert270',
    }
    expect(run(alt, turn).failures ?? []).toEqual([])
    const saved = await openPptx(await savePptx(opened))
    const xml = saved.archive.readText(saved.deck.slides[0]!.path)!
    expect(xml).toContain('descr="A &lt;plan&gt;"')
    expect(xml.match(/<a:tcPr\b[^>]*>/g)!.map((tag) => tag.includes('vert="vert270"'))).toEqual([
      false,
      true,
    ])
    expect(run(alt).failures![0]!.error).toMatch(/already has that text/)
    const decorative = { op: 'setElementAltText', target: box!, decorative: true }
    expect(run(decorative).failures ?? []).toEqual([])
    expect(run(decorative).failures![0]!.error).toMatch(/already decorative/)
    expect(run({ ...alt, decorative: true }).failures![0]!.error).toMatch(/not both/)
    expect(run(alt).failures ?? []).toEqual([])
    expect(opened.archive.readText(opened.deck.slides[0]!.path)).not.toContain('decorative')
    expect(run({ ...turn, vert: 'up' }).failures![0]!.error).toMatch(/needs "vert"/)
    expect(run({ ...turn, cells: [{ row: 5, col: 0 }] }).applied).toBe(false)
  })

  it('says that a waterfall and its like take no chart text', () => {
    const waterfall = { ...chart, kind: 'waterfall' }
    expect(run({ ...waterfall, fontSize: 16 }).failures![0]!.error).toMatch(/"fontSize".*waterfall/)
    expect(run(waterfall).applied).toBe(true)
    const el = opened.deck.slides[0]!.elements.at(-1)!.id
    const edit = (patch: object) => run({ op: 'setChart', target: { slide: 0, el }, patch })
    expect(edit({ color: '#112233', fontFamily: 'Arial' }).failures![0]!.error).toMatch(
      /"color", "fontFamily".*waterfall/,
    )
    expect(edit({ title: 'T' }).applied).toBe(true)
  })

  it('refuses a venn of more than four groups instead of dropping the rest', () => {
    const venn = (items: string[]) =>
      runTxn(opened, {
        dryRun: true,
        ops: [{ op: 'addSmartArt', target, offset, layout: 'venn', items }],
      }).failures ?? []
    expect(venn(['A', 'B', 'C', 'D'])).toEqual([])
    expect(venn(['A', 'B', 'C', 'D', 'E'])[0]!.error).toMatch(/venn.*2-4/)
  })

  it('refuses setRedaction, which would leave the picture in the file, and offers it nowhere', () => {
    run({ ...chart, kind: 'bar' })
    const el = opened.deck.slides[0]!.elements.at(-1)!.id
    const r = run({ op: 'setRedaction', target: { slide: 0, el }, label: 'logo' })
    expect(r.failures![0]!.error).toMatch(/stays in the file/)
    expect(OP_DOCS.setRedaction!.aiCallable).toBe(false)
    expect(opGuide('element')).not.toMatch(/withh/i)
  })

  it("a transition's duration becomes PowerPoint's speed", () => {
    run({ op: 'setTransition', target, kind: 'fade', duration: 700 })
    expect(opened.deck.slides[0]!.bodySuffix).toMatch(/<p:transition[^>]*\sspd="med"/)
  })

  it('findReplace says where the text is still read', () => {
    setSlideNotes(opened, 0, 'the old name')
    const only = { op: 'findReplace', find: 'old name', replace: 'new' }
    expect(run(only).failures![0]!.error).toMatch(/only where findReplace does not reach.*notes/)
    run({ ...chart, kind: 'bar', title: 'old name' })
    run({
      op: 'addElement',
      kind: 'rect',
      target,
      offset,
      paragraphs: [{ runs: [{ text: 'old name' }] }],
    })
    const { records, failures } = run(only)
    expect(failures ?? []).toEqual([])
    expect(records![0]!.remaining).toHaveLength(2)
  })

  it('findReplace takes the id that slides read gives, on its slide only', () => {
    const text = {
      op: 'addElement',
      kind: 'rect',
      target,
      paragraphs: [{ runs: [{ text: 'old' }] }],
    }
    run({ ...text, offset }, { ...text, offset: { ...offset, x: 6000000 } })
    const [a, b] = opened.deck.slides[0]!.elements.slice(-2).map((el) => elementDurableId(el)!)
    const op = { op: 'findReplace', find: 'old', replace: 'new', slideIndex: 0 }
    const { failures } = run({ ...op, elementId: b })
    expect(failures ?? []).toEqual([])
    const words = opened.deck.slides[0]!.elements.slice(-2).map((el) => JSON.stringify(el))
    expect(words[0]).toContain('"text":"old"')
    expect(words[1]).toContain('"text":"new"')
    expect(run({ ...op, elementId: 'e_ffff' }).failures![0]!.error).toContain(`(${a})`)
    const anywhere = { op: 'findReplace', find: 'old', replace: 'new', elementId: a }
    expect(run(anywhere).failures![0]!.error).toMatch(/needs "slideIndex"/)
  })

  it('replaceFont holds when a later op edits the slide', async () => {
    addElement(opened.deck.slides[0]!, {
      kind: 'textbox',
      offset,
      paragraphs: [{ runs: [{ text: 'Hello', fontFamily: 'Georgia' }] }],
    })
    const el = elementDurableId(opened.deck.slides[0]!.elements.at(-1)!)!
    const { failures } = run(
      { op: 'replaceFont', from: 'Georgia', to: 'Arial' },
      { op: 'setElementName', target: { slide: 0, el }, name: 'Greeting' },
    )
    expect(failures ?? []).toEqual([])
    const saved = await openPptx(await savePptx(opened))
    const xml = saved.archive.readText(saved.deck.slides[0]!.path)!
    expect(xml).toContain('name="Greeting"')
    expect(xml).toContain('typeface="Arial"')
    expect(xml).not.toContain('Georgia')
  })

  it('setOleObjectData refuses bytes that are no Office file, and names every slide it changes', () => {
    const b64 = (...bytes: number[]) => Buffer.from(bytes).toString('base64')
    const bytes = b64(0x50, 0x4b, 3, 4, 1)
    const icon = Buffer.from(solidPng(4, 2, [1, 2, 3])).toString('base64')
    run({ op: 'addOleObject', target, bytes, ext: 'docx', icon, offset })
    const el = elementDurableId(opened.deck.slides[0]!.elements.at(-1)!)!
    const set = { op: 'setOleObjectData', target: { slide: 0, el } }
    expect(run({ ...set, bytes: b64(1, 2, 3) }).failures![0]!.error).toMatch(/not an Office file/)
    const alone = run({ ...set, bytes: b64(0x50, 0x4b, 3, 4, 2) })
    expect(alone.records![0]!.warning).toBeUndefined()
    run({ op: 'duplicateSlide', target })
    const [original, copy] = opened.deck.slides
    const entries = opened.archive.entries
    entries.set(relsPathFor(copy!.path), entries.get(relsPathFor(original!.path))!)
    const shared = run({ ...set, bytes: b64(0x50, 0x4b, 3, 4, 3) })
    expect(shared.records![0]!.warning).toMatch(/^slides 0, 1 hold/)
  })

  it('applyHeaderFooter updates only the requested Slides boxes', async () => {
    for (const role of ['Text', 'Date', 'Slide Number', 'Text 99', 'Text #', 'Text 5 - Speaker']) {
      const box = addElement(opened.deck.slides[0]!, {
        kind: 'textbox',
        offset,
        paragraphs: [{ runs: [{ text: role }] }],
      })
      const name =
        'Header and Footer ' + (role.startsWith('Text ') ? role : role + ' ' + elementSpid(box))
      box.anchor.originalXml = patchNvPrTag(box.anchor.originalXml, { name })
    }
    opened = await openPptx(await savePptx(opened))
    const apply = (settings: object) => run({ op: 'applyHeaderFooter', settings })
    expect(apply({ footer: 'Text' }).failures?.[0]?.error).toMatch(/nothing changed/)
    expect(apply({ footer: 'Final' }).applied).toBe(true)
    const texts = async () => {
      opened = await openPptx(await savePptx(opened))
      return opened.deck.slides[0]!.elements.flatMap((e) =>
        e.type === 'text' || e.type === 'shape'
          ? (e.text?.paragraphs.flatMap((p) => p.runs.map((r) => r.text)) ?? [])
          : [],
      )
    }
    const own = ['Text 99', 'Text #', 'Text 5 - Speaker']
    expect(await texts()).toEqual(['Date', 'Slide Number', ...own, 'Final'])
    expect(apply({ date: null, slideNum: false }).applied).toBe(true)
    expect(await texts()).toEqual([...own, 'Final'])
    expect(apply({ footer: null }).applied).toBe(true)
    expect(await texts()).toEqual(own)
  })

  it('slide numbers start at firstSlideNum', async () => {
    const path = 'ppt/presentation.xml'
    opened.archive.entries.set(
      path,
      Buffer.from(
        opened.archive
          .readText(path)!
          .replace('<p:presentation ', '<p:presentation firstSlideNum="3" '),
      ),
    )
    const op = { op: 'applyHeaderFooter', settings: { slideNum: true } }
    expect(run({ op: 'duplicateSlide', target }, op).applied).toBe(true)
    opened = await openPptx(await savePptx(opened))
    for (const [i, slide] of opened.deck.slides.entries()) {
      expect(opened.archive.readText(slide.path)).toMatch(
        new RegExp(`type="slidenum"[^]*?<a:t>${3 + i}</a:t>`),
      )
      expect(
        slide.elements.some(
          (el) =>
            (el.type === 'text' || el.type === 'shape') &&
            el.text?.paragraphs.some((p) =>
              p.runs.some((r) => r.field === 'slidenum' && r.text === String(3 + i)),
            ),
        ),
      ).toBe(true)
    }
    expect(run(op).failures![0]!.error).toMatch(/nothing changed/)
  })

  it('the same header and footer settings again are refused', () => {
    const op = { op: 'applyHeaderFooter', settings: { footer: 'Draft', slideNum: true } }
    expect(run(op).applied).toBe(true)
    expect(run(op).failures![0]!.error).toMatch(/nothing changed/)
  })
})

it('setText keeps builds only for surviving paragraphs', async () => {
  const slide = opened.deck.slides[0]!
  const paragraphs = ['A', 'B', 'C'].map((text) => ({ runs: [{ text }] }))
  const box = addElement(slide, { kind: 'textbox', offset, paragraphs })
  const spid = elementSpid(box)!
  setSlideAnimations(
    slide,
    [0, 1, 2].map((paragraph) => ({
      paragraph,
      spid,
      effect: 'fade',
      trigger: 'onClick',
      durationMs: 500,
      delayMs: 0,
    })),
  )
  const edit = (n: number) =>
    run({ op: 'setText', target: { slide: 0, el: box.id }, paragraphs: paragraphs.slice(0, n) })
  expect(edit(1).applied).toBe(true)
  expect(edit(3).applied).toBe(true)
  const xml = (await openPptx(await savePptx(opened))).deck.slides[0]!.bodySuffix
  expect(xml).toContain('<p:pRg st="0" end="0"')
  expect(xml).not.toMatch(/<p:pRg st="[12]"/)
  expect(xml).toContain(`<p:bldP spid="${spid}"`)
})

describe('ChartEx edits', () => {
  const part = 'ppt/charts/chartEx1.xml'
  const xml = () => opened.archive.readText(part)!
  const book = () => [...opened.archive.entries].find(([p]) => p.endsWith('.xlsx'))![1]
  async function waterfall(noLabels = false) {
    run({ ...chart, kind: 'waterfall' })
    const source = xml().replace(
      '<cx:subtotals/>',
      '<cx:subtotals><cx:idx val="0"/><cx:idx val="1"/></cx:subtotals>',
    )
    opened.archive.entries.set(
      part,
      Buffer.from(noLabels ? source.replace(/<cx:strDim.*?<\/cx:strDim>/, '') : source),
    )
    opened = await openPptx(await savePptx(opened))
  }
  async function edit(patch: object) {
    const el = opened.deck.slides[0]!.elements.at(-1)!.id
    const result = run({ op: 'setChart', target: { slide: 0, el }, patch })
    expect(result.failures ?? []).toEqual([])
    opened = await openPptx(await savePptx(opened))
  }
  it('setChart edits only the ChartEx title or legend', async () => {
    await waterfall()
    const before = xml()
    const bytes = book()
    await edit({ title: 'Sales & costs' })
    expect(xml()).toContain('Sales &amp; costs')
    expect(xml().replace(/<cx:title.*?<\/cx:title>/, '')).toBe(before)
    const titled = xml()
    await edit({ legend: 'left' })
    expect(xml()).toBe(titled.replace('<cx:legend pos="b"', '<cx:legend pos="l"'))
    expect(book()).toEqual(bytes)
  })
  it('setChart changes ChartEx labels and axes without resetting other elements', async () => {
    await waterfall()
    const before = xml()
    await edit({ dataLabels: true })
    await edit({ gridlines: false })
    await edit({ gapWidthPct: 25 })
    expect(xml()).toBe(
      before
        .replace(
          '<cx:dataId',
          '<cx:dataLabels><cx:visibility value="1"/></cx:dataLabels><cx:dataId',
        )
        .replace('<cx:majorGridlines/>', '')
        .replace('gapWidth="0.5"', 'gapWidth="0.25"'),
    )
  })
  it('setChart puts an axis title and gridlines where the schema has them', async () => {
    await waterfall()
    const tags = () =>
      xml()
        .match(/<cx:axis\b[^>]*><cx:valScaling.*?<\/cx:axis>/)![0]
        .match(/<cx:(?:valScaling|title|majorGridlines|minorGridlines|tickLabels)\b/g)!
        .map((tag) => tag.slice(4))
    await edit({ gridlines: false })
    await edit({ minorGridlines: true })
    await edit({ valAxisTitle: 'Euro' })
    await edit({ gridlines: true })
    expect(tags()).toEqual([
      'valScaling',
      'title',
      'majorGridlines',
      'minorGridlines',
      'tickLabels',
    ])
  })
  it('setChart keeps unlabelled observations', async () => {
    await waterfall(true)
    await edit({ title: 'Results' })
    expect(drawn()?.series[0]?.values).toEqual([1, 2])
    await edit({ series: [{ name: 'S', values: [4, 5, 6] }] })
    expect(xml()).not.toContain('cx:strDim')
    expect(drawn()?.series[0]?.values).toEqual([4, 5, 6])
    expect((await PackageArchive.open(book())).readText('xl/worksheets/sheet1.xml')).toContain(
      'r="B4"><v>6</v>',
    )
  })
  it('setChart keeps waterfall subtotals that still have points', async () => {
    await waterfall()
    await edit({ categories: ['A'], series: [{ name: 'S', values: [7] }] })
    expect(drawn()?.waterfall?.subtotals).toEqual([0])
  })
})

it('findReplace keeps linked words on their own targets', async () => {
  const runs = [
    { text: 'site', hyperlink: 'https://example.org/' },
    { text: ' or ' },
    { text: 'the report', hyperlink: 'https://example.org/report.pdf' },
  ]
  run({
    op: 'addElement',
    kind: 'rect',
    target,
    offset,
    paragraphs: [{ runs: [{ text: 'start' }] }],
  })
  const el = opened.deck.slides[0]!.elements.at(-1)!.id
  expect(
    run({
      op: 'setText',
      target: { slide: 0, el },
      paragraphs: [
        {
          runs: runs.map(({ text, hyperlink }) => ({
            text,
            link: hyperlink ? { kind: 'url', url: hyperlink } : null,
          })),
        },
      ],
    }).applied,
  ).toBe(true)
  const op = { op: 'findReplace', find: 'site or the report', replace: 'site and the report' }
  expect(run(op).applied).toBe(true)
  const back = await openPptx(await savePptx(opened))
  expect(back.deck.slides[0]!.elements.at(-1)).toMatchObject({
    text: { paragraphs: [{ runs: [runs[0], { text: ' and ' }, runs[2]] }] },
  })
  expect(run({ ...op, find: op.replace, replace: 'another page' }).applied).toBe(false)
  expect(run({ ...op, find: op.replace, replace: '' }).applied).toBe(true)
})
