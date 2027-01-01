// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/site-content.md, 1: a website begun under "New website".
import { expect, it } from 'vitest'
import type { ArtboardEditorContext } from './mount-context'
import { openDesign } from './open-design'
import type { Template } from './types'
import { createPage } from './utils/factory'

const size = { width: 1440, height: 1024 }
const open = async (context: Partial<ArtboardEditorContext>) =>
  (await openDesign({ lang: 'en', ...context } as ArtboardEditorContext)).doc

it('a new website with a project has its standard pages on and the project set', async () => {
  const withArticles = {
    standardPages: { article: true, lists: true },
    publish: { github: { repository: '', hugo: true } },
  }
  const blank = (kind: 'site' | 'app') => open({ blank: { ...size, kind, project: 'hugo' } })
  expect((await blank('site')).site).toEqual(withArticles)
  expect((await blank('app')).site).toBeUndefined()

  const from = (category: 'website' | 'mobile-app') => {
    const template = { ...size, id: 't', name: 'T', category, tags: [], pages: [createPage()] }
    const load = async () => template as unknown as Template
    const templates = { index: [], loadCategory: async () => [], load }
    return open({ template: 't', templates, blank: { ...size, project: 'hugo' } })
  }
  expect((await from('website')).site).toMatchObject(withArticles)
  expect((await from('mobile-app')).site).toBeUndefined()
})
