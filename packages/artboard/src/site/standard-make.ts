// SPDX-License-Identifier: Apache-2.0
// The editor's way into the standard page generator (docs/spec/editors/website-app.md,
// Standard pages): the sample texts in the document's language, then the pages. Loaded only
// when a switch is on, a post is written or New article is used.
import type { ArtboardDocument, Page } from '../types'
import type { PagePost } from './settings'
import { documentLanguage } from '../template-rules/detect-lang.mjs'
import { documentText } from '../layout/direction'
import { applyPost, articlePage, generateStandard } from './generate'
import { standardStrings, type StandardStrings } from './standard-strings'
import { today, type StandardKind } from './standard'

/** the sample texts in the document's language (its site language, else its text's) */
function stringsFor(doc: ArtboardDocument): Promise<StandardStrings> {
  const lang = doc.site?.lang ?? documentLanguage(documentText(doc), 'en').lang
  return standardStrings(lang)
}

/** the generated pages of `kinds`, made from `doc`'s design */
export async function makeStandard(doc: ArtboardDocument, kinds: StandardKind[]): Promise<Page[]> {
  if (!kinds.length) return []
  const strings = await stringsFor(doc)
  const day = today()
  return kinds.map((kind) => generateStandard(doc, kind, strings, day))
}

/** New article: an ordinary post page with the article layout, dated today */
export async function makeArticle(doc: ArtboardDocument, id: string): Promise<Page> {
  const strings = await stringsFor(doc)
  const post: PagePost = { date: today(), slug: '' }
  return {
    ...articlePage(doc, { id, name: strings.Article, strings, variant: 'post', post }),
    post,
  }
}

/** `page` with its post written and its category, date, author and tag texts following it */
export function withPost(page: Page, post: PagePost | undefined): Page {
  const out = applyPost(page, post)
  if (post) return { ...out, post }
  const { post: _gone, ...rest } = out
  return rest
}
