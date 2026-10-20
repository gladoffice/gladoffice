// SPDX-License-Identifier: Apache-2.0
import { ELEMENT_ROLES, type CanvasElement } from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { ROLE_TABLE, roleRuleOf, styleRoleOf } from '../src/engine/roles'

const text = (more: Record<string, unknown>) =>
  ({ id: 't', type: 'text', text: 'x', ...more }) as unknown as CanvasElement

describe('style roles', () => {
  it('cover exactly the element roles', () => {
    expect(new Set(Object.keys(ROLE_TABLE))).toEqual(new Set(ELEMENT_ROLES))
  })

  it('follow the 5.8.1 table', () => {
    expect(ROLE_TABLE.title).toEqual({
      style: 'heading',
      font: 'heading',
      weight: 'item',
      colour: 'text',
    })
    expect(ROLE_TABLE.subtitle).toEqual({
      style: 'heading',
      font: 'heading',
      weight: 'kept',
      colour: 'muted',
    })
    expect(ROLE_TABLE.eyebrow).toEqual({
      style: 'heading',
      font: 'body',
      weight: 'kept',
      colour: 'primary',
    })
    expect(ROLE_TABLE.stat).toEqual({
      style: 'number',
      font: 'heading',
      weight: 'item',
      colour: 'primary',
    })
    expect(ROLE_TABLE.cta).toEqual({
      style: 'button',
      font: 'body',
      weight: 'kept',
      colour: 'on-accent',
    })
    expect(ROLE_TABLE.quote).toEqual({
      style: 'quote',
      font: 'accent',
      weight: 'item',
      colour: 'text',
    })
    expect(ROLE_TABLE['page-number']).toEqual({
      style: 'label',
      font: 'body',
      weight: 'kept',
      colour: 'muted',
    })
    expect(ROLE_TABLE.picture).toEqual({ style: 'frame' })
    expect(ROLE_TABLE.table).toEqual({ style: 'chart' })
  })

  it('leave logo, video and qr alone', () => {
    for (const role of ['logo', 'video', 'qr'] as const) {
      expect(ROLE_TABLE[role].style).toBeNull()
      expect(styleRoleOf(text({ role }))).toBeNull()
    }
  })

  it('fall back to the placeholder, then the footer', () => {
    expect(styleRoleOf(text({ placeholder: 'body2' }))).toBe('body')
    expect(styleRoleOf(text({ placeholder: 'heading2' }))).toBe('heading')
    expect(roleRuleOf(text({ footer: 'number' }))).toEqual(ROLE_TABLE['page-number'])
    expect(roleRuleOf(text({ footer: 'date' }))).toEqual(ROLE_TABLE.date)
    expect(roleRuleOf(text({ footer: 'text' }))).toEqual(ROLE_TABLE.footer)
  })

  it('use the deco kind of a decoration, else nothing', () => {
    expect(styleRoleOf({ id: 's', type: 'shape', deco: 'card' } as CanvasElement)).toBe('card')
    expect(styleRoleOf({ id: 's', type: 'line', deco: 'drawing' } as CanvasElement)).toBe('drawing')
    expect(styleRoleOf({ id: 's', type: 'shape' } as CanvasElement)).toBeNull()
  })
})
