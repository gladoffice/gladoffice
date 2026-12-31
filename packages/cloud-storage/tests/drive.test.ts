// SPDX-License-Identifier: Apache-2.0
// Drive's part of docs/spec/cloud-storage.md, 4, against a server of our own.
import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { googleDrive } from '../src/google-drive'
import type { CloudFile } from '../src/provider'
import { fakeDrive, sha, type FakeDrive } from './fake-drive'

let drive: FakeDrive
let waited: number[]
beforeEach(async () => {
  drive = await fakeDrive()
  drive.put('f1', 'monday')
  waited = []
})
afterEach(() => drive.close())

const bytes = (text: string) => new TextEncoder().encode(text)
const provider = (token = 'token-1') =>
  googleDrive({
    token,
    api: drive.url,
    digest: async (content) => sha(content),
    wait: async (tried) => void waited.push(tried),
  })
const own: CloudFile = {
  provider: 'google-drive',
  id: 'f1',
  name: 'report.txt',
  mimeType: 'text/plain',
}
const monday = [sha(bytes('monday'))]
const uploads = () => drive.log.filter((line) => /^(?:PATCH|POST|PUT)/.test(line))
const reason = (promise: Promise<unknown>) =>
  promise.then(
    () => 'done',
    (error: { reason?: string; message: string }) => {
      expect(error.message).not.toContain('token')
      return error.reason
    },
  )

it('a save writes the bytes and is confirmed by the new revision', async () => {
  expect(await provider().write(own, bytes('tuesday – ü'), monday)).toEqual(own)
  expect(drive.text('f1')).toBe('tuesday – ü')
  expect(drive.files.get('f1')).toMatchObject({ revision: 2, name: 'report.txt' })
  expect(drive.log.join()).not.toContain('token')
  // nothing new: no revision is made
  await provider().write(own, bytes('tuesday – ü'), monday)
  expect(drive.files.get('f1')!.revision).toBe(2)
})

it('a file changed meanwhile is not written over, and Replace writes it', async () => {
  drive.put('f1', 'theirs')
  expect(await reason(provider().write(own, bytes('mine'), monday))).toBe('changed')
  expect(drive.text('f1')).toBe('theirs')
  expect(uploads()).toEqual([])
  await provider().write(own, bytes('mine'))
  expect(drive.text('f1')).toBe('mine')
})

it('an upload cut after Drive took it is found done, not sent twice', async () => {
  drive.fail(/^PATCH/, 'lost')
  await provider().write(own, bytes('mine'), monday)
  expect(drive.files.get('f1')!.revision).toBe(2)
  expect(uploads()).toHaveLength(1)
  // cut before anything arrived: sent again
  drive.fail(/^PATCH/, 'cut')
  await provider().write(own, bytes('mine 2'), [sha(bytes('mine'))])
  expect(drive.text('f1')).toBe('mine 2')
  // never through: no save
  drive.fail(/^PATCH/, 'cut', 4)
  expect(await reason(provider().write(own, bytes('mine 3'), [sha(bytes('mine 2'))]))).toBe(
    'offline',
  )
  expect(drive.text('f1')).toBe('mine 2')
})

it('a change made between two tries is not written over', async () => {
  drive.fail(/^PATCH/, { status: 503 })
  const slow = googleDrive({
    token: 'token-1',
    api: drive.url,
    digest: async (content) => sha(content),
    wait: async () => drive.put('f1', 'theirs'),
  })
  expect(await reason(slow.write(own, bytes('mine'), monday))).toBe('changed')
  expect(drive.text('f1')).toBe('theirs')
})

it('a new file whose answer is lost is made once', async () => {
  drive.fail(/^POST/, 'lost')
  const fresh: CloudFile = { ...own, id: await provider().newId(), fresh: true, folder: 'work' }
  const saved = await provider().write(fresh, bytes('new'), [])
  expect(saved).toEqual({ ...own, id: 'made-1' })
  expect(drive.files.size).toBe(2)
  expect(drive.files.get('made-1')).toMatchObject({ name: 'report.txt', parents: ['work'] })
  // the file made a moment ago is written to, not made again
  await provider().write(saved, bytes('newer'), [sha(bytes('new'))])
  expect(drive.files.size).toBe(2)
})

it('a new file tried again later, under another name too, is still the one file', async () => {
  const fresh: CloudFile = { ...own, id: await provider().newId(), fresh: true }
  // made, but the answer and every look after it are lost
  drive.fail(/^POST/, 'lost')
  const cut = googleDrive({
    token: 'token-1',
    api: drive.url,
    digest: async (content) => sha(content),
    wait: async () => drive.fail(/^GET/, 'cut'),
  })
  expect(await reason(cut.write(fresh, bytes('new'), []))).toBe('offline')
  const again = { ...fresh, name: 'report.md' }
  expect(await reason(provider().write(again, bytes('newer'), []))).toBe('changed')
  await provider().write(again, bytes('newer'))
  expect(drive.files.size).toBe(2)
  expect(drive.files.get(fresh.id)).toMatchObject({ name: 'report.md', revision: 2 })
})

it('an edit made after an upload whose answer was lost is not written over', async () => {
  const losing = (id: string) =>
    googleDrive({
      token: 'token-1',
      api: drive.url,
      digest: async (content) => sha(content),
      wait: async () => drive.put(id, 'theirs'),
    })
  drive.fail(/^POST/, 'lost')
  const fresh: CloudFile = { ...own, id: await provider().newId(), fresh: true }
  expect(await reason(losing(fresh.id).write(fresh, bytes('new'), []))).toBe('changed')
  expect(drive.text(fresh.id)).toBe('theirs')
  // Replace: what was there when it began, not what came later
  drive.fail(/^PATCH/, 'lost')
  expect(await reason(losing('f1').write(own, bytes('mine')))).toBe('changed')
  expect(drive.text('f1')).toBe('theirs')
})

it('a large file goes on from the byte Drive has after a cut', async () => {
  const large = new Uint8Array(randomBytes(18 << 20))
  // the second piece arrives and its answer is lost; the third is cut
  drive.fail(/^PUT/, 'lost')
  await provider().write(own, large, monday)
  expect(sha(drive.files.get('f1')!.bytes)).toBe(sha(large))
  expect(drive.files.get('f1')!.revision).toBe(2)
  // three pieces and one question
  expect(uploads().filter((line) => line.startsWith('PUT'))).toHaveLength(4)
  expect(uploads().filter((line) => line.startsWith('PATCH'))).toHaveLength(1)
  // the last answer lost: Drive has it all
  const other = new Uint8Array(randomBytes(6 << 20))
  drive.fail(/^PUT/, 'lost')
  await provider().write(own, other, [sha(large)])
  expect(drive.files.get('f1')!.revision).toBe(3)
  expect(sha(drive.files.get('f1')!.bytes)).toBe(sha(other))
})

it('a browser that hides the upload’s address says so for a large file', async () => {
  drive.options.location = false
  expect(await reason(provider().write(own, new Uint8Array(6 << 20), monday))).toBe('too-large')
  expect(drive.text('f1')).toBe('monday')
})

it('an answer that names other content is no save', async () => {
  // another person's save lands with ours, four times over
  let turn = 0
  const fetching: typeof fetch = async (url, init) => {
    const answer = await fetch(url, init)
    if (init?.method !== 'PATCH') return answer
    drive.put('f1', 'monday')
    turn++
    return Response.json({ ...(await answer.json()), sha256Checksum: 'other' })
  }
  const wrong = googleDrive({
    token: 'token-1',
    api: drive.url,
    digest: async (content) => sha(content),
    wait: async () => {},
    fetch: fetching,
  })
  expect(await reason(wrong.write(own, bytes('mine'), monday))).toBe('unconfirmed')
  expect(turn).toBe(4)
})

it('a sign-in that ran out, a refusal, a full Drive and a missing file each say so', async () => {
  expect(await reason(provider('old').write(own, bytes('mine'), monday))).toBe('signed-out')
  expect(await reason(provider('old').read('f1'))).toBe('signed-out')
  drive.fail(/^PATCH/, { status: 403, reason: 'insufficientFilePermissions' })
  expect(await reason(provider().write(own, bytes('mine'), monday))).toBe('denied')
  drive.fail(/^PATCH/, { status: 403, reason: 'storageQuotaExceeded' })
  expect(await reason(provider().write(own, bytes('mine'), monday))).toBe('full')
  expect(drive.text('f1')).toBe('monday')
  drive.files.get('f1')!.trashed = true
  expect(await reason(provider().write(own, bytes('mine'), monday))).toBe('gone')
  drive.files.delete('f1')
  expect(await reason(provider().write(own, bytes('mine'), monday))).toBe('gone')
  expect(drive.files.size).toBe(0)
})

it('a rate limit is waited out four times, then given up', async () => {
  drive.fail(/^GET/, { status: 403, reason: 'userRateLimitExceeded' })
  drive.fail(/^GET/, { status: 429 }, 2)
  expect((await provider().read('f1'))?.bytes).toEqual(bytes('monday'))
  expect(waited).toEqual([1, 2, 3])
  drive.fail(/^GET/, { status: 429 }, 4)
  expect(await reason(provider().read('f1'))).toBe('busy')
  waited = []
  drive.fail(/^PATCH/, { status: 429 }, 4)
  expect(await reason(provider().write(own, bytes('mine'), monday))).toBe('busy')
  expect(waited).toEqual([1, 2, 3])
  expect(drive.text('f1')).toBe('monday')
})

it('a Google document and a file in the bin are not read', async () => {
  drive.put('g', '', { mimeType: 'application/vnd.google-apps.document' })
  expect(await reason(provider().read('g'))).toBe('google-format')
  drive.put('b', 'x', { trashed: true })
  expect(await reason(provider().read('b'))).toBe('gone')
})

it('without its checksum a file is compared by its content', async () => {
  drive.options.checksums = false
  await provider().write(own, bytes('mine'), monday)
  expect(drive.text('f1')).toBe('mine')
  drive.put('f1', 'theirs')
  expect(await reason(provider().write(own, bytes('mine 2'), [sha(bytes('mine'))]))).toBe('changed')
})

it('a file whose content is known is not downloaded', async () => {
  expect(await provider().read('f1', monday[0])).toBeUndefined()
  expect(drive.log.filter((line) => line.includes('alt=media'))).toEqual([])
  expect(await provider().read('f1')).toMatchObject({ file: own, bytes: bytes('monday') })
})
