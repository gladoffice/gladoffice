// SPDX-License-Identifier: Apache-2.0
// A Drive of our own on 127.0.0.1, at a port the system chooses: files with revisions, uploads in
// one request and in pieces, the exchange of a sign-in's code for tokens, and the faults a test asks
// for. Used by the shell's test too.
import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

interface DriveEntry {
  name: string
  mimeType: string
  bytes: Uint8Array
  revision: number
  parents: string[]
  trashed?: boolean
}
/**
 * What happens to a request instead of its answer: a status (with Google's reason), `cut` (the
 * connection drops before anything is done) or `lost` (done, but the answer never comes).
 */
type Fault = { status: number; reason?: string } | 'cut' | 'lost'

export async function fakeDrive() {
  const files = new Map<string, DriveEntry>()
  const sessions = new Map<
    string,
    { id: string; about: Record<string, unknown>; total: number; bytes: Buffer; done?: unknown }
  >()
  const tokens = new Set(['token-1'])
  /** the codes a sign-in gave, each good for one exchange, with their challenge */
  const codes = new Map<string, string>()
  /** the refresh tokens that still count */
  const lasting = new Set<string>()
  let renewed = 0
  /** `METHOD path?query` of each request */
  const log: string[] = []
  const faults: { match: RegExp; fault: Fault }[] = []
  const options = { checksums: true, location: true }
  /** runs just before an upload is taken: another person's edit, or a hold */
  let beforeUpload: (() => unknown) | undefined
  let made = 0

  const describe = (id: string) => {
    const file = files.get(id)!
    return {
      id,
      name: file.name,
      mimeType: file.mimeType,
      size: String(file.bytes.byteLength),
      headRevisionId: `r${file.revision}`,
      modifiedTime: '2026-12-31T10:00:00.000Z',
      trashed: !!file.trashed,
      ...(options.checksums ? { sha256Checksum: sha(file.bytes) } : {}),
    }
  }
  const store = (id: string, about: Record<string, unknown>, bytes: Uint8Array) => {
    const old = files.get(id)
    files.set(id, {
      name: (about.name as string) ?? old!.name,
      mimeType: (about.mimeType as string) ?? old!.mimeType,
      parents: (about.parents as string[]) ?? old?.parents ?? ['root'],
      bytes: new Uint8Array(bytes),
      revision: (old?.revision ?? 0) + 1,
    })
    return describe(id)
  }
  const bodyOf = async (request: IncomingMessage) => {
    const parts: Buffer[] = []
    for await (const part of request) parts.push(part as Buffer)
    return Buffer.concat(parts)
  }

  async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url!, base())
    log.push(`${request.method} ${url.pathname}${url.search}`)
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': '*',
      'Access-Control-Allow-Headers': '*, Authorization',
      'Access-Control-Expose-Headers': options.location ? 'Location, Range' : 'Range',
    }
    const say = (status: number, value?: unknown, headers: Record<string, string> = {}) => {
      response.writeHead(status, { ...cors, 'Content-Type': 'application/json', ...headers })
      response.end(value === undefined ? undefined : JSON.stringify(value))
    }
    if (request.method === 'OPTIONS') return say(204)
    const at = faults.findIndex(({ match }) => match.test(log.at(-1)!))
    const fault = at < 0 ? undefined : faults.splice(at, 1)[0]!.fault
    if (fault === 'cut') return void request.socket.destroy()
    const body = await bodyOf(request)
    const refuse = (status: number, reason = '') =>
      say(status, { error: { code: status, errors: [{ reason }] } })
    if (typeof fault === 'object') return refuse(fault.status, fault.reason)
    const done = (status: number, value: unknown) =>
      fault === 'lost' ? void request.socket.destroy() : say(status, value)

    if (url.pathname === '/token') {
      const form = Object.fromEntries(new URLSearchParams(body.toString()))
      const { code = '', code_verifier: verifier = '', refresh_token: refresh = '' } = form
      const challenge = createHash('sha256').update(verifier).digest('base64url')
      const taken = code ? codes.get(code) === challenge : lasting.has(refresh)
      codes.delete(code)
      if (!taken || form.client_id !== 'desk' || form.client_secret !== 'public')
        return say(400, { error: 'invalid_grant' })
      const access = `renewed-${++renewed}`
      tokens.add(access)
      if (code) lasting.add(`refresh-${code}`)
      return say(200, {
        access_token: access,
        expires_in: 3599,
        scope: 'https://www.googleapis.com/auth/drive.file',
        token_type: 'Bearer',
        ...(code ? { refresh_token: `refresh-${code}` } : {}),
      })
    }
    const session = url.searchParams.get('session')
    if (session) {
      const open = sessions.get(session)
      if (!open) return refuse(404)
      const range = /bytes (?:(\d+)-\d+|\*)\/(\d+)/.exec(request.headers['content-range'] ?? '')!
      if (range[1] !== undefined) {
        if (Number(range[1]) !== open.bytes.length) return refuse(400)
        open.bytes = Buffer.concat([open.bytes, body])
      }
      if (open.bytes.length === open.total) {
        if (!open.done) {
          await beforeUpload?.()
          open.done = store(open.id, open.about, open.bytes)
        }
        return done(200, open.done)
      }
      if (fault === 'lost') return void request.socket.destroy()
      const has = open.bytes.length
      return say(308, undefined, has ? { Range: `bytes=0-${has - 1}` } : {})
    }
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1]
    if (!token || !tokens.has(token)) return refuse(401, 'authError')
    if (url.pathname.endsWith('/generateIds')) return say(200, { ids: [`made-${++made}`] })
    const id = /\/files\/([^/]+)$/.exec(url.pathname)?.[1]
    if (id && !files.has(id)) return refuse(404, 'notFound')
    if (request.method === 'GET') {
      if (url.searchParams.get('alt') !== 'media') return say(200, describe(id!))
      response.writeHead(200, { ...cors, 'Content-Type': 'application/octet-stream' })
      response.end(files.get(id!)!.bytes)
      return
    }
    const type = url.searchParams.get('uploadType')
    if (type === 'resumable') {
      const about = JSON.parse(body.toString()) as Record<string, unknown>
      const key = `s${sessions.size + 1}`
      const total = Number(request.headers['x-upload-content-length'])
      sessions.set(key, { id: id ?? (about.id as string), about, total, bytes: Buffer.alloc(0) })
      return say(
        200,
        undefined,
        options.location ? { Location: `${base()}/upload?session=${key}` } : {},
      )
    }
    const boundary = /boundary=(.+)$/.exec(request.headers['content-type'] ?? '')![1]!
    const text = body.toString('latin1')
    const parts = text.split(`--${boundary}`).slice(1, 3)
    const content = parts.map((part) => part.slice(part.indexOf('\r\n\r\n') + 4, -2))
    const about = JSON.parse(Buffer.from(content[0]!, 'latin1').toString()) as Record<
      string,
      unknown
    >
    if (!id && files.has(about.id as string)) return refuse(409)
    await beforeUpload?.()
    return done(200, store(id ?? (about.id as string), about, Buffer.from(content[1]!, 'latin1')))
  }

  const server = createServer((request, response) => {
    void answer(request, response).catch((error: unknown) => {
      console.error(error)
      response.destroy()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    url: base(),
    files,
    tokens,
    codes,
    lasting,
    log,
    options,
    fail: (match: RegExp, fault: Fault, times = 1) => {
      for (let n = 0; n < times; n++) faults.push({ match, fault })
    },
    before: (run?: () => unknown) => void (beforeUpload = run),
    put: (id: string, bytes: Uint8Array | string, more: Partial<DriveEntry> = {}) =>
      void files.set(id, {
        name: 'report.txt',
        mimeType: 'text/plain',
        parents: ['root'],
        revision: (files.get(id)?.revision ?? 0) + 1,
        ...more,
        bytes: typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes,
      }),
    text: (id: string) => new TextDecoder().decode(files.get(id)?.bytes),
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}
export type FakeDrive = Awaited<ReturnType<typeof fakeDrive>>
