// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Astro project as its reader uses it (docs/spec/editors/website-app.md, Astro project:
// standard pages): an exported website with a blog, built by the real `astro build`.
import { strToU8, unzipSync } from 'fflate'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { articlePage } from '../../site/generate'
import { withPost } from '../../site/standard-make'
import { standardStrings } from '../../site/standard-strings'
import { createDocument, createText } from '../../utils/factory'
import { astroExport } from '../dialog-exports'

// (this form, as knip reads it: the dependency counts as used)
const require = createRequire(import.meta.url)
const astro = dirname(require.resolve('astro/package.json'))
const dir = mkdtempSync(join(tmpdir(), 'gladoffice-astro-'))
const built = (path: string) => readFileSync(join(dir, 'dist', path), 'utf8')

beforeAll(async () => {
  const doc = createDocument({ name: 'Bakery', width: 1200, height: 800 })
  doc.kind = 'site'
  doc.pages[0]!.elements = [createText({ text: 'Welcome', role: 'title' })]
  const strings = await standardStrings('en')
  const post = { date: '2026-11-20', category: 'Café', tags: ['Bread'] }
  const page = articlePage(doc, { id: 'p1', name: 'First steps', strings, variant: 'post', post })
  doc.pages.push(withPost(page, post))
  const { blob } = await astroExport(doc, 'Bakery', 'site', { uiLang: 'en' })
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  // a post written in the repository, as the project's README describes
  files['src/content/posts/written.md'] = strToU8(
    '---\ntitle: Written there\ndate: 2026-11-21\n---\n\n' +
      ['https://x.test/', 'HTTP://y.test', '/blog/', 'about.html', '#top', 'mailto:a@x.test']
        .map((href) => `[link](${href})\n`)
        .join('\n'),
  )
  for (const [path, bytes] of Object.entries(files)) {
    if (path.endsWith('/')) continue
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), bytes)
  }
  // what `npm install` gives the project: astro alone at the top
  mkdirSync(join(dir, 'node_modules'))
  symlinkSync(astro, join(dir, 'node_modules/astro'), 'junction')
  const { bin } = JSON.parse(readFileSync(join(astro, 'package.json'), 'utf8'))
  execFileSync(process.execPath, [join(astro, bin.astro ?? bin), 'build'], {
    cwd: dir,
    env: { ...process.env, NODE_ENV: 'production', ASTRO_TELEMETRY_DISABLED: '1' },
    stdio: 'pipe',
  })
}, 180_000)

afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('the exported Astro project, built', () => {
  it('the Astro project builds, with its pages, its blog and its posts', () => {
    for (const path of ['index.html', 'blog/index.html', 'blog/first-steps/index.html'])
      expect(existsSync(join(dir, 'dist', path)), path).toBe(true)
    expect(built('blog/index.html')).toContain('Written there')
  })

  it("the Astro config opens the posts' outside links in a new tab and leaves relative links", () => {
    const links = built('blog/written/index.html').match(/<a [^>]*>(?=link<)/g)
    const away = ' target="_blank" rel="noopener noreferrer"'
    expect(links).toEqual([
      `<a href="https://x.test/"${away}>`,
      `<a href="HTTP://y.test"${away}>`,
      '<a href="/blog/">',
      '<a href="about.html">',
      '<a href="#top">',
      '<a href="mailto:a@x.test">',
    ])
  })
})
