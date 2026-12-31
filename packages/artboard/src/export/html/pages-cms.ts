// SPDX-License-Identifier: Apache-2.0
// The `.pages.yml` of the Astro and the Hugo project (docs/spec/editors/website-app.md, Astro
// project: standard pages): what a content manager such as Pages CMS edits. The fields are those of
// `src/content.config.ts` (astro-blog.ts) and the front matter `postFiles` writes (site-blog.ts).
import { ARTICLES, NEW_ARTICLE, type Framework } from '@gladoffice/platform/github-place'
import type { StandardStrings } from '../../site/standard-strings'

export const PAGES_CMS = '.pages.yml'

/** JSON's strings are YAML's double-quoted strings */
const quoted = (text: string) => JSON.stringify(text)

export function pagesCms(
  strings: StandardStrings,
  framework: Framework,
  /** the folder of the articles' pictures, served at /assets */
  pictures: string,
): string {
  const fields: [name: string, type: string, label: string, more?: string][] = [
    ['title', 'string', strings['Title|document properties'], 'required: true'],
    ['date', 'date', strings.Date, 'required: true'],
    ['author', 'string', strings.Author],
    ['category', 'string', strings.Category],
    ['tags', 'string', 'Tags', 'list: true'],
    ['excerpt', 'text', strings.Description],
    ['lead', 'text', 'Introduction'],
    ['image', 'image', strings['Picture|missing alt text']],
    ['imageAlt', 'string', 'Alternative text'],
    ['draft', 'boolean', strings.Draft, 'default: false'],
    ['body', 'rich-text', strings.Text],
  ]
  return `# Written by GladOffice: the articles and their pictures, for a content manager such as
# Pages CMS (https://pagescms.org). The design's pages and texts are not here, as GladOffice writes
# them again each time. GladOffice leaves this file alone once you change it.
media:
  input: ${pictures}
  output: /assets
content:
  - name: posts
    label: ${quoted(strings.Blog)}
    type: collection
    path: ${ARTICLES[framework]}
    filename: "${NEW_ARTICLE[framework]}"
    subfolders: false
    view:
      fields: [title, date, category]
      primary: title
      sort: [date, title]
      search: [title]
      default: { sort: date, order: desc }
    fields:
${fields
  .map(
    ([name, type, label, more]) =>
      `      - { name: ${name}, type: ${type}, label: ${quoted(label)}${more ? `, ${more}` : ''} }\n`,
  )
  .join('')}# without it Pages CMS drops what is not described above from an article it saves
settings:
  content:
    merge: true
`
}
