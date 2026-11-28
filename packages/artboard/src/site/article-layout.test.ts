// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { articleLayout } from './article-layout'
import type { RoleStyles, RoleTextStyle } from './role-styles'

const body: RoleTextStyle = {
  fontFamily: 'Georgia',
  fontSize: 20,
  fontWeight: 400,
  lineHeight: 1.5,
  letterSpacing: 0,
  color: '#222222',
  italic: false,
}

const styles: RoleStyles = {
  text: { body },
  background: '#ffffff',
  section: { padding: { l: 32, r: 40, t: 64, b: 12 }, gap: 12 },
}

it('the body column holds about 70 characters at the body size', () => {
  const layout = articleLayout(styles, 1440)
  expect(layout.measure).toBe(700)
  expect(layout.side).toBe(40)
  expect(layout.bandPadding).toEqual({ t: 64, b: 48 })
  expect(layout.gap).toBe(30)
  expect(layout.headingGap).toBe(60)
  expect(articleLayout({ ...styles, text: {} }, 1440).measure).toBe(680)
  expect(
    articleLayout({ ...styles, text: { body: { ...body, fontSize: 30 } } }, 1440).measure,
  ).toBe(760)
})

it('a missing role falls back along its chain', () => {
  const label = { ...body, fontSize: 14 }
  const title = { ...body, fontSize: 50, tablet: 40, phone: 30 }
  const subtitle = { ...body, fontSize: 24 }
  const { parts } = articleLayout({ ...styles, text: { body, label, title, subtitle } }, 1440)
  expect(parts).toMatchObject({
    category: label,
    title,
    meta: label,
    lead: subtitle,
    heading: { ...title, fontSize: 30, tablet: 24, phone: 18 },
    body,
    list: body,
    quote: body,
    caption: label,
    tag: label,
    nav: body,
  })
  const heading = { ...body, fontSize: 32 }
  expect(articleLayout({ ...styles, text: { heading } }, 1440).parts.title).toEqual(heading)
})

it('the column never overflows a narrow page', () => {
  const layout = articleLayout(styles, 360)
  expect(layout.measure).toBe(360 - 2 * layout.side)
  const small = articleLayout(
    { ...styles, section: { padding: { l: 0, r: 0, t: 0, b: 0 }, gap: 0 } },
    360,
  )
  expect(small.side).toBe(24)
  expect(small.measure).toBe(312)
})
