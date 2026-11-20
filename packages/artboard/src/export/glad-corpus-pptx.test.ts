// SPDX-License-Identifier: Apache-2.0
// Opt-in sweep over local designs (tests/glad-corpus-sweep.ts; docs/spec/architecture.md, Corpus round trips):
// every design and deck the Export dialog offers PowerPoint for, every imported deck and
// every placed picture exports .pptx, which reimports with one slide per page and its text.
// Node's environment: the PowerPoint writer's zip refuses jsdom's typed arrays.
import { describe, expect, it } from 'vitest'
import { exportPptx, importPptx } from '@gladoffice/pptx-artboard'
import { exportsToSlides } from './formats'
import { forEachElement } from '../utils/pages'
import {
  corpusDirs,
  finish,
  missing,
  openCorpus,
  timed,
  words,
  type Row,
} from '../../tests/glad-corpus-sweep'

describe.skipIf(!corpusDirs.length)('glad corpus as PowerPoint', () => {
  it(
    'every design exports PowerPoint that reimports with its pages and text',
    { timeout: 3_600_000 },
    async () => {
      const rows: Row[] = []
      for await (const { row, doc } of openCorpus(rows)) {
        if (!exportsToSlides(doc.kind ?? 'design')) continue
        const expected = words(doc)
        await timed(row, 'pptx', async () => {
          const back = (await importPptx((await exportPptx(doc)).bytes)).doc
          if (back.pages.length !== doc.pages.length)
            row.problems.push(`pptx: ${back.pages.length} slides for ${doc.pages.length} pages`)
          const texts: string[] = []
          for (const page of back.pages)
            forEachElement(page, (el) => void (el.type === 'text' && texts.push(el.text)))
          const lost = missing(expected, texts.join('\n'))
          if (lost.length)
            row.problems.push(`pptx: ${lost.length}/${expected.length} words missing`)
        })
      }
      expect(rows.length).toBeGreaterThan(0)
      expect(finish(rows, 'CORPUS_PPTX_REPORT')).toEqual([])
    },
  )
})
