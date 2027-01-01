// SPDX-License-Identifier: Apache-2.0
// docs/spec/site-content.md, 7. GitHub is the core's own fake; the page's side is the real one.
import { expect, it, vi } from 'vitest'
import { fakeContent, GITHUB_TOKEN } from '../../../packages/site-content/tests/fake-content'
import { desktopRepositories, desktopStore } from '@gladoffice/site-content/desktop'
import { ContentConflict, contentOf } from '@gladoffice/site-content/repository'
import { checkCall } from './commands'
import { ContentEditor } from './content'
import { publishMayReach } from './policy'

const FILES = {
  '.pages.yml': 'content: [{ name: posts, type: collection, path: posts }]\n',
  'posts/a.md': 'A',
  'posts/b.md': 'B',
}

function setup() {
  const site = fakeContent(FILES)
  const state = { noNetwork: false, agree: true, busy: false, sent: 0, waiting: () => {} }
  const kept = new Map<string, string>()
  const confirm = vi.fn(async (_text: { message: string }) => state.agree)
  const refused: string[] = []
  const editor = new ContentEditor({
    tokens: {
      token: async (service) => kept.get(service),
      paste: async (service, token) => void kept.set(service, token),
      lasting: (_, fetch) => fetch,
      ended: async (_, error) => error,
    },
    // the guard of the session, as main.ts sets it
    fetch: (async (url: string, init: RequestInit = {}) => {
      const { method = 'GET', body } = init
      const uploadData = body ? [{ bytes: Buffer.from(String(body)) }] : undefined
      if (!publishMayReach({ url, method, uploadData }, editor)) {
        refused.push(url)
        throw new TypeError('blocked')
      }
      state.sent++
      if (state.busy) return new Response('', { status: 503 })
      return site.fetch(url, init)
    }) as typeof fetch,
    noNetwork: () => state.noNetwork,
    confirm,
    language: () => 'en-US',
    wait: async () => state.waiting(),
  })
  const answers: unknown[] = []
  const invoke = async (command: string, args?: unknown, body?: Uint8Array) => {
    const serve = editor.commands()[command as 'content_open'] as (...args: unknown[]) => unknown
    const answer = await serve(...checkCall(command, args, body))
    answers.push(answer)
    return structuredClone(answer)
  }
  const open = (token?: string) => desktopStore(invoke, { repository: 'ada/bakery', token })
  return { ...site, state, kept, confirm, refused, editor, answers, invoke, open }
}

it('the desktop app saves through its main process, and the page never gets the token', async () => {
  const { github, asked, kept, confirm, refused, editor, answers, open } = setup()
  const content = await contentOf(await open(` ${GITHUB_TOKEN}\n`))
  expect(kept.get('github')).toBe(GITHUB_TOKEN)
  expect((await content.config())!.items).toHaveLength(1)
  await content.load(['posts/a.md', 'posts/b.md'])
  expect(asked).toEqual([2])
  expect(content.textAt('posts/b.md')).toBe('B')
  expect(new TextDecoder().decode(await content.bytes('posts/a.md'))).toBe('A')
  // reading asks nobody
  expect(confirm).not.toHaveBeenCalled()

  const picture = new Uint8Array([137, 0, 255])
  await content.save(
    [
      { path: 'posts/a.md', base: content.shaOf('posts/a.md'), content: 'Été' },
      { path: 'posts/b.md', base: content.shaOf('posts/b.md') },
      { path: 'public/p.png', content: picture },
    ],
    'Change',
  )
  expect(github.files()).toMatchObject({ 'posts/a.md': 'Été' })
  expect(github.files()).not.toHaveProperty('posts/b.md')
  expect(await content.bytes('public/p.png')).toEqual(picture)
  await content.refresh()
  expect(content.paths()).toEqual(expect.arrayContaining(['posts/a.md', 'public/p.png']))
  expect(JSON.stringify(answers)).not.toContain(GITHUB_TOKEN)
  expect(refused).toEqual([])
  expect(editor.requesting).toBe(false)
  // the kept token serves the next time
  await open()
})

it('a person agrees to the first save to a repository, once until the app closes', async () => {
  const { github, state, confirm, editor, open } = setup()
  const content = await contentOf(await open(GITHUB_TOKEN))
  const save = (text: string) =>
    content.save([{ path: 'posts/a.md', base: content.shaOf('posts/a.md'), content: text }], 'x')
  const commits = github.commits.size
  state.agree = false
  await expect(save('1')).rejects.toMatchObject({ reason: 'cancelled' })
  expect(github.commits.size).toBe(commits)
  expect(confirm.mock.calls[0]![0].message).toContain('ada/bakery')
  state.agree = true
  await save('2')
  await save('3')
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(github.files()['posts/a.md']).toBe('3')
  // a new page is not asked again
  editor.close()
  const again = await contentOf(await open())
  await again.save([{ path: 'posts/c.md', content: 'C' }], 'x')
  expect(confirm).toHaveBeenCalledTimes(2)
})

it('a website that was open asks for a token after Forget token, and goes on with another one', async () => {
  const { github, kept, editor, invoke, open } = setup()
  const { id } = (await invoke('content_open', {
    repository: 'ada/bakery',
    token: GITHUB_TOKEN,
  })) as { id: number }
  const content = await contentOf(await open())
  editor.close()
  kept.clear()
  await expect(invoke('content_files', { id })).rejects.toThrow('Refused')
  await expect(content.refresh()).rejects.toMatchObject({ reason: 'token' })
  const change = { path: 'posts/a.md', base: content.shaOf('posts/a.md'), content: 'Mine' }
  await expect(content.save([change], 'x')).rejects.toMatchObject({ reason: 'token' })
  kept.set('github', GITHUB_TOKEN)
  await content.save([change], 'x')
  expect(github.files()['posts/a.md']).toBe('Mine')
  await content.refresh()
  expect(content.textAt('posts/a.md')).toBe('Mine')
})

it('a repository that took the name of an agreed one is asked about, and gets nothing of the open one', async () => {
  const { github, state, confirm, editor, open } = setup()
  const content = await contentOf(await open(GITHUB_TOKEN))
  const save = (to: typeof content, path: string) => to.save([{ path, content: 'C' }], 'x')
  await save(content, 'posts/c.md')
  github.state.id = 8
  await expect(save(content, 'posts/d.md')).rejects.toMatchObject({ reason: 'repository' })
  editor.close()
  await expect(save(content, 'posts/d.md')).rejects.toMatchObject({ reason: 'repository' })
  expect(confirm).toHaveBeenCalledTimes(1)
  state.agree = false
  await expect(save(await contentOf(await open()), 'posts/d.md')).rejects.toMatchObject({
    reason: 'cancelled',
  })
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(github.files()).not.toHaveProperty(['posts/d.md'])
})

it('the page learns what a token opens and how far a build is', async () => {
  const { github, kept, refused, invoke, open } = setup()
  await expect(desktopRepositories(invoke)).rejects.toMatchObject({ reason: 'token' })
  await expect(desktopRepositories(invoke, 'wrong')).rejects.toMatchObject({ reason: 'token' })
  expect(kept.size).toBe(0)
  expect(await desktopRepositories(invoke, GITHUB_TOKEN)).toEqual(['ada/bakery'])
  expect(await desktopRepositories(invoke)).toEqual(['ada/bakery'])
  Object.assign(github.state, { private: false, homepage: 'https://bakery.example' })
  const content = await contentOf(await open())
  expect(content).toMatchObject({ number: 7, open: true, homepage: 'https://bakery.example' })
  const commit = (await content.save([{ path: 'posts/c.md', content: 'C' }], 'x'))!
  github.state.builds = [{ status: 'completed', conclusion: 'success', html_url: 'p' }]
  expect(await content.build(commit)).toEqual({ state: 'live' })
  await expect(content.build('main/../../keys')).rejects.toThrow('Refused')
  expect(refused).toEqual([])
})

it('a conflict reaches the page with the text that is there', async () => {
  const { github, open } = setup()
  const content = await contentOf(await open(GITHUB_TOKEN))
  github.push({ 'posts/a.md': 'Theirs' })
  const change = { path: 'posts/a.md', base: content.shaOf('posts/a.md'), content: 'Mine' }
  const conflict = await content.save([change], 'x').catch((error: unknown) => error)
  expect(conflict).toBeInstanceOf(ContentConflict)
  expect(conflict).toMatchObject({ path: 'posts/a.md', theirs: 'Theirs' })
  await content.save([{ ...change, base: (conflict as ContentConflict).sha }], 'x')
  expect(github.files()['posts/a.md']).toBe('Mine')
})

it('a new .pages.yml is saved, and one that is there is never written over', async () => {
  const { github, open } = setup()
  const content = await contentOf(await open(GITHUB_TOKEN))
  const change = { path: '.pages.yml', content: 'content: []\n' }
  await expect(content.save([change], 'x')).rejects.toBeInstanceOf(ContentConflict)
  const base = content.shaOf('.pages.yml')
  await expect(content.save([{ ...change, base }], 'x')).rejects.toThrow('Refused')
  expect(github.files()['.pages.yml']).toBe(FILES['.pages.yml'])
  github.push({ '.pages.yml': null })
  await content.save([change], 'x')
  expect(github.files()['.pages.yml']).toBe(change.content)
})

it('what the page may not ask is refused, and offline nothing leaves', async () => {
  const { github, state, confirm, invoke, open } = setup()
  await expect(open()).rejects.toMatchObject({ reason: 'token' })
  await expect(open('wrong')).rejects.toMatchObject({ reason: 'token' })
  const { id } = (await invoke('content_open', {
    repository: 'ada/bakery',
    token: GITHUB_TOKEN,
  })) as { id: number }
  const save = (path: string, size: number | null, body = new Uint8Array(1)) =>
    invoke('content_save', { id, message: 'x', changes: [{ path, base: null, size }] }, body)
  for (const path of ['.github/workflows/x.yml', 'a/../b', 'a//b', '.pages.yml/a'])
    await expect(save(path, 1), path).rejects.toThrow('Refused')
  await expect(save('.pages.yml', null, new Uint8Array())).rejects.toThrow('Refused')
  await expect(save('a.md', 2)).rejects.toThrow('Refused')
  await expect(save('a.md', null)).rejects.toThrow('Refused')
  await expect(invoke('content_texts', { id, shas: ['") { id } } mutation { x'] })).rejects.toThrow(
    'Refused',
  )
  await expect(invoke('content_blob', { id, sha: '../../keys' })).rejects.toThrow('Refused')
  await expect(invoke('content_files', { id: 99 })).rejects.toThrow('Refused')
  expect(confirm).not.toHaveBeenCalled()

  const requests = github.log.length
  state.noNetwork = true
  expect(await invoke('content_files', { id })).toEqual({ failed: 'offline' })
  expect(await save('a.md', 1)).toEqual({ failed: 'offline' })
  expect(github.log.length).toBe(requests)
})

it.each([
  ['the network is switched off', 'offline'],
  ['the token is forgotten', 'cancelled'],
])('a call that waits to try again sends nothing once %s', async (_, reason) => {
  const { state, editor, open } = setup()
  const content = await contentOf(await open(GITHUB_TOKEN))
  state.busy = true
  state.sent = 0
  state.waiting = () => {
    if (reason === 'offline') {
      state.noNetwork = true
      editor.cancel()
    } else editor.close()
  }
  await expect(content.load(['posts/a.md'])).rejects.toMatchObject({ reason })
  expect(state.sent).toBe(1)
})
