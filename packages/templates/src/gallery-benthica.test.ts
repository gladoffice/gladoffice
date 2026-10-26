// SPDX-License-Identifier: MIT
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { CanvasElement, GroupElement, TextElement } from '../../artboard/src/types'

it('Benthica preserves every descent entry as editable text without scroll spacers', () => {
  const t = JSON.parse(
    readFileSync(join(__dirname, '../templates/website-benthica-tg06.json'), 'utf8'),
  )
  const elements: Record<string, unknown>[] = []
  const walk = (es: typeof elements) => {
    for (const e of es) {
      elements.push(e)
      if (e.type === 'group') walk(e.children as typeof elements)
    }
  }
  t.pages.forEach((p: { elements: typeof elements; autoLayout: unknown }) => {
    expect(p.autoLayout).toBeTruthy()
    walk(p.elements)
  })
  expect(t.pages.map((p: { id: string }) => p.id)).toEqual([
    'home',
    'twilight',
    'midnight',
    'hadal',
  ])
  const logs = elements.filter((e) => e.type === 'text' && /^entry-\d+-body$/.test(String(e.id)))
  expect(logs).toHaveLength(17)
  expect(logs[0]?.text).toMatch(/^Hatch sealed at 06:12/)
  expect(logs.at(-1)?.text).toMatch(/The log ends where the light begins\.$/)
  expect(JSON.stringify(t.pages)).not.toContain('pin-scrub')
  expect(t.source.site).toBe('benthica')
  expect(
    elements
      .filter((e) => e.type === 'image')
      .every((e) => String(e.src).startsWith('asset:benthica-')),
  ).toBe(true)
})

it('Benthica keeps its instrument and sonar details native and editable', () => {
  const t = JSON.parse(
    readFileSync(join(__dirname, '../templates/website-benthica-tg06.json'), 'utf8'),
  )
  for (const page of t.pages) {
    const elements = new Map<string, CanvasElement>()
    const walk = (es: CanvasElement[]) =>
      es.forEach((e) => {
        elements.set(e.id, e)
        if (e.type === 'group') walk(e.children)
      })
    walk(page.elements)
    expect(elements.get('hud-progress')?.type).toBe('shape')
    expect(elements.get('hud-depth')?.type).toBe('text')
    expect(elements.get('depth-tape')?.layout?.pin).toBe('stay')
    expect(elements.get('tape-index-line')?.width).toBe(34)
    expect((elements.get('tape-track') as GroupElement)?.animation?.params?.over).toBe('page')
    expect(
      (elements.get('tape-track') as GroupElement)?.children.some(
        (e: CanvasElement) => e.id === 'tape-mid-ticks',
      ),
    ).toBe(true)
    expect((elements.get('hud-mission') as TextElement)?.text).toContain('DSV VELA')
  }
  const all = JSON.stringify(t.pages)
  expect(all).toContain('tape-zone-200')
  expect(all).toContain('tape-contact-612')
  expect(all).toContain('tape-floor-hatch-5')
  expect(all).toContain('SONAR — ZONE BOUNDARY · MESOPELAGIC')
  expect(all).toContain('BOTTOM CONTACT · SKIDS DOWN')
})
