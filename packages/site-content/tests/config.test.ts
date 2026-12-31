// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { contentsOf, mediaFor, readConfig, type Collection } from '../src/config'
import { DataError } from '../src/entry'

const CONFIG = `
media:
  - { name: images, input: public/assets, output: /assets, categories: [image], maxsize: 2MB }
  - { name: papers, input: public/files, output: /files, extensions: [.PDF] }
components:
  seo: { type: object, label: SEO, fields: [{ name: title, type: string }] }
i18n: { default: en, locales: [en, { code: fr, label: Français }] }
content:
  - name: blog
    label: Blog
    type: group
    items:
      - name: posts
        type: collection
        path: /src/content/posts/
        filename: '{primary}.md'
        view: { fields: [title, date], default: { sort: date, order: desc } }
        operations: { delete: false }
        i18n: { scheme: files, path: { type: filename, position: suffix, default: omit } }
        fields:
          - { name: title, type: string, required: true, pattern: { regex: '^[A-Z]', message: Begin large } }
          - { name: seo, component: seo, label: Search }
          - { name: tags, type: string, list: { max: 3 } }
          - { name: topics, type: select, options: { multiple: true, min: 1, values: [a, b] } }
          - { name: parts, type: block, blocks: [] }
          - { name: cover, type: image, options: { maxsize: 1MB } }
          - { name: paper, type: file, options: { media: papers } }
  - { name: settings, type: file, path: data/settings.yml, fields: [{ name: title, type: string }] }
  - { name: robots, type: file, path: public/robots.txt }
  - { name: more, type: file, path: data/more.toml, fields: [{ name: a, type: string }] }
`

it('a .pages.yml is read with its groups, components, libraries and languages', () => {
  const config = readConfig(CONFIG)
  expect(config.problems).toEqual([])
  expect(config.items[0]).toMatchObject({ type: 'group', label: 'Blog' })
  const [posts, settings, robots, more] = contentsOf(config.items) as [Collection, ...Collection[]]
  expect(posts).toMatchObject({
    path: 'src/content/posts',
    format: 'front-matter',
    may: { create: true, rename: true, delete: false },
    view: { by: 'date', descending: true },
    locales: {
      default: 'en',
      codes: [{ code: 'en' }, { code: 'fr', label: 'Français' }],
      place: { at: 'suffix', omit: true },
    },
  })
  const [title, seo, tags, topics, , cover, paper] = posts.fields
  expect(title!.pattern!.message).toBe('Begin large')
  expect(seo).toMatchObject({ type: 'object', label: 'Search', fields: [{ name: 'title' }] })
  expect(tags!.list).toEqual({ max: 3 })
  expect(topics!.list).toEqual({ min: 1 })
  expect(mediaFor(config, cover!)).toMatchObject({ name: 'images', maxBytes: 1 << 20 })
  expect(mediaFor(config, cover!)!.extensions).toContain('webp')
  expect(mediaFor(config, paper!)).toMatchObject({ name: 'papers', extensions: ['pdf'] })
  expect([settings, robots, more].map((each) => each!.format)).toEqual(['yaml', 'text', 'other'])
})

it('a field or a format this app does not know is shown and never changed', () => {
  const fields = contentsOf(readConfig(CONFIG).items)[0]!.fields
  expect(fields.find(({ name }) => name === 'parts')!.type).toBe('other')
})

it('what is wrong in a .pages.yml is named, and the rest is read', () => {
  const { items, problems } = readConfig(`
content:
  - { name: a, type: collection, path: ../secrets }
  - { name: b, type: page, path: x }
  - { name: c, type: file, path: c.yml, fields: [{ type: string }, { name: x, type: string, pattern: '(' }] }
  - { name: c, type: file, path: d.yml }
  - { name: d, type: file, path: e.md, i18n: true }
`)
  expect(problems).toEqual([
    { at: 'content[0].path', reason: 'path' },
    { at: 'content[1]', reason: 'type' },
    { at: 'content[2].fields[0]', reason: 'name' },
    { at: 'content[2].fields[1].pattern', reason: 'pattern' },
    { at: 'content[3]', reason: 'twice' },
    { at: 'content[4].i18n', reason: 'locales' },
  ])
  expect(contentsOf(items).map(({ name, format }) => [name, format])).toEqual([
    ['c', 'yaml'],
    ['d', 'other'],
  ])
  expect(() => readConfig('a: [')).toThrow(DataError)
})

it('a component that holds itself ends', () => {
  const { items } = readConfig(`
components: { box: { type: object, fields: [{ name: box, component: box }] } }
content: [{ name: a, type: file, path: a.yml, fields: [{ name: box, component: box }] }]
`)
  expect(JSON.stringify(items)).toContain('"type":"other"')
})
