// SPDX-License-Identifier: Apache-2.0
// Google's sign-in and file picker in the system's browser, and the address on this computer
// their answer comes back to (docs/spec/cloud-storage.md, 7). It needs no Electron, so its tests
// run without. The page gets a code that is of no use without the verifier it kept.
import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

/** the arguments of `cloud_sign_in` (commands.ts); `done` is what the browser says at the end */
export type SignInAsked = [client: string, challenge: string, wish: string, done: string]

export interface SignInAnswer {
  code: string
  /** the address the code was given to, which the exchange names again */
  redirect: string
  /** the files or the folder picked */
  ids: string[]
}

const GOOGLE = 'https://accounts.google.com/o/oauth2/v2/auth'
const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const PATIENCE_MS = 10 * 60_000

/** what Google's page shows after the sign-in: its picker, for files or for one folder */
const PICKER: Record<string, Record<string, string>> = {
  open: { trigger_onepick: 'true', prompt: 'consent', allow_multiple: 'true' },
  folder: {
    trigger_onepick: 'true',
    prompt: 'consent',
    allow_folder_selection: 'true',
    mimetypes: 'application/vnd.google-apps.folder',
  },
}

class Trip {
  /** Google's address, once this computer listens for its answer */
  readonly address: Promise<string>
  readonly answer: Promise<SignInAnswer>
  private give!: (answer: SignInAnswer) => void
  private refuse!: (error: Error) => void
  private readonly state = randomUUID()
  private readonly server = createServer((request, response) => this.hear(request, response))
  private readonly timer: NodeJS.Timeout
  private redirect = ''
  private ended = false

  constructor(
    readonly asked: SignInAsked,
    patience: number,
  ) {
    this.answer = new Promise((resolve, reject) => {
      this.give = resolve
      this.refuse = reject
    })
    this.answer.catch(() => {})
    this.timer = setTimeout(() => this.fail('cancelled'), patience)
    this.address = this.listen()
  }

  private async listen(): Promise<string> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(0, '127.0.0.1', resolve)
    })
    // given up while it was starting
    if (this.ended) {
      this.server.close()
      throw new Error('cancelled')
    }
    // an error nobody hears would end the app
    this.server.on('error', () => this.fail('failed'))
    this.redirect = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/`
    const [client, challenge, wish] = this.asked
    return `${GOOGLE}?${new URLSearchParams({
      client_id: client,
      redirect_uri: this.redirect,
      response_type: 'code',
      access_type: 'offline',
      scope: SCOPE,
      state: this.state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      ...PICKER[wish],
    })}`
  }

  private hear(request: IncomingMessage, response: ServerResponse): void {
    response.on('error', () => response.destroy())
    const url = URL.parse(request.url ?? '', this.redirect)
    const said = Object.fromEntries(url?.searchParams ?? [])
    // another page or program that found the port, or the browser asking for an icon
    if (
      request.method !== 'GET' ||
      `http://${request.headers.host}/` !== this.redirect ||
      url?.pathname !== '/' ||
      said.state !== this.state
    )
      return void response.writeHead(404, { Connection: 'close' }).end()
    response.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      Connection: 'close',
    })
    response.end(this.asked[3])
    const { code, picked_file_ids: picked = '', error } = said
    if (code) {
      this.give({ code, redirect: this.redirect, ids: picked.split(',').filter(Boolean) })
      this.stop()
    } else this.fail(error === 'access_denied' ? 'cancelled' : 'failed')
  }

  fail(reason: 'cancelled' | 'failed'): void {
    this.refuse(new Error(reason))
    this.stop()
  }

  private stop(): void {
    this.ended = true
    clearTimeout(this.timer)
    this.server.close()
  }
}

export class CloudSignIn {
  private trip: Trip | undefined

  constructor(
    private readonly open: (address: string) => Promise<void>,
    private readonly patience = PATIENCE_MS,
  ) {}

  /** Opens the browser and waits; asked again with the same challenge, opens the same page again. */
  start(...asked: SignInAsked): Promise<SignInAnswer> {
    if (this.trip?.asked[1] !== asked[1]) {
      this.trip?.fail('cancelled')
      this.trip = new Trip(asked, this.patience)
    }
    const trip = this.trip!
    trip.address.then(this.open).catch(() => trip.fail('failed'))
    return trip.answer
  }

  /** Ends that sign-in; one that another has replaced ends nothing. */
  cancel(challenge: string): void {
    if (this.trip?.asked[1] !== challenge) return
    this.trip.fail('cancelled')
    this.trip = undefined
  }
}
