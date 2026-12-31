// SPDX-License-Identifier: Apache-2.0
// The address on this computer where a sign-in in the browser comes back to (RFC 8252, 7.3), for the
// desktop app's main process and the CLI: it hears one answer with the right state, and closes.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

interface LoopbackOptions {
  /** as the service has it registered; the listener itself is on 127.0.0.1 alone */
  host?: '127.0.0.1' | 'localhost'
  /** those to try, in this order; 0 is any free one */
  ports: readonly number[]
  path: string
  /** what the browser shows at the end */
  said: string
  /** how long to wait, in ms */
  patience: number
}

export class Loopback {
  /** what came back; rejects with 'cancelled' when nobody came in time or `fail` was called */
  readonly answer: Promise<URLSearchParams>
  redirect = ''
  private give!: (came: URLSearchParams) => void
  private refuse!: (error: Error) => void
  private state = ''
  private server = createServer((request, response) => this.hear(request, response))
  private readonly timer: NodeJS.Timeout
  private ended = false

  constructor(private readonly options: LoopbackOptions) {
    this.answer = new Promise((resolve, reject) => {
      this.give = resolve
      this.refuse = reject
    })
    this.answer.catch(() => {})
    this.timer = setTimeout(() => this.fail('cancelled'), options.patience)
  }

  private open(port: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const failed = (error: Error) => reject(error)
      this.server.once('error', failed)
      this.server.listen(port, '127.0.0.1', () => {
        this.server.off('error', failed)
        resolve()
      })
    })
  }

  /** Listens, and answers the address the browser comes back to; rejects with 'port' when all are taken. */
  async listen(state: string): Promise<string> {
    const { host = '127.0.0.1', ports, path } = this.options
    this.state = state
    let open = false
    for (const port of ports) {
      if (this.ended) break
      open = await this.open(port).then(
        () => true,
        () => false,
      )
      if (open) break
    }
    // given up while it was starting
    if (this.ended) {
      this.server.close()
      throw new Error('cancelled')
    }
    if (!open) {
      this.fail('port')
      throw new Error('port')
    }
    // an error nobody hears would end the program
    this.server.on('error', () => this.fail('failed'))
    const { port } = this.server.address() as AddressInfo
    return (this.redirect = `http://${host}:${port}${path}`)
  }

  private hear(request: IncomingMessage, response: ServerResponse): void {
    response.on('error', () => response.destroy())
    const { host, pathname } = new URL(this.redirect || 'http://127.0.0.1')
    const url = URL.parse(request.url ?? '', this.redirect)
    // another page or program that found the port, or the browser asking for an icon
    if (
      request.method !== 'GET' ||
      request.headers.host !== host ||
      url?.pathname !== pathname ||
      url.searchParams.get('state') !== this.state
    )
      return void response.writeHead(404, { Connection: 'close' }).end()
    response.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      Connection: 'close',
    })
    response.end(this.options.said)
    this.give(url.searchParams)
    this.stop()
  }

  fail(reason: 'cancelled' | 'failed' | 'port'): void {
    this.refuse(new Error(reason))
    this.stop()
  }

  private stop(): void {
    this.ended = true
    clearTimeout(this.timer)
    this.server.close()
  }
}
