// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { en } from '../src/i18n/en'
import { importStrip, readableList } from '../src/import-report'

describe('the strip above an opened .pptx', () => {
  it('lists slide numbers with separators in every language', () => {
    expect(readableList('en', ['1', '2', '3', '5'])).toBe('1, 2, 3, and 5')
    expect(readableList('zh', ['1', '2', '3', '5'])).toBe('1、2、3和5')
  })

  it('is not shown when Slides shows the deck as it is', () => {
    expect(importStrip(undefined)).toBeNull()
    expect(
      importStrip({
        compat: [],
        items: [{ code: 'placeholder.flattened', severity: 'info', slide: 0, count: 2 }],
      }),
    ).toBeNull()
  })

  it('groups what looks different, with slide numbers from 1', () => {
    expect(
      importStrip({
        compat: [],
        items: [
          { code: 'text.vertical-align', severity: 'approx', slide: 2, count: 1 },
          { code: 'text.bullet', severity: 'approx', slide: 0, count: 1 },
          { code: 'picture.stretched-crop', severity: 'approx', slide: 0, count: 3 },
          { code: 'master.decorations', severity: 'info', slide: 1, count: 1 },
        ],
      }),
    ).toEqual({
      headline: { key: 'importImported' },
      label: { key: 'importStripLabel' },
      listKey: 'importSlideList',
      details: [
        { key: 'importText', slides: [1, 3] },
        { key: 'importPictures', slides: [1] },
      ],
    })
  })

  it('names the comments of PowerPoint 365, which are not shown', () => {
    expect(
      importStrip({
        compat: [],
        items: [{ code: 'comment.threaded', severity: 'lost', slide: 1, count: 3 }],
      })?.details,
    ).toEqual([{ key: 'importComments', slides: [2] }])
  })

  it('lists what the editor cannot edit yet with the objects it cannot show', () => {
    expect(
      importStrip({
        compat: [
          { code: 'chart', slide: 3 },
          { code: 'smartart', slide: 0 },
        ],
        items: [],
      })?.details,
    ).toEqual([{ key: 'importObjects', slides: [1, 4] }])
  })

  it('the strip names the product a converted file came from', () => {
    const item = { code: 'text.bullet', severity: 'approx', slide: 0, count: 1 } as const
    // a .pptx, .ppt or .odp says PowerPoint, byte for byte as before
    expect(importStrip({ compat: [], items: [item] })?.headline).toEqual({ key: 'importImported' })
    expect(en.importImported).toBe('Imported from PowerPoint. Some things look a little different.')
    for (const source of ['Keynote', 'Visio', 'Publisher'] as const)
      expect(importStrip({ compat: [], items: [item], source })?.headline).toEqual({
        key: 'importImportedFrom',
        values: { format: source },
      })
    expect(en.importImportedFrom).toBe(
      'Imported from {format}. Some things look a little different.',
    )
  })

  it('the region label names the product a converted file came from', () => {
    const item = { code: 'text.bullet', severity: 'approx', slide: 0, count: 1 } as const
    expect(importStrip({ compat: [], items: [item] })?.label).toEqual({ key: 'importStripLabel' })
    expect(en.importStripLabel).toBe('About this PowerPoint file')
    expect(importStrip({ compat: [], items: [item], source: 'Publisher' })?.label).toEqual({
      key: 'importStripLabelFrom',
      values: { format: 'Publisher' },
    })
    expect(en.importStripLabelFrom).toBe('About this {format} file')
  })

  it('a design lists pages, a deck slides, whatever the source', () => {
    const item = { code: 'text.bullet', severity: 'approx', slide: 0, count: 1 } as const
    expect(importStrip({ compat: [], items: [item], source: 'Keynote' })?.listKey).toBe(
      'importSlideList',
    )
    expect(importStrip({ compat: [], items: [item] }, 'design')?.listKey).toBe('importPageList')
    expect(importStrip({ compat: [], items: [item], source: 'Visio' }, 'design')?.listKey).toBe(
      'importPageList',
    )
    expect(en.importPageList).toBe('Pages {list}')
  })

  it('a file of a newer version shows its notice with nothing to list', () => {
    const newer = { schema: 6, minor: 2 }
    for (const kind of ['design', 'slides'] as const)
      expect(importStrip({ compat: [], items: [], newer }, kind)).toMatchObject({
        headline: { key: 'importNewer' },
        label: { key: 'importNewerLabel' },
        details: [],
      })
    expect(en.importNewer).toContain('newer version of GladOffice')
    expect(en.importNewer).toContain('Save As')
  })
})
