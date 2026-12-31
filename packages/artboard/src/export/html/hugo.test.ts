// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Hugo project's files (docs/spec/editors/website-app.md, Hugo project); hugo-build.test.ts
// builds them.
import { strFromU8, unzipSync } from 'fflate'
import { beforeAll, describe, expect, it } from 'vitest'
import { createText } from '../../utils/factory'
import { projectExport, type Framework } from '../dialog-exports'
import { bakery } from './build-testing'

const SECRET = 'Not yet to be read'
async function made(
  framework: Framework,
  change?: (doc: Awaited<ReturnType<typeof bakery>>) => void,
) {
  const doc = await bakery()
  doc.pages[0]!.elements.push(createText({ id: 'Mixed-Case', text: '{{ now }} and more' }))
  change?.(doc)
  const { blob, file } = await projectExport(framework, doc, 'Bakery', 'site', { uiLang: 'en' })
  const zip = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  return {
    file,
    files: new Map(Object.entries(zip).map(([path, bytes]) => [path, strFromU8(bytes)])),
  }
}

describe('the Hugo project (website-app.md, Export › Hugo project)', () => {
  let hugo: Awaited<ReturnType<typeof made>>
  let astro: Awaited<ReturnType<typeof made>>
  beforeAll(async () => {
    hugo = await made('hugo')
    astro = await made('astro')
  }, 120_000)

  it('a website exports as a Hugo project without a theme, a module or Node', () => {
    expect(hugo.file).toBe('Bakery-hugo.zip')
    const paths = [...hugo.files.keys()]
    for (const path of [
      'hugo.toml',
      'README.md',
      'DESIGN.md',
      'layouts/baseof.html',
      'static/css/site.css',
    ])
      expect(paths).toContain(path)
    expect(paths.filter((path) => /package\.json|^themes|^go\.|\.astro$/.test(path))).toEqual([])
    expect(hugo.files.get('hugo.toml')).toContain('baseURL = "https://bakery.example/"')
  })

  it("a page's markup is its layout and its texts are its front matter, in lower-case keys", () => {
    const layout = hugo.files.get('layouts/page-index.html')!
    const content = hugo.files.get('content/_index.md')!
    expect(content).toContain('text-mixed-case: "{{ now }} and more"')
    expect(layout).toContain('{{ index $text "text-mixed-case" }}')
    expect(layout).not.toContain('{{ now')
  })

  it('the posts are those of the Astro project', () => {
    const posts = (files: Map<string, string>, folder: string) =>
      [...files]
        .filter(([path]) => path.startsWith(folder))
        .map(([path, text]) => [path.slice(folder.length), text])
    expect(posts(hugo.files, 'content/blog/')).toEqual(posts(astro.files, 'src/content/posts/'))
  })

  it('the content manager finds the posts and their pictures where Hugo has them', () => {
    const cms = hugo.files.get('.pages.yml')!
    expect(cms).toContain('path: content/blog\n')
    expect(cms).toContain('input: static/assets\n')
    const elsewhere = astro.files.get('.pages.yml')!
    expect(
      cms.replace('content/blog', 'src/content/posts').replace('static/assets', 'public/assets'),
    ).toBe(elsewhere)
  })

  it('drafts stay out, and a post named index is not taken for the whole folder', async () => {
    const { files } = await made('hugo', (doc) => {
      doc.pages[1]!.post!.slug = 'index'
      doc.pages[2]!.post!.draft = true
      doc.pages[2]!.name = SECRET
    })
    expect(files.has('content/blog/index.md')).toBe(false)
    expect(files.get('content/blog/index-post.md')).toContain('\nurl: /blog/index/\n---\n')
    expect([...files.values()].join()).not.toContain(SECRET)
  }, 60_000)
})
