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

async function website(
  files: Record<string, string>,
  homepage = '',
  contents = [collection('{ name: title, type: string }')],
) {
  const { github, fetch } = fakeContent(files)
  github.state.homepage = homepage
  return websiteOf(
    await openContent({ repository: 'ada/bakery', token: GITHUB_TOKEN, fetch }),
    contents,
  )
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
  for (const [text, address] of [
    [
      "export default defineConfig({ base: 'x', site: 'https://one.example' })",
      'https://one.example/',
    ],
    ["// old: { site: 'https://old.example' }\nexport default {}", 'https://other.example/'],
  ] as const)
    expect(
      await website({ ...project, 'web/astro.config.mjs': text }, 'https://other.example'),
    ).toMatchObject({ address })
  const other = await website({ 'a.md': '' }, 'https://other.example/home')
  expect(other).toMatchObject({ name: 'bakery', address: 'https://other.example/home' })
  expect(other.addressOf('src/content/posts/a.md', posts)).toBe('https://other.example/home')
  expect(await website({ 'a.md': '' }, 'javascript:alert(1)')).not.toHaveProperty('address')
})

it('of two projects in one repository, the one that holds the articles is the website', async () => {
  const posts = collection('{ name: title, type: string }')
  const shop = { ...posts, path: 'shop/content/blog' }
  const blog = { ...posts, path: 'blog/src/content/posts' }
  const data = { ...posts, name: 'team', path: 'blog/src/content/team' }
  const files = {
    'blog/astro.config.mjs': "export default defineConfig({\n  site: 'https://blog.example',\n})\n",
    'blog/src/content/blog.json': '{ "site": "Blog" }',
    'blog/src/pages/blog/[...slug]/index.astro': '',
    'shop/hugo.toml': 'baseURL = "https://shop.example/"\n',
    'shop/assets/blog.json': '{ "site": "Shop" }',
    'shop/layouts/blog/page.html': '',
  }
  const ofShop = await website(files, '', [data, shop])
  expect(ofShop).toMatchObject({ name: 'Shop', address: 'https://shop.example/' })
  expect(ofShop.addressOf('shop/content/blog/rye.md', shop)).toBe('https://shop.example/blog/rye/')
  // the other project's address is not known, and this one's would be wrong
  expect(ofShop.addressOf('blog/src/content/team/ada.md', data)).toBeUndefined()
  const ofBlog = await website(files, '', [blog])
  expect(ofBlog).toMatchObject({ name: 'Blog', address: 'https://blog.example/' })
  expect(ofBlog.addressOf('blog/src/content/posts/rye.md', blog)).toBe(
    'https://blog.example/blog/rye/',
  )
})

it('an article of a Hugo project has its own address', async () => {
  const posts = { ...collection('{ name: title, type: string }'), path: 'web/content/blog' }
  const { github, fetch } = fakeContent({
    'web/hugo.toml': 'baseURL = "https://ada.example/shop/"\ntitle = "x"\n',
    'web/assets/blog.json': '{ "site": "Ada’s Bakery" }',
    'web/layouts/blog/page.html': '',
    'web/content/blog/index_.md': '---\ntitle: Index\n---\nurl: /no/\n',
    'web/content/blog/own.md': '---\nurl: /news/own/\n---\nurl: /no/\n',
    'web/content/blog/broken.md': '---\ntitle: "\n---\n',
    // of a theme, for its own example
    'exampleSite/hugo.toml': 'baseURL = "https://example.com/"\n',
  })
  const content = await openContent({ repository: 'ada/bakery', token: GITHUB_TOKEN, fetch })
  const site = await websiteOf(content, [posts])
  expect(site).toMatchObject({ name: 'Ada’s Bakery', address: 'https://ada.example/shop/' })
  const at = (name: string) => site.addressOf(`web/content/blog/${name}`, posts)
  const blog = 'https://ada.example/shop/blog/'
  expect(at('面包.md')).toBe(`${blog}%E9%9D%A2%E5%8C%85/`)
  // as Hugo makes an address of a file's name
  expect(at('2026/Rye Bread.md')).toBe(`${blog}2026/rye-bread/`)
  await content.load(['index_', 'own', 'broken'].map((name) => `web/content/blog/${name}.md`))
  expect(at('index_.md')).toBe(`${blog}index/`)
  expect(at('own.md')).toBe('https://ada.example/shop/news/own/')
  expect(at('broken.md')).toBe(`${blog}broken/`)
  // the address stays on the website, whatever the file says
  github.push({ 'web/content/blog/own.md': '---\nurl: //evil.example/\\evil.example\n---\n' })
  await content.refresh()
  await content.load(['web/content/blog/own.md'])
  expect(new URL(at('own.md')!).host).toBe('ada.example')
})
