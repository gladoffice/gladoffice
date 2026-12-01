// SPDX-License-Identifier: Apache-2.0
// A save in a git folder becomes a version (docs/spec/git-folder.md, Saving in a git folder;
// AI edits).
import { expect, it, vi } from 'vitest'
import type { GitFolderHost } from '@gladoffice/platform'
import { packPackage } from '@gladoffice/platform/package-folder'
import type { AgentSessionSnapshot } from '@gladoffice/ai-web/agent-session'
import { LARGE_FILE, commitSaved, gitSavePlan } from '../src/git-folder/commit'
import {
  OUTSIDE_EDIT_MAX_MS,
  OUTSIDE_EDIT_REST_MS,
  finishedAiEdit,
  outsideEdits,
  watchAiEdits,
} from '../src/git-folder/ai-commits'

const bytes = (text: string) => new TextEncoder().encode(text)

function host(changes: string[], folder: string | null = '/work'): GitFolderHost {
  return {
    folders: vi.fn(async () => (folder ? [folder] : [])),
    pickFolder: vi.fn(async () => null),
    enable: vi.fn(async () => '/work'),
    disable: vi.fn(async () => '/work'),
    folderOf: vi.fn(async (path: string) => (folder && path.startsWith(folder) ? folder : null)),
    changes: vi.fn(async () => changes),
    commit: vi.fn(async () => 'c0ffee'),
    digest: vi.fn(async () => 'd1'),
    log: vi.fn(async () => []),
    read: vi.fn(async () => new Map()),
    compare: vi.fn(async () => ({ added: [], changed: [], removed: [] })),
    setNote: vi.fn(async () => {}),
    restore: vi.fn(async () => null),
  }
}

it('a save in a git folder commits with the generated message and keeps no local version', async () => {
  const deck = packPackage(
    new Map([
      ['mimetype', bytes('application/vnd.gladoffice.design+zip')],
      ['document.json', bytes('{"pages":["a","b","c"]}')],
      ['pages/b.json', bytes('{}')],
    ]),
  )
  const git = host(['pages/b.json'])
  // a ZIP file in a git folder becomes its folder; a folder stays one
  expect(await gitSavePlan(git, '/work/deck.glad', { name: 'deck.glad' })).toEqual({
    path: '/work/deck.glad',
    unpack: true,
  })
  expect(await gitSavePlan(git, '/work/deck.glad', { name: 'deck.glad', form: 'folder' })).toEqual({
    path: '/work/deck.glad',
    unpack: false,
  })
  expect(await gitSavePlan(git, '/work/song.gladmusic', { name: 'song.gladmusic' })).toEqual({
    path: '/work/song.gladmusic',
    unpack: false,
  })
  const saved = { name: 'deck.glad', bytes: deck, form: 'folder' as const }
  expect(await commitSaved(git, '/work/deck.glad', saved)).toBe('c0ffee')
  // the version holds the package's entries as the save produced them
  expect(git.commit).toHaveBeenCalledWith(
    '/work/deck.glad',
    'Save: deck.glad (page 2)',
    expect.any(Map),
  )
  const given = vi.mocked(git.commit).mock.calls[0]![2]!
  expect([...given.keys()].sort()).toEqual(['document.json', 'mimetype', 'pages/b.json'])
  expect(given.get('pages/b.json')).toEqual(bytes('{}'))
  // a note leads, an AI edit's message replaces the generated one
  await commitSaved(git, '/work/deck.glad', saved, { note: 'v2' })
  expect(git.commit).toHaveBeenLastCalledWith(
    '/work/deck.glad',
    'v2\n\nSave: deck.glad (page 2)',
    expect.any(Map),
  )
  await commitSaved(git, '/work/deck.glad', saved, { message: 'AI: Make it blue' })
  expect(git.commit).toHaveBeenLastCalledWith(
    '/work/deck.glad',
    'AI: Make it blue',
    expect.any(Map),
  )
  // a single file is the entry ''
  await commitSaved(host(['']), '/work/a.svg', { name: 'a.svg', bytes: bytes('<svg/>') })
  // nothing changed: no version
  const same = host([])
  expect(await commitSaved(same, '/work/deck.glad', saved)).toBeNull()
  expect(same.commit).not.toHaveBeenCalled()
})

it('a save outside a git folder keeps a local version as before', async () => {
  expect(await gitSavePlan(host([], null), '/elsewhere/a.svg', { name: 'a.svg' })).toBeUndefined()
  expect(await gitSavePlan(host([]), undefined, { name: 'a.svg' })).toBeUndefined()
})

it('a large changed file is reported once', async () => {
  const big = new Uint8Array(LARGE_FILE + 1)
  const git = host([''])
  const large = vi.fn()
  await commitSaved(git, '/work/clip.mp4', { name: 'clip.mp4', bytes: big }, { large })
  await commitSaved(git, '/work/clip.mp4', { name: 'clip.mp4', bytes: big }, { large })
  expect(large).toHaveBeenCalledTimes(1)
  expect(large).toHaveBeenCalledWith('clip.mp4', LARGE_FILE + 1)
  expect(git.commit).toHaveBeenCalledTimes(2)
})

it('an AI run that changed the document is committed with its instruction', () => {
  const snapshot = (
    status: AgentSessionSnapshot['status'],
    runs: AgentSessionSnapshot['runs'],
  ): AgentSessionSnapshot =>
    ({
      status,
      runs,
      displayMessages: [
        { role: 'user', text: 'Make the title bigger', runId: 'r1' },
        { role: 'user', text: 'Only explain', runId: 'r2' },
      ],
    }) as unknown as AgentSessionSnapshot
  const edited = [{ runId: 'r1', changes: ['title'], undone: false }]
  expect(finishedAiEdit(snapshot('running', []), snapshot('idle', edited))).toBe(
    'Make the title bigger',
  )
  // a run that changed nothing, or a snapshot while running, is no edit
  expect(finishedAiEdit(snapshot('running', edited), snapshot('idle', edited))).toBeUndefined()
  expect(finishedAiEdit(snapshot('idle', []), snapshot('running', edited))).toBeUndefined()

  let listener: ((value: AgentSessionSnapshot) => void) | undefined
  const session = { subscribe: (next: typeof listener) => ((listener = next), () => {}) }
  const seen: string[] = []
  watchAiEdits(session as never, (instruction) => seen.push(instruction))
  listener!(snapshot('idle', []))
  listener!(snapshot('running', []))
  listener!(snapshot('idle', edited))
  expect(seen).toEqual(['Make the title bigger'])
})

it("an outside agent's calls on a document become one version once they rest", () => {
  vi.useFakeTimers()
  try {
    const edited = vi.fn()
    const edits = outsideEdits<string>(edited, OUTSIDE_EDIT_REST_MS)
    edits.note('deck', 'design_apply')
    vi.advanceTimersByTime(OUTSIDE_EDIT_REST_MS - 1)
    edits.note('deck', 'design_apply')
    edits.note('report', 'docs_apply')
    expect(edited).not.toHaveBeenCalled()
    vi.advanceTimersByTime(OUTSIDE_EDIT_REST_MS)
    // distinct tools, once each
    expect(edited).toHaveBeenCalledWith('deck', ['design_apply'])
    expect(edited).toHaveBeenCalledWith('report', ['docs_apply'])
    expect(edited).toHaveBeenCalledTimes(2)
    // the end of the agent's run makes the version at once
    edits.note('deck', 'design_set')
    edits.end('deck')
    expect(edited).toHaveBeenLastCalledWith('deck', ['design_set'])
  } finally {
    vi.useRealTimers()
  }
})

it('a busy outside agent still gets a version within the longest wait, naming a few tools', () => {
  vi.useFakeTimers()
  try {
    const edited = vi.fn()
    const edits = outsideEdits<string>(edited, OUTSIDE_EDIT_REST_MS, OUTSIDE_EDIT_MAX_MS)
    // a call every second never rests
    for (let at = 0; at < OUTSIDE_EDIT_MAX_MS; at += 1000) {
      edits.note('deck', `tool${at / 1000}`)
      vi.advanceTimersByTime(1000)
    }
    expect(edited).toHaveBeenCalledOnce()
    expect(edited.mock.calls[0]![1]).toHaveLength(8)
  } finally {
    vi.useRealTimers()
  }
})
