// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
// editor source modules — all side-effect-free (no components / CSS / DOM at import time)
import { editor } from '../../artboard/src/store/editorStore.svelte'
import { createDocument, docFromTemplate } from '@gladoffice/artboard/utils/factory'
import { parseGladOfficeFile, serializeDoc } from '@gladoffice/artboard/export/gladoffice-file'
import type { CanvasElement, Template } from '@gladoffice/artboard/types'

const here = dirname(fileURLToPath(import.meta.url))
const templatesDir = join(here, '..', 'templates')
const files = readdirSync(templatesDir)
  .filter((f) => f.endsWith('.json'))
  .sort()
const templates = files.map(
  (f) => JSON.parse(readFileSync(join(templatesDir, f), 'utf8')) as Template,
)

function countElements(els: CanvasElement[]): number {
  let n = 0
  for (const el of els) {
    n++
    if (el.type === 'group') n += countElements(el.children)
  }
  return n
}

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 100, height: 100 }))
})

describe('every template loads into the real editor store and survives a .glad round-trip', () => {
  it.each(templates.map((t) => [t.id, t] as [string, Template]))('%s', (_id, template) => {
    const doc = docFromTemplate(template)

    // 1) loads cleanly into the actual editor store
    editor.loadDoc(doc)
    const s = editor
    expect(s.doc.id).toBe(doc.id)
    expect(s.doc.pages).toHaveLength(template.pages.length)
    expect(s.past).toHaveLength(0)
    expect(s.future).toHaveLength(0)
    expect(s.dirty).toBe(false)
    expect(s.selection).toHaveLength(0)

    // 2) pages are deep-cloned with fresh ids; element counts preserved
    doc.pages.forEach((p, i) => {
      expect(p.id).not.toBe(template.pages[i].id)
      expect(countElements(p.elements)).toBe(countElements(template.pages[i].elements))
    })

    // 3) .glad serialize → parse is lossless for the document shape (and never throws)
    const parsed = parseGladOfficeFile(serializeDoc(doc))
    expect(parsed.width).toBe(template.width)
    expect(parsed.height).toBe(template.height)
    expect(parsed.pages).toHaveLength(template.pages.length)
    parsed.pages.forEach((p, i) => {
      expect(countElements(p.elements)).toBe(countElements(doc.pages[i].elements))
    })
  })
})
