// SPDX-License-Identifier: Apache-2.0
// The server behind a phone that drives a slide show (docs/spec/phone-remote.md, Security): the
// one place where the app listens on the network. It needs no Electron, so its tests run without.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os'
import { PAGE, PAGE_CSP } from './phone-remote-page'

const COMMANDS = ['next', 'back', 'black'] as const
/** what the page hears: the phone's three commands, and its coming and going */
export type PhoneEvent = (typeof COMMANDS)[number] | 'on' | 'away'

/** the show as the phone reads it, in finished texts */
export interface PhoneState {
  slide: string
  notes: string
  elapsed: string
  clock: string
  black: boolean
}

/** the page's own words; `taken` is for a second phone */
export interface PhoneWords {
  lang: string
  dir: string
  next: string
  back: string
  black: string
  notes: string
  lost: string
  ended: string
  taken: string
}

export interface PhoneAddress {
  /** the network connection's name in the system */
  name: string
  address: string
}

const VIRTUAL =
  /^(docker|br-|veth|virbr|vmnet|vboxnet|bridge|utun|tun|tap|tailscale|wg|zt)|vEthernet|VirtualBox|VMware|WSL|Hyper-V/i
const HOME = [/^192\.168\./, /^10\./, /^172\.(1[6-9]|2\d|3[01])\./]

/** This computer's addresses a phone may reach, the likeliest first. */
export function phoneAddresses(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): PhoneAddress[] {
  const rank = ({ name, address }: PhoneAddress) => {
    const home = HOME.findIndex((range) => range.test(address))
    return (VIRTUAL.test(name) ? 10 : 0) + (home < 0 ? HOME.length : home)
  }
  return Object.entries(interfaces)
    .flatMap(([name, found = []]) =>
      found
        .filter((one) => one.family === 'IPv4' && !one.internal)
        .map(({ address }) => ({ name, address })),
    )
    .filter(({ address }) => !address.startsWith('169.254.'))
    .sort((a, b) => rank(a) - rank(b))
}

const TRIES = 10
const TRIES_MS = 60_000
const MAX_WATCHED = 1_000
const MAX_STREAMS = 4
const MAX_UNREAD = 1_000_000

// no letter or digit that looks like another one: the address may be typed
const LETTERS = '0123456789abcdefghjkmnpqrstvwxyz'
const newToken = () => Array.from(randomBytes(26), (byte) => LETTERS[byte & 31]).join('')

const digest = (text: string) => createHash('sha256').update(text).digest()
/** takes as long for every guess, whatever its length */
const same = (given: string, right: string) => timingSafeEqual(digest(given), digest(right))

/** One start's server, with its token and its phone. */
class Show {
  readonly token = newToken()
  private readonly server: Server
  private host = ''
  private closed = false
  /** the phone's key, once one has joined */
  private key: string | undefined
  private readonly streams = new Set<ServerResponse>()
  private readonly tries = new Map<string, { count: number; until: number }>()

  constructor(
    private readonly words: PhoneWords,
    private state: PhoneState,
    private readonly send: (event: PhoneEvent) => void,
    patience: number,
  ) {
    this.server = createServer(
      {
        maxHeaderSize: 8_192,
        headersTimeout: patience,
        requestTimeout: patience,
        connectionsCheckingInterval: Math.min(1_000, patience),
      },
      (req, res) => this.answer(req, res),
    )
    this.server.maxConnections = 32
    this.server.on('clientError', (_, socket) => socket.destroy())
  }

  async listen(address: string): Promise<string> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject)
      // closed while it was starting: Node drops the listen, or it still comes
      this.server.once('close', () => reject(new Error('cancelled')))
      this.server.listen(0, address, () => (this.closed ? this.server.close() : resolve()))
    })
    // an error later on (too many open files) must not end the app
    this.server.on('error', (error) => console.error('GladOffice phone remote', error))
    this.host = `${address}:${(this.server.address() as AddressInfo).port}`
    return `http://${this.host}/${this.token}`
  }

  close(): void {
    this.closed = true
    this.server.close()
    for (const stream of this.streams) stream.end('event: end\ndata:\n\n')
    this.streams.clear()
    // the time that last message needs to leave
    setTimeout(() => this.server.closeAllConnections(), 500).unref()
  }

  show(state: PhoneState): void {
    const before = this.state
    this.state = state
    const changed = Object.entries(state).filter(
      ([name, value]) => before[name as keyof PhoneState] !== value,
    )
    if (!changed.length) return
    const message = `data: ${JSON.stringify(Object.fromEntries(changed))}\n\n`
    for (const stream of this.streams) {
      stream.write(message)
      if (stream.writableLength > MAX_UNREAD) stream.destroy()
    }
  }

  private answer(req: IncomingMessage, res: ServerResponse): void {
    const refuse = (status: number, text = '') => {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' })
      res.end(text)
    }
    for (const [name, value] of Object.entries({
      'Content-Security-Policy': PAGE_CSP,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'no-store',
    }))
      res.setHeader(name, value)
    // an error nobody hears would end the app
    res.on('error', () => res.destroy())
    if (this.closed) return refuse(403)

    const { method, headers } = req
    if (headers['transfer-encoding'] || Number(headers['content-length'] ?? 0) !== 0) {
      // Node would read a refused body to its end
      res.once('finish', () => req.socket.destroy())
      return refuse(413)
    }
    if (headers.host !== this.host) return refuse(403)
    const origin = headers.origin ?? (method === 'POST' ? '' : undefined)
    if (origin !== undefined && origin !== `http://${this.host}`) return refuse(403)

    const from = req.socket.remoteAddress ?? ''
    const now = Date.now()
    const tried = this.tries.get(from)
    if (tried && tried.until > now && tried.count >= TRIES) return refuse(429)
    const [, token = '', what = '', ...rest] = (req.url ?? '').split('/')
    if (!same(token, this.token)) {
      if (this.tries.size >= MAX_WATCHED) this.tries.clear()
      if (tried && tried.until > now) tried.count += 1
      else this.tries.set(from, { count: 1, until: now + TRIES_MS })
      return refuse(403, 'This address is not valid.')
    }

    if (rest.length) return refuse(404)
    if (what === '') {
      if (method !== 'GET') return refuse(405)
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      return void res.end(PAGE)
    }
    const command = COMMANDS.find((one) => one === what)
    if (!command && what !== 'join' && what !== 'events') return refuse(404)
    if (method !== (what === 'events' ? 'GET' : 'POST')) return refuse(405)

    const given = /(?:^|;\s*)remote=([\w-]+)/.exec(headers.cookie ?? '')?.[1]
    if (what === 'join' && !this.key) {
      this.key = randomBytes(32).toString('base64url')
      const cookie = `remote=${this.key}; Path=/${this.token}; HttpOnly; SameSite=Strict`
      res.setHeader('Set-Cookie', cookie)
    } else if (!this.key || !given || !same(given, this.key)) return refuse(409, this.words.taken)

    if (what === 'join') {
      res.setHeader('Content-Type', 'application/json')
      return void res.end(JSON.stringify(this.words))
    }
    if (command) {
      this.send(command)
      return void res.writeHead(204).end()
    }
    this.stream(res)
  }

  private stream(res: ServerResponse): void {
    // the oldest is the likeliest to belong to a phone that went to sleep
    if (this.streams.size >= MAX_STREAMS) this.streams.values().next().value!.destroy()
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify(this.state)}\n\n`)
    this.streams.add(res)
    if (this.streams.size === 1) this.send('on')
    res.once('close', () => {
      // after a stop the page hears of this phone no more
      if (this.streams.delete(res) && !this.streams.size) this.send('away')
    })
  }
}

interface PhoneRemoteOptions {
  send(event: PhoneEvent): void
  addresses?: () => PhoneAddress[]
  /** how long a client may take to send its request, in ms */
  patience?: number
}

export class PhoneRemote {
  private current: Show | undefined

  constructor(private readonly options: PhoneRemoteOptions) {}

  /** a server with a new token, on `wanted` when this computer has that address */
  async start(words: PhoneWords, state: PhoneState, wanted?: string | null) {
    this.stop()
    const addresses = (this.options.addresses ?? phoneAddresses)()
    const at = addresses.find(({ address }) => address === wanted) ?? addresses[0]
    if (!at) throw new Error('no-network')
    const show = new Show(words, state, this.options.send, this.options.patience ?? 5_000)
    this.current = show
    const url = await show.listen(at.address)
    return { url, address: at.address, addresses }
  }

  show(state: PhoneState): void {
    this.current?.show(state)
  }

  /** whether one was running */
  stop(): boolean {
    const running = this.current
    this.current = undefined
    running?.close()
    return !!running
  }
}
