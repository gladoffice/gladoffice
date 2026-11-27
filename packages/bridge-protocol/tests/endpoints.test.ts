// SPDX-License-Identifier: Apache-2.0
// Endpoint discovery on disk (docs/spec/browser-bridge.md, Hop B).
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile, chmod } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createConnection, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  endpointAddress,
  endpointDirectory,
  ensureEndpointDirectory,
  isProcessAlive,
  listEndpoints,
  packagedEndpointDirectories,
  pickEndpoint,
  prepareEndpointAddress,
  removeEndpoint,
  writeEndpointManifest,
} from '../src/node'

const posix = process.platform !== 'win32'
let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'gladoffice-bridge-'))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('endpoint directory', () => {
  it('endpoint directory follows each platform', () => {
    expect(
      endpointDirectory({
        platform: 'linux',
        env: { XDG_RUNTIME_DIR: '/run/user/1000' },
        home: '/home/a',
      }),
    ).toBe('/run/user/1000/gladoffice')
    expect(endpointDirectory({ platform: 'linux', env: {}, home: '/home/a' })).toBe(
      '/home/a/.cache/gladoffice/run',
    )
    expect(endpointDirectory({ platform: 'darwin', env: {}, home: '/Users/a' })).toBe(
      '/Users/a/Library/Caches/GladOffice/run',
    )
    expect(
      endpointDirectory({
        platform: 'win32',
        env: { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' },
        home: 'C:\\Users\\a',
      }),
    ).toBe('C:\\Users\\a\\AppData\\Local\\GladOffice\\run')
  })

  it('endpoint addresses are sockets in the directory or per-user Windows pipes', () => {
    expect(endpointAddress('/run/user/1000/gladoffice', 'web', 42, { platform: 'linux' })).toBe(
      '/run/user/1000/gladoffice/web-42.sock',
    )
    expect(endpointAddress('C:\\x', 'desktop', 42, { platform: 'win32', user: 'Ann Lee' })).toBe(
      '\\\\.\\pipe\\gladoffice-Ann_Lee-desktop-42',
    )
  })

  it('a socket path too long for the system moves to a short per-user folder', () => {
    const long = `/home/a/${'x'.repeat(90)}/gladoffice`
    const hash = createHash('sha256').update(long).digest('hex').slice(0, 12)
    for (const platform of ['linux', 'darwin'] as const)
      expect(endpointAddress(long, 'web', 42, { platform, uid: 1000 })).toBe(
        `/tmp/gladoffice-1000-${hash}/web-42.sock`,
      )
    // a path that fits keeps its place
    const fits = `/home/a/${'x'.repeat(60)}`
    expect(endpointAddress(fits, 'desktop', 4194304, { platform: 'linux', uid: 1000 })).toBe(
      `${fits}/desktop-4194304.sock`,
    )
  })

  it.runIf(posix)(
    'a relay in a long endpoint directory listens, is found and cleans up',
    async () => {
      const dir = join(root, 'y'.repeat(120))
      const address = await prepareEndpointAddress(dir, 'web', process.pid)
      expect(Buffer.byteLength(address)).toBeLessThanOrEqual(100)
      expect((await stat(join(address, '..'))).mode & 0o777).toBe(0o700)
      const server = createServer((socket) => socket.end('hi\n'))
      await new Promise<void>((done) => server.listen(address, done))
      await writeEndpointManifest(dir, { kind: 'web', pid: process.pid, startedAt: 1, label: 'L' })
      const [found] = await listEndpoints(dir)
      expect(found!.address).toBe(address)
      const text = await new Promise<string>((done) => {
        const socket = createConnection(found!.address)
        socket.on('data', (data) => done(String(data)))
      })
      expect(text).toBe('hi\n')
      await new Promise((done) => server.close(done))
      await writeFile(address, '')
      await removeEndpoint(dir, 'web', process.pid)
      await expect(stat(address)).rejects.toThrow()
      // the short folder goes with its last socket
      await expect(stat(join(address, '..'))).rejects.toThrow()
    },
  )

  it.runIf(posix)(
    'endpoint directory is created user-only and a loose mode is tightened',
    async () => {
      const dir = join(root, 'nested', 'run')
      await ensureEndpointDirectory(dir)
      expect((await stat(dir)).mode & 0o777).toBe(0o700)
      await chmod(dir, 0o755)
      await ensureEndpointDirectory(dir)
      expect((await stat(dir)).mode & 0o777).toBe(0o700)
      const file = join(root, 'file')
      await writeFile(file, '')
      await expect(ensureEndpointDirectory(file)).rejects.toThrow()
    },
  )
})

describe('endpoint manifests', () => {
  it('endpoint manifests are written, listed newest first and removed', async () => {
    await ensureEndpointDirectory(root)
    const path = await writeEndpointManifest(root, {
      kind: 'web',
      pid: 101,
      startedAt: 1000,
      label: 'Chrome',
    })
    expect(path).toBe(join(root, 'web-101.json'))
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({
      kind: 'web',
      pid: 101,
      startedAt: 1000,
      label: 'Chrome',
    })
    if (posix) expect((await stat(path)).mode & 0o777).toBe(0o600)
    await writeEndpointManifest(root, {
      kind: 'desktop',
      pid: 102,
      startedAt: 2000,
      label: 'GladOffice',
    })
    const live = await listEndpoints(root, { isAlive: () => true })
    expect(live.map((endpoint) => endpoint.pid)).toEqual([102, 101])
    expect(live[1]).toEqual({
      kind: 'web',
      pid: 101,
      startedAt: 1000,
      label: 'Chrome',
      address: endpointAddress(root, 'web', 101),
    })
    await removeEndpoint(root, 'web', 101)
    expect(
      (await listEndpoints(root, { isAlive: () => true })).map((endpoint) => endpoint.pid),
    ).toEqual([102])
  })

  it('endpoint listing removes the files of a dead process and skips unfinished ones', async () => {
    await writeEndpointManifest(root, { kind: 'web', pid: 201, startedAt: 1, label: 'dead' })
    await writeFile(join(root, 'web-201.sock'), '')
    await writeEndpointManifest(root, { kind: 'web', pid: 202, startedAt: 2, label: 'live' })
    await writeFile(join(root, 'web-202.sock'), '')
    // starting: a socket without its manifest; broken: an unreadable manifest
    await writeFile(join(root, 'web-203.sock'), '')
    await writeFile(join(root, 'desktop-204.json'), '{')
    await writeFile(join(root, 'notes.txt'), '')
    const live = await listEndpoints(root, { isAlive: (pid) => pid !== 201 })
    expect(live.map((endpoint) => endpoint.label)).toEqual(['live'])
    expect((await readdir(root)).sort()).toEqual(
      ['desktop-204.json', 'notes.txt', 'web-202.json', 'web-202.sock', 'web-203.sock'].sort(),
    )
  })

  it("on Windows the listing also finds the Store app's endpoints in its package's private copy", async () => {
    // %LOCALAPPDATA% with the shared endpoint directory and the redirected copies of
    // packaged apps (docs/spec/browser-bridge.md, Hop B, The Microsoft Store package)
    const local = join(root, 'Local')
    const dir = join(local, 'GladOffice', 'run')
    const store = join(local, 'Packages', '12345TomChen.GladOffice_8wekyb3d8bbwe')
    const packaged = join(store, 'LocalCache', 'Local', 'GladOffice', 'run')
    await mkdir(dir, { recursive: true })
    await mkdir(packaged, { recursive: true })
    await mkdir(join(local, 'Packages', 'Microsoft.Other_8wekyb3d8bbwe', 'LocalCache'), {
      recursive: true,
    })
    await writeFile(join(local, 'Packages', 'stray.txt'), '')
    await writeEndpointManifest(dir, { kind: 'web', pid: 301, startedAt: 1, label: 'Chrome' })
    await writeEndpointManifest(packaged, {
      kind: 'desktop',
      pid: 302,
      startedAt: 2,
      label: 'GladOffice desktop',
    })
    await writeEndpointManifest(packaged, { kind: 'desktop', pid: 303, startedAt: 3, label: 'x' })
    const options = {
      platform: 'win32' as const,
      user: 'tom',
      isAlive: (pid: number) => pid !== 303,
    }
    expect(await packagedEndpointDirectories(dir)).toEqual([packaged])
    const live = await listEndpoints(dir, options)
    expect(live.map((endpoint) => [endpoint.pid, endpoint.address])).toEqual([
      [302, '\\\\.\\pipe\\gladoffice-tom-desktop-302'],
      [301, '\\\\.\\pipe\\gladoffice-tom-web-301'],
    ])
    // a dead process's files go from the private copy too
    expect(await readdir(packaged)).toEqual(['desktop-302.json'])
    // only on Windows, and only for an endpoint directory named GladOffice\run
    expect((await listEndpoints(dir, { isAlive: () => true })).map((e) => e.pid)).toEqual(
      process.platform === 'win32' ? [302, 301] : [301],
    )
    expect(await packagedEndpointDirectories(join(root, 'elsewhere'))).toEqual([])
    // the same when the Store app made the only folder
    await rm(dir, { recursive: true })
    expect((await listEndpoints(dir, options)).map((endpoint) => endpoint.pid)).toEqual([302])
  })

  it('endpoint listing answers nothing when the directory does not exist', async () => {
    expect(await listEndpoints(join(root, 'missing'))).toEqual([])
  })

  it('endpoint choice takes the newest, a kind or a process id', () => {
    const endpoints = [
      { kind: 'web' as const, pid: 3, startedAt: 3, label: 'c', address: 'c' },
      { kind: 'desktop' as const, pid: 2, startedAt: 2, label: 'b', address: 'b' },
      { kind: 'web' as const, pid: 1, startedAt: 1, label: 'a', address: 'a' },
    ]
    expect(pickEndpoint(endpoints)?.pid).toBe(3)
    expect(pickEndpoint(endpoints, 'desktop')?.pid).toBe(2)
    expect(pickEndpoint(endpoints, '1')?.pid).toBe(1)
    expect(pickEndpoint(endpoints, '9')).toBeUndefined()
    expect(pickEndpoint(endpoints, 'phone')).toBeUndefined()
    expect(pickEndpoint([])).toBeUndefined()
  })

  it('a running process is alive', () => {
    expect(isProcessAlive(process.pid)).toBe(true)
  })
})
