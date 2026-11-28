// SPDX-License-Identifier: Apache-2.0
// A website as its HTML export writes it with its standard pages: 404, blog, category and
// tag pages and every post's links (docs/spec/editors/website-app.md, Standard pages).
import { slugify, uniqueSlug } from '../export/html/assets'
import { resolveKind } from '../export/html/kind'
import type { ArtboardDocument, Page } from '../types'
import { applyPost, articlePage, listPage, postSummary } from './generate'
import { postsOf, taxonomiesOf } from './posts'
import { standardId, withoutGenerated } from './standard'
import { standardStrings } from './standard-strings'
import { format } from '@gladoffice/i18n'

const POSTS_PER_PAGE = 10

/** each category's or tag's slug, unique among them (the export's `category/<slug>/`) */
export function taxonomySlugs(names: string[]): Map<string, string> {
  const used = new Set<string>()
  return new Map(names.map((name) => [name, uniqueSlug(slugify(name) || 'item', used)]))
}

function taxonomyPages(names: string[], kind: 'category' | 'tag', ids: Set<string>) {
  return new Map(
    Array.from(taxonomySlugs(names), ([name, slug]) => {
      const id = uniqueSlug(`standard-${kind}-${slug}`, ids)
      return [name, { id, generated: `${kind}/${slug}` }]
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
  const ids = new Set(doc.pages.map((page) => page.id))
  const tags = taxonomyPages(taxonomies.tags, 'tag', ids)
  const pagesToAdd: Page[] = []
  if (switches?.article || lists) {
    const strings = await standardStrings(lang)
    const blogIds = lists
      ? Array.from({ length: Math.ceil(posts.length / POSTS_PER_PAGE) }, (_, i) =>
          uniqueSlug(i === 0 ? standardId('blog') : `standard-blog-${i + 1}`, ids),
        )
      : []
    const blog = blogIds[0]
    // a designed page not found is the 404 (template-defined wins)
    if (switches?.article && !doc.pages.some((page) => page.role === 'not-found')) {
      pagesToAdd.push({
        ...articlePage(doc, {
          strings,
          blog,
          id: uniqueSlug(standardId('404'), ids),
          name: strings['Page not found'],
          variant: '404',
        }),
        generated: '404',
      })
    }
    if (lists) {
      const categoryPages = taxonomyPages(taxonomies.categories, 'category', ids)
      const categories = Array.from(categoryPages, ([name, { id }]) => ({ name, page: id }))
      pagesToAdd.push(
        ...blogIds.map((id, i) => ({
          ...listPage(doc, {
            strings,
            id,
            blog,
            name: strings.Blog,
            title: strings.Blog,
            posts: summaries.slice(i * POSTS_PER_PAGE, (i + 1) * POSTS_PER_PAGE),
            categories,
            prev: blogIds[i - 1],
            next: blogIds[i + 1],
          }),
          generated: i === 0 ? 'blog' : `blog/${i + 1}`,
        })),
      )
      for (const [category, { id, generated }] of categoryPages) {
        const title = format(strings['Category: {name}'], { name: category })
        pagesToAdd.push({
          ...listPage(doc, {
            strings,
            id,
            blog,
            name: title,
            title,
            posts: summaries.filter((post) => post.category === category),
            categories,
          }),
          generated,
        })
      }
      for (const [tag, { id, generated }] of tags) {
        const title = format(strings['Tag: {name}'], { name: tag })
        pagesToAdd.push({
          ...listPage(doc, {
            strings,
            id,
            blog,
            name: title,
            title,
            posts: summaries.filter((_, i) => posts[i]!.post.tags?.includes(tag)),
            categories,
          }),
          generated,
        })
      }
    }
  }

  const neighbors = new Map(
    posts.map(({ id }, i) => [id, { prev: summaries[i + 1], next: summaries[i - 1] }]),
  )
  const tagPage = lists ? (tag: string) => tags.get(tag)?.id : undefined
  const pages = doc.pages.map((page) => {
    const links = neighbors.get(page.id)
    return links ? applyPost(page, page.post, { ...links, tagPage }) : page
  })
  return pagesToAdd.length || pages.some((page, i) => page !== doc.pages[i])
    ? { ...doc, pages: [...pages, ...pagesToAdd] }
    : doc
}
