// SPDX-License-Identifier: Apache-2.0
// The server behind a phone that drives a slide show (docs/spec/phone-remote.md, Security): the
// one place where the app listens on the network. It needs no Electron, so its tests run without.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os'
import { PAGE, PAGE_CSP } from './phone-remote-page'

const COMMANDS = ['next', 'back', 'black'] as const
/**
 * what the page hears: the phone's commands, a slide whose picture the phone waits for, and the
 * phone's coming and going. `point` is the laser in thousandths of the slide, null when lifted.
 */
export type PhoneEvent =
  | (typeof COMMANDS)[number]
  | 'on'
  | 'away'
  | { go: number }
  | { picture: number }
  | { point: [number, number] | null }

/** a slide in the phone's list; `ratio` is its width over its height */
export interface PhoneSlide {
  ratio: number
  hidden: boolean
}

/** the show as the phone reads it, in finished texts */
export interface PhoneState {
  index: number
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
  slides: string
  /** a slide's name, with {n} and {count} */
  slide: string
  point: string
  lost: string
  ended: string
  taken: string
}

interface PhoneAddress {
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

/**
 * The port it asks for first, so that a firewall can be told one; below the ports systems give
 * to outgoing connections.
 */
export const PHONE_PORT = 28_417

const TRIES = 10
const TRIES_MS = 60_000
const MAX_WATCHED = 1_000
const MAX_STREAMS = 4
const MAX_UNREAD = 1_000_000
const MAX_WAITING = 8
const PICTURE_MS = 20_000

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
  /** the slides drawn so far; an empty one could not be drawn */
  private readonly pictures = new Map<number, Uint8Array>()
  private readonly waiting = new Map<ServerResponse, number>()

  constructor(
    private readonly words: PhoneWords,
    private readonly slides: PhoneSlide[],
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

  async listen(address: string, port: number): Promise<string> {
    // closed while it was starting: Node drops the listen, or it still comes
    this.server.on('listening', () => this.closed && this.server.close())
    const cancelled = new Promise<never>((_, reject) =>
      this.server.once('close', () => reject(new Error('cancelled'))),
    )
    const bind = async (at: number) => {
      const listening = once(this.server, 'listening')
      this.server.listen(at, address)
      await Promise.race([listening, cancelled])
      if (this.closed) await cancelled
    }
    // the show's end closes it too, long after anyone waits for this
    cancelled.catch(() => {})
    try {
      await bind(port)
    } catch (error) {
      // another program has the port, or Windows keeps it for itself
      const { code } = error as NodeJS.ErrnoException
      if (this.closed || (code !== 'EADDRINUSE' && code !== 'EACCES')) throw error
      await bind(0)
    }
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
    for (const res of this.waiting.keys()) res.destroy()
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

  /** a slide's picture (JPEG), or no bytes when it could not be drawn */
  picture(slide: number, jpeg: Uint8Array): void {
    this.pictures.set(slide, jpeg)
    for (const [res, wanted] of this.waiting) if (wanted === slide) this.sendPicture(res, jpeg)
  }

  private sendPicture(res: ServerResponse, jpeg: Uint8Array): void {
    this.waiting.delete(res)
    if (jpeg.length) res.setHeader('Content-Type', 'image/jpeg')
    else res.statusCode = 404
    res.end(jpeg)
  }

  private wantPicture(res: ServerResponse, slide: number): void {
    const drawn = this.pictures.get(slide)
    if (drawn) return this.sendPicture(res, drawn)
    const asked = [...this.waiting.values()].includes(slide)
    this.waiting.set(res, slide)
    const patience = setTimeout(() => this.sendPicture(res, new Uint8Array()), PICTURE_MS)
    res.once('close', () => {
      clearTimeout(patience)
      this.waiting.delete(res)
    })
    if (!asked) this.send({ picture: slide })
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

    // the only thing besides words that a phone can say: small whole numbers in the path
    if (!rest.every((part) => /^\d{1,4}$/.test(part))) return refuse(404)
    const [first = 0, second = 0] = rest.map(Number)
    const slide = (what === 'go' || what === 'picture') && rest.length === 1
    const point = what === 'point' && (rest.length === 0 || rest.length === 2)
    if (slide ? first >= this.slides.length : point ? Math.max(first, second) > 1_000 : rest.length)
      return refuse(404)
    if (what === '') {
      if (method !== 'GET') return refuse(405)
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      return void res.end(PAGE)
    }
    const command = COMMANDS.find((one) => one === what)
    if (!command && !slide && !point && what !== 'join' && what !== 'events') return refuse(404)
    const reads = what === 'events' || what === 'picture'
    if (method !== (reads ? 'GET' : 'POST')) return refuse(405)

    const given = /(?:^|;\s*)remote=([\w-]+)/.exec(headers.cookie ?? '')?.[1]
    if (what === 'join' && !this.key) {
      this.key = randomBytes(32).toString('base64url')
      const cookie = `remote=${this.key}; Path=/${this.token}; HttpOnly; SameSite=Strict`
      res.setHeader('Set-Cookie', cookie)
    } else if (!this.key || !given || !same(given, this.key)) return refuse(409, this.words.taken)

    if (what === 'join') {
      res.setHeader('Content-Type', 'application/json')
      return void res.end(JSON.stringify({ words: this.words, slides: this.slides }))
    }
    if (what === 'picture') {
      if (this.waiting.size >= MAX_WAITING) return refuse(429)
      return this.wantPicture(res, first)
    }
    if (what !== 'events') {
      if (command) this.send(command)
      else this.send(slide ? { go: first } : { point: rest.length ? [first, second] : null })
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
  port?: number
  /** how long a client may take to send its request, in ms */
  patience?: number
}

export class PhoneRemote {
  private current: Show | undefined

  constructor(private readonly options: PhoneRemoteOptions) {}

  /** a server with a new token, on `wanted` when this computer has that address */
  async start(words: PhoneWords, slides: PhoneSlide[], state: PhoneState, wanted?: string | null) {
    this.stop()
    const addresses = (this.options.addresses ?? phoneAddresses)()
    const at = addresses.find(({ address }) => address === wanted) ?? addresses[0]
    if (!at) throw new Error('no-network')
    const { send, patience = 5_000, port = PHONE_PORT } = this.options
    const show = new Show(words, slides, state, send, patience)
    this.current = show
    const url = await show.listen(at.address, port)
    return { url, address: at.address, addresses }
  }

  show(state: PhoneState): void {
    this.current?.show(state)
  }

  picture(slide: number, jpeg: Uint8Array): void {
    this.current?.picture(slide, jpeg)
  }

  /** whether one was running */
  stop(): boolean {
    const running = this.current
    this.current = undefined
    running?.close()
    return !!running
  }
}
