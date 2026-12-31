// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { contentsOf, readConfig, type Collection } from '../src/config'
import { placesOf, websiteOf } from '../src/places'
import { openContent } from '../src/repository'
import { fakeContent, GITHUB_TOKEN } from './fake-content'

const collection = (fields: string, more = '') =>
  contentsOf(
    readConfig(
      `content: [{ name: posts, type: collection, path: src/content/posts, ${more} fields: [${fields}] }]`,
    ).items,
  )[0] as Collection
const named = (content: Collection) =>
  Object.fromEntries(Object.entries(placesOf(content)).map(([place, field]) => [place, field.name]))

it('the title, the text, the cover, its description, the date and the draft mark are found', () => {
  const ours = `{ name: title, type: string }, { name: date, type: date }, { name: tags, type: string, list: true },
    { name: excerpt, type: text }, { name: image, type: image }, { name: imageAlt, type: string },
    { name: draft, type: boolean }, { name: body, type: rich-text }`
  expect(named(collection(ours))).toEqual({
    title: 'title',
    text: 'body',
    cover: 'image',
    alt: 'imageAlt',
    date: 'date',
    draft: 'draft',
  })
  const others = `{ name: updated, type: date }, { name: headline, type: string }, { name: icon, type: image },
    { name: hero, type: image }, { name: text, type: rich-text }, { name: pubDate, type: date }`
  expect(named(collection(others, 'view: { primary: headline },'))).toEqual({
    title: 'headline',
    text: 'text',
    cover: 'hero',
    date: 'pubDate',
  })
  // data has no title to write large, and what cannot be changed has no place
  expect(named(collection('{ name: price, type: number }'))).toEqual({})
  expect(
    named(
      collection('{ name: title, type: string }, { name: draft, type: boolean, hidden: true }'),
    ),
  ).toEqual({ title: 'title' })
})

async function website(files: Record<string, string>, homepage = '') {
  const { github, fetch } = fakeContent(files)
  github.state.homepage = homepage
  return websiteOf(await openContent({ repository: 'ada/bakery', token: GITHUB_TOKEN, fetch }))
}

it('the website’s name and address come from its project, else from the repository', async () => {
  const project = {
    'web/astro.config.mjs':
      "export default defineConfig({\n  site: 'https://bakery.example',\n})\n",
    'web/src/content/blog.json': '{ "site": "Ada’s Bakery" }',
    'web/src/pages/blog/[...slug]/index.astro': '',
  }
  const posts = collection('{ name: title, type: string }')
  const ours = await website(project, 'https://other.example')
  expect(ours).toMatchObject({ name: 'Ada’s Bakery', address: 'https://bakery.example/' })
  expect(ours.addressOf('src/content/posts/面包.md', posts)).toBe(
    'https://bakery.example/blog/%E9%9D%A2%E5%8C%85/',
  )
  const other = await website({ 'a.md': '' }, 'https://other.example/home')
  expect(other).toMatchObject({ name: 'bakery', address: 'https://other.example/home' })
  expect(other.addressOf('src/content/posts/a.md', posts)).toBe('https://other.example/home')
  expect(await website({ 'a.md': '' }, 'javascript:alert(1)')).not.toHaveProperty('address')
})
