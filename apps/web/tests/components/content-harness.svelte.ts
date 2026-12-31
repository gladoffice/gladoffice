// SPDX-License-Identifier: Apache-2.0
// The pages for a website's content over the core's fake GitHub (docs/spec/site-content.md, Tests).
import { flushSync, mount, unmount } from 'svelte'
import { vi } from 'vitest'
import { forgetGithubToken } from '@gladoffice/platform/github-token'
import { fakeContent, GITHUB_TOKEN } from '../../../../packages/site-content/tests/fake-content'
import ContentPage from '../../src/content/ContentPage.svelte'
import { notices } from '../../src/lib/notices.svelte'

export { GITHUB_TOKEN }

export const POSTS: Record<string, string> = {
  '.pages.yml': `media: { input: public/assets, output: /assets }
content:
  - name: posts
    label: Posts
    type: collection
    path: posts
    view: { fields: [title, date, featured], default: { sort: date, order: desc } }
    fields:
      - { name: title, label: Title, type: string, required: true }
      - { name: date, label: Date, type: date }
      - { name: featured, label: Featured, type: boolean }
      - { name: draft, label: Draft, type: boolean }
      - { name: image, label: Picture, type: image }
      - { name: links, label: Links, type: object, list: true, fields: [{ name: url, label: Address, type: string }] }
      - { name: body, label: Text, type: rich-text }
  - name: about
    label: About
    type: file
    path: about.json
    fields: [{ name: motto, label: Motto, type: text }]
`,
  'posts/2026-01-01-one.md': '---\ntitle: One\ndate: 2026-01-01\n---\nFirst **text**.\n',
  'posts/2026-02-02-two.md': '---\ntitle: Two\ndate: 2026-02-02\ndraft: true\n---\nSecond.\n',
  'about.json': '{ "motto": "Fresh" }\n',
  'public/assets/a.png': 'PNG',
}

// what a test that ended still asks for never reaches GitHub, whose answer would sign the next one out
globalThis.fetch = () => new Promise(() => {})

// jsdom has no modal dialogs
HTMLDialogElement.prototype.showModal = function () {
  this.open = true
}
HTMLDialogElement.prototype.close = function () {
  this.open = false
}

export function harness(files = POSTS) {
  const fake = fakeContent(files)
  vi.stubGlobal('fetch', fake.fetch)
  const props = $state({ query: '' })
  const follow = () => {
    props.query = location.hash.split('?')[1] ?? ''
  }
  addEventListener('hashchange', follow)
  const page = mount(ContentPage, { target: document.body, props })
  return {
    ...fake,
    go(hash: string) {
      history.replaceState(null, '', hash)
      follow()
      flushSync()
    },
    async stop() {
      removeEventListener('hashchange', follow)
      await unmount(page)
      document.body.replaceChildren()
      notices.splice(0)
      forgetGithubToken()
      localStorage.clear()
      vi.unstubAllGlobals()
    },
  }
}

export const find = <E extends HTMLElement>(selector: string) =>
  vi.waitFor(() => {
    const found = document.querySelector<E>(selector)
    if (!found) throw new Error(`no ${selector} in ${document.body.textContent}`)
    return found
  })
export function type(input: HTMLInputElement | HTMLTextAreaElement, text: string) {
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
export async function signIn() {
  type(await find('[data-publish-token]'), GITHUB_TOKEN)
  document.querySelector<HTMLButtonElement>('[data-content-connect]')!.click()
}
