// SPDX-License-Identifier: Apache-2.0
// The most-used slides ops through `slides apply` (the command slides_apply runs), each read
// back from the saved deck (docs/testing/coverage/ai-design.json, slides-op.*).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { TextElement } from '@gladoffice/pptx-engine'
import { applyOk, applyOps, businessDeck, model, named, part, readDeck } from './slides-ops-helpers'

const T = 60_000
const text = (el: unknown) => el as TextElement

describe('slides ops: elements and slides', () => {
  it(
    'deleteElement removes the element from its slide and leaves the others',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [{ op: 'deleteElement', target: { slide: 2, el: 'e_4' } }])
      const page = (await readDeck(file)).pages[2]
      expect(page.elements.map((e: { type: string }) => e.type)).not.toContain('picture')
      expect(page.elements.map((e: { text?: string }) => e.text)).toContain('Key Results')
      const slide = (await model(file)).slides[2]!
      expect(slide.elements.find((e) => e.name === 'Picture 3')).toBeUndefined()
    },
    T,
  )

  it(
    'deleteSlide removes the slide and keeps the order of the rest',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [{ op: 'deleteSlide', target: { slide: 1 } }])
      const deck = await readDeck(file)
      expect(deck.slides).toBe(4)
      expect(deck.pages[1].elements[0].text).not.toBe('Agenda')
      expect(deck.pages.map((p: { elements: { text?: string }[] }) => p.elements[0]?.text)).toEqual(
        ['Q3 Business Review', undefined, 'Revenue by Region', 'Thank you'],
      )
      // a deck keeps one slide at least
      const { file: one } = businessDeck()
      const last = await applyOps(
        one,
        [1, 2, 3, 4, 0].map((slide) => ({
          op: 'deleteSlide',
          target: { slide: 's_' + (slide + 1) },
        })),
      )
      expect(last.code).not.toBe(0)
      expect((await readDeck(one)).slides).toBe(5)
    },
    T,
  )
})

describe('slides ops: fill, outline and text format', () => {
  it(
    'setFill writes a solid, a translucent and a gradient fill, and none removes it',
    async () => {
      const { file } = businessDeck()
      const target = { slide: 2, el: 'e_3' }
      await applyOk(file, [{ op: 'setFill', target, fill: '#1A73E8' }])
      expect(text(named((await model(file)).slides[2]!.elements, 'TextBox 2')).fill).toEqual({
        type: 'solid',
        color: '#1A73E8',
      })
      await applyOk(file, [
        {
          op: 'setFill',
          target,
          fill: {
            stops: [
              { pos: 0, color: '#1A73E8' },
              { pos: 1, color: '#FFFFFF' },
            ],
            angle: 5400000,
          },
        },
      ])
      const gradient = text(named((await model(file)).slides[2]!.elements, 'TextBox 2')).fill
      expect(gradient).toMatchObject({ type: 'gradient', angle: 5400000 })
      expect(gradient?.type === 'gradient' && gradient.stops.map((s) => s.color)).toEqual([
        '#1A73E8',
        '#FFFFFF',
      ])
      await applyOk(file, [{ op: 'setFill', target, fill: '#1A73E880' }])
      expect(await part(file, 'ppt/slides/slide3.xml')).toMatch(
        /<a:srgbClr val="1A73E8"><a:alpha val="50\d{3}"\/><\/a:srgbClr>/,
      )
      await applyOk(file, [{ op: 'setFill', target, fill: 'none' }])
      expect(text(named((await model(file)).slides[2]!.elements, 'TextBox 2')).fill).toEqual({
        type: 'none',
      })
    },
    T,
  )

  it(
    'setStroke sets the outline colour, width and dash, and null removes it',
    async () => {
      const { file } = businessDeck()
      const target = { slide: 2, el: 'e_3' }
      await applyOk(file, [
        { op: 'setStroke', target, stroke: { color: '#333333', widthEmu: 19050, dash: 'dash' } },
      ])
      const stroke = text(named((await model(file)).slides[2]!.elements, 'TextBox 2')).stroke
      expect(stroke).toMatchObject({
        width: 19050,
        dash: 'dash',
        fill: { type: 'solid', color: '#333333' },
      })
      await applyOk(file, [{ op: 'setStroke', target, stroke: null }])
      const removed = text(named((await model(file)).slides[2]!.elements, 'TextBox 2')).stroke
      expect(removed === undefined || removed.fill.type === 'none').toBe(true)
    },
    T,
  )

  it(
    'setFont merges colour, weight and size onto every run and leaves the words',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        {
          op: 'setFont',
          target: { slide: 1, el: 'e_3' },
          font: { color: '#1A73E8', bold: true, fontSizePt: 20 },
        },
      ])
      const body = text(named((await model(file)).slides[1]!.elements, 'Content Placeholder 2'))
      const runs = body.text!.paragraphs.flatMap((p) => p.runs)
      expect(runs.map((r) => r.text)).toEqual(['Financial results', 'Product updates', 'Roadmap'])
      for (const r of runs) expect(r).toMatchObject({ bold: true, color: '#1A73E8', fontSize: 20 })
      // the title is untouched
      const title = text(named((await model(file)).slides[1]!.elements, 'Title 1'))
      expect(title.text!.paragraphs[0]!.runs[0]).toMatchObject({ bold: false, fontSize: 44 })
    },
    T,
  )

  it(
    'setParagraphFormat sets alignment, bullets and spacing on every paragraph',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        {
          op: 'setParagraphFormat',
          target: { slide: 1, el: 'e_3' },
          format: { align: 'center', bullet: 'number', lineSpacingPct: 120, spaceAfterPt: 6 },
        },
      ])
      const body = text(named((await model(file)).slides[1]!.elements, 'Content Placeholder 2'))
      for (const p of body.text!.paragraphs) {
        expect(p.align).toBe('center')
        expect(p.bullet?.type).toBe('number')
        expect(p.spaceAfter).toBeGreaterThan(0)
      }
      const xml = await part(file, 'ppt/slides/slide2.xml')
      expect(xml.match(/<a:lnSpc><a:spcPct val="120000"\/><\/a:lnSpc>/g)).toHaveLength(3)
      expect(xml.match(/<a:spcAft><a:spcPts val="600"\/><\/a:spcAft>/g)).toHaveLength(3)
      await applyOk(file, [
        { op: 'setParagraphFormat', target: { slide: 1, el: 'e_3' }, format: { bullet: 'none' } },
      ])
      const plain = text(named((await model(file)).slides[1]!.elements, 'Content Placeholder 2'))
      for (const p of plain.text!.paragraphs) expect(p.bullet?.type ?? 'none').toBe('none')
    },
    T,
  )
})

describe('slides ops: text, background, theme, size and layout', () => {
  it(
    'applyHeaderFooter refuses settings that are already in place',
    async () => {
      const { file } = businessDeck()
      const op = { op: 'applyHeaderFooter', settings: { footer: 'Acme', slideNum: true } }
      await applyOk(file, [op])
      const before = readFileSync(file)
      const result = await applyOps(file, [op])
      expect(result.code).toBe(1)
      expect(result.json.detail.failures[0].message).toContain('nothing changed')
      expect(readFileSync(file).equals(before)).toBe(true)
    },
    T,
  )

  it(
    'applyHeaderFooter changes the date mode even when its text stays the same',
    async () => {
      const { file } = businessDeck()
      const op = { op: 'applyHeaderFooter', settings: { date: '2026-11-22', dateAuto: true } }
      await applyOk(file, [{ ...op, settings: { ...op.settings, dateAuto: false } }])
      await applyOk(file, [op])
      expect(await part(file, 'ppt/slides/slide5.xml')).toContain('type="datetime1"')
      const result = await applyOps(file, [op])
      expect(result.code).toBe(1)
      expect(result.json.detail.failures[0].message).toContain('nothing changed')
    },
    T,
  )

  it(
    'applyHeaderFooter puts the footer and slide numbers on every slide and hides them again',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        { op: 'applyHeaderFooter', settings: { footer: 'Acme - Confidential', slideNum: true } },
      ])
      for (const n of [1, 2, 3, 4, 5]) {
        const xml = await part(file, `ppt/slides/slide${n}.xml`)
        expect(xml).toMatch(/<p:ph type="ftr"/)
        expect(xml).toContain('Acme - Confidential')
        expect(xml).toMatch(/<p:ph type="sldNum"/)
      }
      await applyOk(file, [
        { op: 'applyHeaderFooter', settings: { footer: null, slideNum: false } },
      ])
      for (const n of [1, 5]) {
        const xml = await part(file, `ppt/slides/slide${n}.xml`)
        expect(xml).not.toContain('Acme - Confidential')
        expect(xml).not.toMatch(/<p:ph type="sldNum"/)
      }
    },
    T,
  )

  it(
    'applyHeaderFooter refuses to clear placeholders a second time',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        {
          op: 'applyHeaderFooter',
          settings: { footer: 'Acme', date: '2026-11-22', slideNum: true },
        },
      ])
      const clear = {
        op: 'applyHeaderFooter',
        settings: { footer: null, date: null, slideNum: false },
      }
      await applyOk(file, [clear])
      for (const slide of (await model(file)).slides) {
        const placeholders = slide.elements.map((element) => element.placeholder)
        for (const type of ['ftr', 'dt', 'sldNum']) expect(placeholders).not.toContain(type)
      }
      const cleared = readFileSync(file)
      const result = await applyOps(file, [clear])
      expect(result.code).toBe(1)
      expect(result.json.detail.failures[0].message).toContain('nothing changed')
      expect(readFileSync(file).equals(cleared)).toBe(true)
    },
    T,
  )

  it(
    'findReplace replaces across the deck, on one slide only, and refuses when nothing matches',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [{ op: 'findReplace', find: 'review', replace: 'Recap' }])
      expect((await readDeck(file)).pages[0].elements[0].text).toBe('Q3 Business Recap')
      await applyOk(file, [
        {
          op: 'findReplace',
          find: 'Questions',
          replace: 'Answers',
          matchCase: true,
          slideIndex: 4,
        },
      ])
      expect((await readDeck(file)).pages[4].elements[1].text).toBe('Answers?')
      // matchCase leaves another case alone
      const lower = await applyOps(file, [
        { op: 'findReplace', find: 'thank', replace: 'x', matchCase: true },
      ])
      expect(lower.code).not.toBe(0)
      const none = await applyOps(file, [
        { op: 'findReplace', find: 'no such words', replace: 'y' },
      ])
      expect(none.code).not.toBe(0)
      expect((await readDeck(file)).pages[0].elements[0].text).toBe('Q3 Business Recap')
    },
    T,
  )

  it(
    'findReplace names the notes and charts where the text is still found',
    async () => {
      const { file } = businessDeck()
      const chart = {
        op: 'addChart',
        target: { slide: 1 },
        kind: 'bar',
        title: 'Recapped sales',
        categories: ['A', 'B'],
        series: [{ name: 'S', values: [1, 2] }],
        offset: { x: '80px', y: '160px', cx: '720px', cy: '400px' },
      }
      await applyOk(file, [
        { op: 'setNotes', target: { slide: 0 }, text: 'Say the review aloud' },
        chart,
      ])
      const find = { op: 'findReplace', find: 'review', replace: 'Recap' }
      const { remaining } = (await applyOps(file, [find])).json.detail.records[0]
      expect(remaining).toEqual(['speaker notes of slide 0 (setNotes)'])
      const again = await applyOps(file, [find])
      expect(again.code).not.toBe(0)
      expect(again.json.detail.failures[0].message).toContain('speaker notes of slide 0 (setNotes)')
      const inChart = await applyOps(file, [{ ...find, find: 'Recapped' }])
      expect(inChart.json.detail.failures[0].message).toMatch(/only where .*: chart \S+ on slide 1/)
    },
    T,
  )

  it(
    'setBackground writes a solid and a gradient page background, and reset inherits again',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        { op: 'setBackground', target: { slide: 0 }, kind: 'solid', color: '#0B1F3A' },
        {
          op: 'setBackground',
          target: { slide: 1 },
          kind: 'gradient',
          from: '#0B1F3A',
          to: '#1A73E8',
          angleDeg: 90,
        },
      ])
      let slides = (await model(file)).slides
      expect(slides[0]!.background).toEqual({ type: 'solid', color: '#0B1F3A' })
      expect(slides[0]!.bgOwn).toBe(true)
      expect(slides[1]!.background).toMatchObject({ type: 'gradient', angle: 5400000 })
      expect(slides[2]!.background).toEqual({ type: 'solid', color: '#FFFFFF' })
      await applyOk(file, [{ op: 'setBackground', target: { slide: 0 }, kind: 'reset' }])
      slides = (await model(file)).slides
      expect(slides[0]!.bgOwn).toBeFalsy()
      expect(slides[0]!.background).toEqual({ type: 'solid', color: '#FFFFFF' })
    },
    T,
  )

  it(
    'applyTheme rewrites the colour scheme and fonts of the whole deck',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        {
          op: 'applyTheme',
          name: 'Ocean',
          colors: { dk1: '#0B1F3A', lt1: '#FFFFFF', accent1: '#1A73E8', accent2: '#34A853' },
          majorFont: 'Georgia',
          minorFont: 'Verdana',
        },
      ])
      const theme = await part(file, 'ppt/theme/theme1.xml')
      expect(theme).toMatch(/<a:clrScheme name="Ocean">/)
      expect(theme).toMatch(/<a:accent1><a:srgbClr val="1A73E8"\/><\/a:accent1>/)
      expect(theme).toMatch(/<a:accent2><a:srgbClr val="34A853"\/><\/a:accent2>/)
      expect(theme).toMatch(/<a:majorFont><a:latin typeface="Georgia"/)
      expect(theme).toMatch(/<a:minorFont><a:latin typeface="Verdana"/)
      const bad = await applyOps(file, [
        { op: 'applyTheme', name: 'X', colors: { accent1: '#1A73E880' } },
      ])
      expect(bad.code).not.toBe(0)
    },
    T,
  )

  it(
    'setSlideSize changes the page size of the whole deck',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [{ op: 'setSlideSize', cx: 9144000, cy: 6858000 }])
      expect((await readDeck(file)).size).toMatchObject({ cx: 9144000, cy: 6858000 })
      expect((await model(file)).size).toEqual({ cx: 9144000, cy: 6858000 })
      expect(await part(file, 'ppt/presentation.xml')).toMatch(/<p:sldSz cx="9144000" cy="6858000"/)
    },
    T,
  )

  it(
    'setSlideLayout links the slide to another layout by name and by index',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        { op: 'setSlideLayout', target: { slide: 4 }, layout: 'Section Header' },
      ])
      expect((await model(file)).slides[4]!.layoutPath).toBe('ppt/slideLayouts/slideLayout3.xml')
      await applyOk(file, [{ op: 'setSlideLayout', target: { slide: 4 }, layout: 6 }])
      expect((await model(file)).slides[4]!.layoutPath).toBe('ppt/slideLayouts/slideLayout7.xml')
      // the words stay
      expect(
        (await readDeck(file)).pages[4].elements.map((e: { text?: string }) => e.text),
      ).toContain('Thank you')
      const bad = await applyOps(file, [
        { op: 'setSlideLayout', target: { slide: 4 }, layout: 'Nope' },
      ])
      expect(bad.code).not.toBe(0)
    },
    T,
  )
})
