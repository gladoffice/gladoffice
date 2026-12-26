// SPDX-License-Identifier: Apache-2.0
import { beforeEach, expect, it } from 'vitest'
import { exportPptx, importPptx, savePptxOnto } from '@gladoffice/pptx-artboard'
import { setTransition } from '../animation/effects'
import { applyFooter, footerOf } from '../footer/footer'
import { editor } from '../store/editorStore.svelte'
import { paragraphMarkers } from '../text/list'
import { formatParagraphs, resolveStyle, styleRange } from '../text/runs'
import type { TextElement } from '../types'
import { createDocument, createLine, createShape, createText } from '../utils/factory'
import { plainCopy } from '../utils/plain-copy'

beforeEach(() => {
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' })
})

async function reopen() {
  const { bytes } = await exportPptx(plainCopy(editor.doc))
  const { doc, source } = await importPptx(bytes)
  editor.loadDoc(doc)
  const again = await savePptxOnto(plainCopy(editor.doc), { bytes, source, snapshot: doc })
  expect(again.bytes).toEqual(bytes)
  return editor.doc.pages[0]!
}

it('Header and Footer reopens with the same boxes', async () => {
  const options = {
    date: { auto: true },
    footer: 'Draft',
    number: true,
    notOnTitle: false,
  } as const
  editor.mapDocument((d) => applyFooter(d, d.pages, options))
  const page = await reopen()
  expect(footerOf(page)).toEqual(options)
  expect(page.elements).toHaveLength(3)
})

it('a fade keeps its duration and advance time', async () => {
  editor.mapDocument((d) => {
    const page = d.pages[0]!
    setTransition(page, 'fade', 1600)
    page.advanceAfter = 4300
  })
  expect(await reopen()).toMatchObject({
    transition: { effect: 'fade', duration: 1600 },
    advanceAfter: 4300,
  })
})

it('opacity fades both the gradient and its outline', async () => {
  const box = createShape({
    stroke: '#114477',
    strokeWidth: 5,
    fill: {
      type: 'linear',
      angle: 90,
      stops: [
        { offset: 0, color: '#336699' },
        { offset: 1, color: '#ff000080' },
      ],
    },
  })
  editor.addElements([box])
  editor.updateElements([box.id], { opacity: 0.5 })
  expect((await reopen()).elements).toMatchObject([
    { stroke: '#11447780', fill: { stops: [{ color: '#33669980' }, { color: '#ff000040' }] } },
  ])
})

it('a translucent arrow stays translucent', async () => {
  const arrow = createLine({ stroke: '#448822', endCap: 'triangle' })
  editor.addElements([arrow])
  editor.updateElements([arrow.id], { opacity: 0.5 })
  expect((await reopen()).elements).toMatchObject([{ stroke: '#44882280', endCap: 'triangle' }])
})

it('a new list keeps the space for its bullets at each level', async () => {
  const box = createText({
    text: 'Plan\nCost',
    fontSize: 40,
    paragraphs: [{ runs: [{ text: 'Plan' }] }, { level: 1, runs: [{ text: 'Cost' }] }],
  })
  editor.addElements([box])
  editor.updateElements([box.id], { listStyle: 'bullet', bulletSize: 125 })
  expect((await reopen()).elements).toMatchObject([
    { paragraphs: [{ marker: { x: 0, indent: 70 } }, { marker: { x: 56, indent: 126 } }] },
  ])
})

it('indenting an item keeps the numbers shown on the slide', async () => {
  const box = createText({
    text: 'Plan\nCost\nScope',
    listStyle: 'number',
    numberStyle: 'romanUcPeriod',
    numberStart: 4,
  })
  formatParagraphs(box, { start: 5, end: 9 }, (p) => ({ ...p, level: 1 }))
  editor.addElements([box])
  const back = (await reopen()).elements[0] as TextElement
  expect(paragraphMarkers(back.paragraphs!)).toEqual(['IV.', 'V.', 'VI.'])
})

it('only the selected words reopen with their text effects', async () => {
  const box = createText({ text: 'The fast fox' })
  const effects = {
    fontWeight: 700,
    italic: true,
    underline: true,
    strike: true,
    textTransform: 'uppercase',
    letterSpacing: 0.1,
    color: '#123456',
  } as const
  styleRange(box, 4, 8, effects)
  editor.addElements([box])
  const back = (await reopen()).elements[0] as TextElement
  expect(
    back.paragraphs![0]!.runs.map((r) => ({ text: r.text, ...resolveStyle(back, r) })),
  ).toMatchObject([
    { text: 'The ', italic: false },
    { text: 'fast', ...effects },
    { text: ' fox', italic: false },
  ])
})
