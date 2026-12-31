// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { PAGE_ROLES, PAGE_ROLES_BY_KIND } from '../roles'
import { cleanPost } from '../site/posts'
import type { DocKind, Page } from '../types'

export const pageSemantics = z.object({
  role: z.enum(PAGE_ROLES).optional().describe("a page role for this document's kind"),
  post: z
    .object({
      date: z.string().describe('publication day, YYYY-MM-DD'),
      author: z.string().optional(),
      category: z.string().optional(),
      tags: z.array(z.string()).optional(),
      excerpt: z.string().optional(),
      draft: z.boolean().optional(),
      slug: z.string().optional(),
    })
    .strict()
    .nullable()
    .optional()
    .describe('website post metadata; null removes it'),
})

export function setPageSemantics(
  page: Page,
  kind: DocKind,
  { role, post }: z.infer<typeof pageSemantics>,
): void {
  if (role !== undefined && !PAGE_ROLES_BY_KIND[kind].includes(role)) {
    const roles = PAGE_ROLES_BY_KIND[kind]
    throw new OpError(
      `page role "${role}" is invalid for ${kind}; ${roles.length ? `use ${roles.join(', ')}` : 'this kind has no page roles'}`,
    )
  }
  if (post !== undefined) {
    if (kind !== 'site') throw new OpError('post metadata is only for website pages')
    if (post === null) delete page.post
    else {
      const cleaned = cleanPost(post)
      if (!cleaned) throw new OpError('post.date must be a publication day in YYYY-MM-DD format')
      if (post.slug && !cleaned.slug)
        throw new OpError('post.slug takes small letters, digits and hyphens, not digits alone')
      // an article keeps its address, and a new one gets it from its title
      const slug = post.slug ?? (page.post ? page.post.slug : '')
      page.post = { ...cleaned, ...(slug === undefined ? {} : { slug }) }
    }
  }
  if (role !== undefined) page.role = role
}
