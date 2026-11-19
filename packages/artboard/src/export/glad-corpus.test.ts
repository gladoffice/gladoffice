// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Opt-in sweep over local designs (tests/glad-corpus-sweep.ts; docs/spec/architecture.md, Corpus round trips).
// Every .glad saves the same twice (the file is stable) and takes an edit that survives a
// save and reopen; every design, imported deck and placed picture exports SVG (each page)
// and HTML (the website folder or the single file its kind writes) with its text and no
// outside request. PowerPoint is glad-corpus-pptx.test.ts; pictures, PDF and print need a
// browser (e2e/web, `gladoffice render`).
import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import type { CanvasElement } from '../types'
import { parseGladOfficeFile, serializeDoc } from './gladoffice-file'
import { exportHtml, htmlPageFiles, resolveKind } from './html/bundle'
import { pageToSvg } from './svg'
import {
  corpusDirs,
  finish,
  missing,
  openCorpus,
  timed,
  words,
  type Row,
} from '../../tests/glad-corpus-sweep'
import { forEachElement } from '../utils/pages'

const MARK = 'EDITED-ÄÖ-编辑'

describe.skipIf(!corpusDirs.length)('glad corpus', () => {
  it(
    'every design opens, saves stable, keeps an edit and exports SVG and HTML',
    { timeout: 3_600_000 },
    async () => {
      const rows: Row[] = []
      for await (const { row, doc, text } of openCorpus(rows)) {
        const expected = words(doc)
        if (text !== undefined) {
          await timed(row, 'save', () => {
            const once = serializeDoc(doc)
            if (serializeDoc(parseGladOfficeFile(once)) !== once)
              row.problems.push('save: a reopened file saves differently')
            const lost = missing(expected, words(parseGladOfficeFile(once)).join('\n'))
            if (lost.length) row.problems.push(`save: ${lost.length} words lost`)
          })
          await timed(row, 'edit', () => {
            const edited = structuredClone(doc)
            let target: CanvasElement | undefined
            for (const page of edited.pages)
              forEachElement(page, (el) => {
                if (!target && el.type === 'text' && !el.field) target = el
              })
            const first = edited.pages[0]?.elements[0]
            if (first) first.x += 7
            if (target?.type === 'text') target.text = `${target.text} ${MARK}`
            const saved = serializeDoc(edited)
            const back = parseGladOfficeFile(saved)
            if (first && back.pages[0]!.elements[0]!.x !== first.x)
              row.problems.push('edit: move lost')
            if (target && !saved.includes(MARK)) row.problems.push('edit: text edit lost')
          })
        }
        let svgText = ''
        await timed(row, 'svg', () => {
          for (let i = 0; i < doc.pages.length; i++) {
            const parsed = new DOMParser().parseFromString(pageToSvg(doc, i), 'image/svg+xml')
            if (parsed.querySelector('parsererror'))
              row.problems.push(`svg: page ${i + 1} is not XML`)
            svgText += parsed.documentElement.textContent ?? ''
          }
        })
        const svgLost = missing(expected, svgText)
        if (svgLost.length)
          row.problems.push(`svg: ${svgLost.length}/${expected.length} words missing`)
        const kind = resolveKind(doc)
        await timed(row, 'html', async () => {
          const blob = await exportHtml(doc, kind, { uiLang: 'en' })
          const bytes = new Uint8Array(await blob.arrayBuffer())
          let html = ''
          if (blob.type === 'application/zip') {
            const zip = unzipSync(bytes)
            for (const page of htmlPageFiles(doc, kind))
              if (!zip[page]) row.problems.push(`html: ${page} is missing from the folder`)
            for (const [path, data] of Object.entries(zip))
              if (path.endsWith('.html')) html += strFromU8(data)
          } else html = strFromU8(bytes)
          const dom = new DOMParser().parseFromString(html, 'text/html')
          const lost = missing(expected, dom.body?.textContent ?? '')
          if (lost.length)
            row.problems.push(`html: ${lost.length}/${expected.length} words missing`)
          // no third-party request: pictures, styles and scripts come from the folder or the file
          for (const el of dom.querySelectorAll('[src],link[href]')) {
            const url = el.getAttribute('src') ?? el.getAttribute('href') ?? ''
            if (/^(https?:)?\/\//i.test(url))
              row.problems.push(`html: <${el.localName}> loads ${url.slice(0, 60)}`)
          }
        })
      }
      expect(rows.length).toBeGreaterThan(0)
      // a crash or a lost word fails the sweep; the report names every file
      expect(finish(rows, 'CORPUS_REPORT')).toEqual([])
    },
  )
})
