// SPDX-License-Identifier: Apache-2.0
// Google's sign-in and file picker in the system's browser, whose answer comes back to this computer
// (docs/spec/cloud-storage.md, 7). It needs no Electron, so its tests run without. The page gets a code
// that is of no use without the verifier it kept.
import { randomUUID } from 'node:crypto'
import { Loopback } from '@gladoffice/cloud-storage/loopback'

/** the arguments of `cloud_sign_in` (commands.ts); `done` is what the browser says at the end */
export type SignInAsked = [client: string, challenge: string, wish: string, done: string]

interface SignInAnswer {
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
  private readonly back: Loopback

  constructor(
    readonly asked: SignInAsked,
    patience: number,
  ) {
    const [client, challenge, wish, said] = asked
    this.back = new Loopback({ ports: [0], path: '/', said, patience })
    const state = randomUUID()
    this.address = this.back.listen(state).then(
      (redirect) =>
        `${GOOGLE}?${new URLSearchParams({
          client_id: client,
          redirect_uri: redirect,
          response_type: 'code',
          access_type: 'offline',
          scope: SCOPE,
          state,
          code_challenge: challenge,
          code_challenge_method: 'S256',
          ...PICKER[wish],
        })}`,
    )
    this.answer = this.back.answer.then((came) => {
      const { code, picked_file_ids: picked = '', error } = Object.fromEntries(came)
      if (!code) throw new Error(error === 'access_denied' ? 'cancelled' : 'failed')
      return { code, redirect: this.back.redirect, ids: picked.split(',').filter(Boolean) }
    })
    this.answer.catch(() => {})
  }

  fail(reason: 'cancelled' | 'failed'): void {
    this.back.fail(reason)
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
