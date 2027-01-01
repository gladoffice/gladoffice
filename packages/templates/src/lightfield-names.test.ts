// SPDX-License-Identifier: MIT
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import type { CanvasElement } from '@gladoffice/artboard/types'

it('no template light field carries a hard-coded name', () => {
  for (const id of [
    'thessaloniki-shelter-friends-astra150',
    'mobile-video-every-story-starts-as-a-mess-g41405',
  ]) {
    const template = JSON.parse(
      readFileSync(new URL(`../templates/${id}.json`, import.meta.url), 'utf8'),
    )
    const fields: CanvasElement[] = []
    const visit = (el: CanvasElement) => {
      if (el.type === 'lightfield') fields.push(el)
      if (el.type === 'group') el.children.forEach(visit)
    }
    for (const page of template.pages) page.elements.forEach(visit)
    expect(fields.length).toBeGreaterThan(0)
    for (const el of fields) expect(el, el.id).not.toHaveProperty('name')
  }
})
