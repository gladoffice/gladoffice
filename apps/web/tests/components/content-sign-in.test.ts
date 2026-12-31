// SPDX-License-Identifier: Apache-2.0
// The content of a website in the desktop app, where a person signs in with GitHub
// (docs/spec/publish-sign-in.md, 2). The test plays the main process over the core's fake GitHub.
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { PublishError } from '@gladoffice/cloud-storage/site'
import { githubStore, type ContentStore } from '@gladoffice/site-content/store'
import { fakeElectron, removeFakeElectron } from '../../../../packages/platform/tests/fake-electron'
import { sayFailure } from '../../src/content/site.svelte'
import { find, GITHUB_TOKEN, harness, type } from './content-harness.svelte'

let site: ReturnType<typeof harness> | undefined
afterEach(async () => {
  await site?.stop()
  site = undefined
  removeFakeElectron()
})

function desktop() {
  const main = { as: undefined as string | undefined, opened: [] as (string | undefined)[] }
  let store: ContentStore
  fakeElectron(async (command, args = {}) => {
    switch (command) {
      case 'publish_github_status':
        return {
          token: main.as !== undefined,
          session: false,
          signIn: true,
          ...(main.as !== undefined && { as: main.as }),
        }
      case 'sign_in_start':
        return { address: 'https://github.com/login/device', code: 'WDJB-MJHT' }
      case 'sign_in_end':
        return { as: (main.as = 'ada') }
      case 'sign_in_choices':
        return [{ id: 'ada/bakery', name: 'ada/bakery' }]
      case 'content_open': {
        const { repository, token } = args as { repository: string; token?: string }
        main.opened.push(token)
        store = await githubStore({ repository, token: GITHUB_TOKEN, fetch: globalThis.fetch })
        const { branch } = store
        return { id: 1, repository: store.repository, branch, files: [...(await store.files())] }
      }
      case 'content_files':
        return [...(await store.files())]
      case 'content_blob':
        return store.blob(args.sha as string)
      case 'content_texts':
        return [...(await store.texts(args.shas as string[]))]
      default:
        return undefined
    }
  })
  return main
}
const press = async (selector: string) => {
  const button = await find(selector)
  flushSync(() => button.click())
}

it('a token out of sight is not used once somebody has signed in', async () => {
  const main = desktop()
  site = harness()
  await press('[data-sign-in-token]')
  type(await find('[data-publish-token]'), 'ghp_mine')
  await press('[data-sign-in="offered"]')
  await find('[data-repository-choice]')
  await vi.waitFor(() =>
    expect(document.querySelector('[data-repository-choice]')!.textContent).toContain('ada/bakery'),
  )
  await press('[data-content-open] > button')
  await find('[data-content-list]')
  expect(main.opened).not.toContain('ghp_mine')
})

it('a sign-in that ended is made again, and the same website opens', async () => {
  const main = desktop()
  main.as = 'ada'
  site = harness()
  site.go('#/content?repository=ada/bakery')
  await find('[data-content-list]')
  // GitHub ended it, which a save has met
  const before = main.opened.length
  main.as = undefined
  sayFailure(new PublishError('signed-out'))
  expect((await find('[data-content-failure]')).textContent).toContain('ended')
  await press('[data-sign-in="offered"]')
  await find('[data-repository-choice]')
  expect(document.querySelector('[data-content-failure]')).toBeNull()
  await press('[data-content-open] > button')
  await find('[data-content-list]')
  expect(main.opened).toHaveLength(before + 1)
})
