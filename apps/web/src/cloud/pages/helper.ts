// SPDX-License-Identifier: Apache-2.0
// The helper site's page (docs/spec/cloud-storage.md, 3): to Google's sign-in, Google's file
// picker, and back to the app. It keeps a wish and a state for the length of the trip, no more.
import { DRIVE_FILE_SCOPE as SCOPE } from '@gladoffice/cloud-storage/google-sign-in'
import type { CloudAnswer, CloudWish } from '../channel'

export { SCOPE }

export interface HelperConfig {
  client: string
  key: string
  project: string
  /** this page's address, which Google returns to */
  own: string
  /** the app's return page: the only address a token is given to */
  back: string
  signIn: string
  picker: string
}

const TRIP = 'gladoffice-drive'
const WISHES: readonly string[] = ['sign-in', 'open', 'folder'] satisfies CloudWish[]

interface Trip {
  wish: CloudWish
  nonce: string
  lang: string
  state: string
}
/** what the user picked, undefined when the Picker was closed */
export type ShowPicker = (
  config: HelperConfig,
  trip: Trip,
  token: string,
) => Promise<string[] | undefined>

/** The address to go on to: Google's, or the app's with the answer; undefined for a stray visit. */
export async function helperStep(
  config: HelperConfig,
  fragment: string,
  store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  showPicker: ShowPicker,
): Promise<string | undefined> {
  const said: Record<string, string | undefined> = Object.fromEntries(new URLSearchParams(fragment))
  if (said.do) {
    if (!WISHES.includes(said.do) || !said.nonce) return undefined
    const { do: wish, nonce, lang = 'en' } = said
    const state = crypto.randomUUID()
    store.setItem(TRIP, JSON.stringify({ wish, nonce, lang, state }))
    return `${config.signIn}?${new URLSearchParams({
      client_id: config.client,
      redirect_uri: config.own,
      response_type: 'token',
      scope: SCOPE,
      state,
    })}`
  }
  const kept = store.getItem(TRIP)
  store.removeItem(TRIP)
  const trip = kept ? (JSON.parse(kept) as Trip) : undefined
  // an answer to a question this window did not ask
  if (!trip || said.state !== trip.state) return undefined
  const back = (answer: Omit<CloudAnswer, 'nonce'>) =>
    `${config.back}#${new URLSearchParams({ nonce: trip.nonce, ...answer })}`
  const { access_token: token, expires_in: expires = '', scope = '' } = said
  if (!token) return back({ error: said.error ?? 'no token' })
  // Google's page lets the user untick the one thing asked for
  if (!scope.split(' ').includes(SCOPE)) return back({ error: 'access_denied' })
  if (trip.wish === 'sign-in') return back({ token, expires })
  const ids = await showPicker(config, trip, token).catch(() => null)
  if (ids === null) return back({ token, expires, error: 'picker' })
  return back({ token, expires, ...(ids ? { ids: ids.join(' ') } : { error: 'cancelled' }) })
}
