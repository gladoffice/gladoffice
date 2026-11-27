// SPDX-License-Identifier: Apache-2.0
// A website as its HTML export writes it with its standard pages: 404, blog, category and
// tag pages and every post's links (docs/spec/editors/website-app.md, Standard pages).
import { slugify } from '../export/html/assets'
import { resolveKind } from '../export/html/kind'
import type { ArtboardDocument, Page } from '../types'
import { applyPost, articlePage, listPage, postSummary } from './generate'
import { postsOf, taxonomiesOf } from './posts'
import { STD, standardId, withoutGenerated } from './standard'
import { standardStrings } from './standard-strings'
import { format } from '@gladoffice/i18n'

const POSTS_PER_PAGE = 10

function taxonomyIds(names: string[], kind: 'category' | 'tag'): Map<string, string> {
  const used = new Set<string>()
  return new Map(
    names.map((name) => {
      const base = `${STD}${kind}-${slugify(name) || 'item'}`
      let id = base
      for (let n = 2; used.has(id); n++) id = `${base}-${n}`
      used.add(id)
      return [name, id]
    }),
  )
}

/** The website's HTML export with published posts and its enabled standard pages. */
export async function standardExportDoc(
  doc: ArtboardDocument,
  lang: string,
): Promise<ArtboardDocument> {
  doc = withoutGenerated(doc)
  if (resolveKind(doc) !== 'site') return doc
  if (doc.pages.some((page) => page.post?.draft))
    doc = { ...doc, pages: doc.pages.filter((page) => !page.post?.draft) }

  const posts = postsOf(doc)
  const switches = doc.site?.standardPages
  const lists = switches?.lists && posts.length > 0
  if (!switches?.article && !posts.length) return doc

  const summaries = posts.map(postSummary)
  const taxonomies = lists ? taxonomiesOf(posts) : { categories: [], tags: [] }
  const tagIds = taxonomyIds(taxonomies.tags, 'tag')
  const generated: Page[] = []
  if (switches?.article || lists) {
    const strings = await standardStrings(lang)
    if (switches?.article) {
      generated.push(
        articlePage(doc, {
          strings,
          id: standardId('404'),
          name: strings['Page not found'],
          variant: '404',
        }),
      )
    }
    if (lists) {
      const categoryIds = taxonomyIds(taxonomies.categories, 'category')
      const categories = Array.from(categoryIds, ([name, page]) => ({ name, page }))
      const blog = standardId('blog')
      const blogIds = Array.from({ length: Math.ceil(posts.length / POSTS_PER_PAGE) }, (_, i) =>
        i === 0 ? blog : `${blog}-${i + 1}`,
      )
      generated.push(
        ...blogIds.map((id, i) =>
          listPage(doc, {
            strings,
            id,
            name: strings.Blog,
            title: strings.Blog,
            posts: summaries.slice(i * POSTS_PER_PAGE, (i + 1) * POSTS_PER_PAGE),
            categories,
            prev: blogIds[i - 1],
            next: blogIds[i + 1],
          }),
        ),
      )
      for (const [category, id] of categoryIds) {
        const title = format(strings['Category: {name}'], { name: category })
        generated.push(
          listPage(doc, {
            strings,
            id,
            name: title,
            title,
            posts: summaries.filter((post) => post.category === category),
            categories,
          }),
        )
      }
      for (const [tag, id] of tagIds) {
        const title = format(strings['Tag: {name}'], { name: tag })
        generated.push(
          listPage(doc, {
            strings,
            id,
            name: title,
            title,
            posts: summaries.filter((_, i) => posts[i]!.post.tags?.includes(tag)),
            categories,
          }),
        )
      }
    }
  }

  const neighbors = new Map(
    posts.map(({ id }, i) => [id, { prev: summaries[i + 1], next: summaries[i - 1] }]),
  )
  const tagPage = lists ? (tag: string) => tagIds.get(tag) : undefined
  const pages = doc.pages.map((page) => {
    const links = neighbors.get(page.id)
    return links ? applyPost(page, page.post, { ...links, tagPage }) : page
  })
  return generated.length || pages.some((page, i) => page !== doc.pages[i])
    ? { ...doc, pages: [...pages, ...generated] }
    : doc
}
