// SPDX-License-Identifier: Apache-2.0
// Google Drive v3 (docs/spec/cloud-storage.md, 4).
import { CloudError, type CloudFile, type CloudProvider, type CloudReason } from './provider'

interface DriveFile {
  id: string
  name: string
  mimeType: string
  size?: string
  headRevisionId?: string
  sha256Checksum?: string
  modifiedTime?: string
  trashed?: boolean
}

export interface GoogleDriveOptions {
  token: string
  /** SHA-256 in hex */
  digest(bytes: Uint8Array): Promise<string>
  fetch?: typeof fetch
  /** the pause before the next try, 1 for the first */
  wait?(tried: number): Promise<void>
  api?: string
}

const FIELDS =
  'fields=id,name,mimeType,size,headRevisionId,sha256Checksum,modifiedTime,trashed&supportsAllDrives=true'
/** what Drive takes in one request; more goes in pieces, each a multiple of 256 KiB */
const ONE_REQUEST = 5 << 20
const PIECE = 8 << 20
const TRIES = 4
const ANSWER_MS = 30_000
/** a slow line's time for a whole download, or for one piece of an upload */
const TRANSFER_MS = 600_000

const seconds = (tried: number) =>
  new Promise<void>((resolve) =>
    setTimeout(resolve, 2 ** (tried - 1) * 1000 * (1 + Math.random() / 4)),
  )

async function refusal(answer: Response): Promise<CloudReason> {
  const { status } = answer
  if (status === 401) return 'signed-out'
  if (status === 404) return 'gone'
  // 409: a new file's id is taken, by this file's own upload whose answer was lost
  if (status === 409 || status === 429 || status >= 500) return 'busy'
  if (status !== 403) return 'failed'
  const said = (await answer.json().catch(() => undefined)) as
    { error?: { errors?: { reason?: string }[] } } | undefined
  const reason = said?.error?.errors?.[0]?.reason ?? ''
  if (/rateLimitExceeded/i.test(reason)) return 'busy'
  return reason === 'storageQuotaExceeded' ? 'full' : 'denied'
}

/** an answer whose body is cut off is no answer */
const whole = <T>(body: Promise<T>): Promise<T> =>
  body.catch(() => {
    throw new CloudError('offline')
  })

export function googleDrive({
  token,
  digest,
  fetch: send = fetch,
  wait = seconds,
  api = 'https://www.googleapis.com',
}: GoogleDriveOptions): CloudProvider {
  const authorization = { Authorization: `Bearer ${token}` }

  /** One request: any answer but a server's error or a refusal; 308 is an upload that goes on. */
  async function once(url: string, init: RequestInit = {}, ms = ANSWER_MS): Promise<Response> {
    const answer = await send(url, {
      ...init,
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(ms),
    }).catch(() => {
      throw new CloudError('offline')
    })
    if (answer.ok || answer.status === 308) return answer
    throw new CloudError(await refusal(answer))
  }

  /** a request that changes nothing, sent again while the service is busy */
  async function ask(path: string, ms?: number): Promise<Response> {
    for (let tried = 1; ; tried++)
      try {
        return await once(`${api}/drive/v3/files${path}`, { headers: authorization }, ms)
      } catch (error) {
        if ((error as CloudError).reason !== 'busy' || tried === TRIES) throw error
        await wait(tried)
      }
  }

  const find = (id: string): Promise<DriveFile | undefined> =>
    ask(`/${encodeURIComponent(id)}?${FIELDS}`).then(
      (answer) => whole(answer.json() as Promise<DriveFile>),
      (error: CloudError) => {
        if (error.reason === 'gone') return undefined
        throw error
      },
    )

  const download = async (id: string) =>
    new Uint8Array(
      await whole(
        (
          await ask(`/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`, TRANSFER_MS)
        ).arrayBuffer(),
      ),
    )

  const contentOf = async (file: DriveFile) =>
    file.sha256Checksum ?? (await digest(await download(file.id)))

  /** The bytes in pieces, going on from what Drive has after a cut. */
  async function inPieces(session: string, bytes: Uint8Array<ArrayBuffer>): Promise<Response> {
    const total = bytes.byteLength
    const put = (range: string, body?: Uint8Array<ArrayBuffer>) =>
      once(
        session,
        {
          method: 'PUT',
          headers: { 'Content-Range': `bytes ${range}/${total}` },
          ...(body ? { body } : {}),
        },
        TRANSFER_MS,
      )
    let at = 0
    for (let cuts = 0; ;) {
      const end = Math.min(at + PIECE, total)
      let sent = end
      const answer = await put(`${at}-${end - 1}`, bytes.subarray(at, end)).catch(
        async (error: CloudError) => {
          if (!['offline', 'busy'].includes(error.reason) || ++cuts === TRIES) throw error
          await wait(cuts)
          sent = 0
          return put('*')
        },
      )
      if (answer.ok) return answer
      const range = /-(\d+)$/.exec(answer.headers.get('Range') ?? '')
      const next = range ? Number(range[1]) + 1 : sent
      if (next > at) cuts = 0
      else if (++cuts >= TRIES) throw new CloudError('busy')
      at = next
    }
  }

  async function upload(
    file: CloudFile,
    made: boolean,
    bytes: Uint8Array<ArrayBuffer>,
  ): Promise<DriveFile> {
    const { id, name, mimeType, folder, fresh } = file
    const about = JSON.stringify({
      ...(made ? {} : { id, ...(folder ? { parents: [folder] } : {}) }),
      ...(fresh ? { name, mimeType } : {}),
    })
    const method = made ? 'PATCH' : 'POST'
    const url = (type: string) =>
      `${api}/upload/drive/v3/files${made ? `/${encodeURIComponent(id)}` : ''}?uploadType=${type}&${FIELDS}`
    if (bytes.byteLength <= ONE_REQUEST) {
      const boundary = `gladoffice-${crypto.randomUUID()}`
      const body = new Blob([
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${about}\r\n`,
        `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
        bytes,
        `\r\n--${boundary}--`,
      ])
      const type = `multipart/related; boundary=${boundary}`
      const headers = { ...authorization, 'Content-Type': type }
      return whole((await once(url('multipart'), { method, headers, body }, TRANSFER_MS)).json())
    }
    const start = await once(url('resumable'), {
      method,
      headers: {
        ...authorization,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(bytes.byteLength),
      },
      body: about,
    })
    const session = start.headers.get('Location')
    if (!session) throw new CloudError('too-large')
    if (new URL(session).origin !== new URL(api).origin) throw new CloudError('failed')
    return whole((await inPieces(session, bytes)).json())
  }

  return {
    async read(id, kept) {
      // read again when it changed between the two requests
      for (let tried = 1; ; tried++) {
        const file = await find(id)
        if (!file || file.trashed) throw new CloudError('gone')
        const { name, mimeType, sha256Checksum: content } = file
        if (mimeType.startsWith('application/vnd.google-apps.'))
          throw new CloudError('google-format')
        if (kept && content === kept) return undefined
        const bytes = await download(id)
        if (content && (await digest(bytes)) !== content) {
          if (tried === TRIES) throw new CloudError('busy')
          continue
        }
        const modified = Date.parse(file.modifiedTime ?? '') || Date.now()
        return { file: { provider: 'google-drive', id, name, mimeType }, bytes, modified }
      }
    },

    async newId() {
      const answer = await ask('/generateIds?count=1&space=drive')
      return (await whole(answer.json() as Promise<{ ids: string[] }>)).ids[0]!
    },

    async write(file, bytes, expected) {
      const content = await digest(bytes)
      const { id } = file
      let replaceable = expected
      const confirmed = ({ headRevisionId, sha256Checksum, size, ...now }: DriveFile) => {
        const same = sha256Checksum ? sha256Checksum === content : Number(size) === bytes.byteLength
        if (now.id !== id || !headRevisionId || !same) throw new CloudError('unconfirmed')
        const { provider, name, mimeType } = file
        return { provider, id, name, mimeType } satisfies CloudFile
      }
      for (let tried = 1; ; tried++) {
        const now = await find(id)
        if (now ? now.trashed : !file.fresh) throw new CloudError('gone')
        const has = now && (await contentOf(now))
        // an upload whose answer was lost, or nothing new
        if (now && has === content) return confirmed({ ...now, sha256Checksum: has })
        // a later try may replace no more than the first one saw
        replaceable ??= has ? [has] : []
        if (has && !replaceable.includes(has)) throw new CloudError('changed')
        try {
          return confirmed(await upload(file, !!now, bytes))
        } catch (error) {
          const { reason } = error as CloudError
          if (!['offline', 'busy', 'unconfirmed'].includes(reason) || tried === TRIES) throw error
          await wait(tried)
        }
      }
    },
  }
}
