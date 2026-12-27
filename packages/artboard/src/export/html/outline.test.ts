// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { createDocument, createGroup, createPage, createText } from '../../utils/factory'
import { buildHtmlFiles } from './bundle'

it('deck README links use the shown slide numbers', () => {
  const doc = createDocument({ width: 960, height: 540 })
  const hidden = { ...createPage(), hidden: true, name: 'Draft' }
  const end = { ...createPage(), name: 'End' }
  doc.pages.push(hidden, end)
  doc.pages[0]!.elements.push(
    createText({ text: 'Next', link: { page: end.id } }),
    createText({ text: 'Skip', link: { page: hidden.id } }),
  )
  const files = buildHtmlFiles(doc, 'deck')
  expect(files.get('index.html')).toContain('href="#2"')
  const md = files.get('README.md')
  expect(md).toContain('- Links to: slide 2\n')
  expect(md).toContain('### Page 2 · End')
  expect(md).not.toContain('Draft')
})

it('hidden groups leave no text, links or effects in the README', () => {
  const doc = createDocument({ width: 960, height: 540 })
  doc.pages[0]!.elements.push(
    createGroup({
      hidden: true,
      children: [
        createText({
          text: 'Internal',
          link: { url: 'https://example.org/' },
          animation: { effect: 'fly-up', duration: 600, delay: 0, trigger: 'auto', order: 0 },
        }),
      ],
    }),
    createText({ text: 'Public' }),
  )
  const md = buildHtmlFiles(doc, 'design').get('README.md')
  expect(md).toContain('Public')
  expect(md).not.toMatch(/Internal|example\.org|Entrance animations: fly-up/)
})

it('Windows device names get unique paths and working links', () => {
  const doc = createDocument({ width: 960, height: 540 })
  for (const name of ['CON', 'Con', 'con-page', 'com1', 'LPT9', 'Contact'])
    doc.pages.push({ ...createPage(), name })
  doc.pages[0]!.elements.push(createText({ text: 'Visit', link: { page: doc.pages[2]!.id } }))
  const files = buildHtmlFiles(doc, 'site')
  expect([...files.keys()].filter((k) => k.endsWith('.html'))).toEqual([
    'index.html',
    'con-page.html',
    'con-page-2.html',
    'con-page-3.html',
    'com1-page.html',
    'lpt9-page.html',
    'contact.html',
  ])
  expect(files.get('index.html')).toContain('href="con-page-2.html"')
})
