// SPDX-License-Identifier: Apache-2.0
// docs/spec/translate-offline.md, Marks: Chinese, Japanese and Thai.
import { expect, it } from 'vitest'
import { anchored } from '../src/anchors'

it('a format goes where its words stand, and the rest keeps the format of the paragraph', () => {
  const asked = anchored(
    '<1>The </1><2>net income</2><3> rose by </3><4>12.5%</4><5>, see </5><6>our website</6><7/><8> now.</8>',
  )!
  expect(asked.texts.map(({ text }) => text)).toEqual([
    'The net income rose by 12.5%, see our website [7]  now.',
    'The',
    'net income',
    'rose by',
    '12.5%',
    ', see',
    'our website',
    'now.',
  ])
  expect(
    asked.join([
      '净利润增长了12.5%，请参阅我们的网站 [7] 。',
      '该',
      '净利润',
      '上升',
      '12.5%',
      '见',
      '我们的网站。',
      '现在',
    ]),
  ).toBe(
    '<2>净利润</2><1>增长了</1><4>12.5%</4><3>，请参阅</3><6>我们的网站</6><7/><5>。</5><8></8>',
  )
})

it('a bold word that is not found makes nothing else bold', () => {
  const asked = anchored('<1>Although it was approved, </1><2>several members</2><3> asked.</3>')!
  expect(asked.join(['虽然获得批准，但几位成员提出要求。', '虽然批准', '几名成员', '问'])).toBe(
    '<1>虽然获得批准，但几位成员提出要求。</1><2></2><3></3>',
  )
})

it('a thing in the line that was lost or doubled refuses the translation', () => {
  const asked = anchored('<1>Name</1><2/><3>Address</3>')!
  expect(asked.join(['姓名 [2] 地址', '姓名', '地址'])).toBe('<1>姓名</1><2/><3>地址</3>')
  expect(asked.join(['姓名地址', '姓名', '地址'])).toBe('')
  expect(asked.join(['姓名[2]地址[2]', '姓名', '地址'])).toBe('')
})

it('a text without marks, or with numbers in brackets of its own, is not taken apart', () => {
  expect(anchored('Plain')).toBeNull()
  expect(anchored('<1>As in </1><2>[3]</2>')).toBeNull()
})
