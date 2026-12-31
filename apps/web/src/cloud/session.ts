// SPDX-License-Identifier: Apache-2.0
// The sign-in to Google Drive: a window at the helper site, and the token it brings back
// (docs/spec/cloud-storage.md, 3).
import { PlatformCancelledError } from '@gladoffice/platform'
import { CloudError } from '@gladoffice/cloud-storage'
import { currentLang } from '../i18n/runtime.svelte'
import { askConfirm, dialogs } from '../lib/dialogs.svelte'
import { cloudChannel, type CloudAnswer, type CloudWish } from './channel'
import { cloudHere } from './here'
import { cloudText } from './strings.svelte'

export const DRIVE = 'Google Drive'
/** a token this close to its end is not used: a large file takes a while to send */
const MARGIN_MS = 60_000

/** in this module's memory only: never stored, never in a frame, a log or an error */
let session: { token: string; until: number } | undefined
export const signOut = (): void => void (session = undefined)

const cancelled = () => new PlatformCancelledError(DRIVE)
/** Google's words for a refusal by the user */
const REFUSED = new Set(['cancelled', 'access_denied'])

/** Opens the window for `wish`: the ids picked there. The token it brings is kept either way. */
async function askGoogle(wish: CloudWish): Promise<string[]> {
  // a browser opens a window only in answer to a click, and a long save outlasts the last one
  if (navigator.userActivation?.isActive === false) {
    const goOn = {
      title: DRIVE,
      message: cloudText('cloudGoOnAsk'),
      confirm: cloudText('cloudGoOn'),
    }
    if (!(await askConfirm(goOn))) throw cancelled()
  }
  const nonce = crypto.randomUUID()
  const address = `${cloudHere!.helper}#${new URLSearchParams({ do: wish, nonce, lang: currentLang() })}`
  const openWindow = () => void window.open(address, '_blank', 'popup,width=960,height=720')
  const channel = new BroadcastChannel(cloudChannel(nonce))
  let asking = true
  try {
    return await new Promise<string[]>((resolve, reject) => {
      channel.onmessage = ({ data }: MessageEvent<Partial<CloudAnswer> | null>) => {
        const { token, expires, ids = '', error } = data?.nonce === nonce ? data : {}
        if (!token && !error) return
        // one answer: whatever comes after it is not heard
        channel.onmessage = null
        if (token)
          session = { token, until: Date.now() + (Number(expires) || 0) * 1000 - MARGIN_MS }
        channel.postMessage({ text: cloudText('cloudWindowDone') })
        if (error) reject(REFUSED.has(error) ? cancelled() : new CloudError('failed'))
        else resolve(ids.split(' ').filter(Boolean))
      }
      openWindow()
      // the page cannot see that the window was closed (Cross-Origin-Opener-Policy)
      void (async () => {
        const wait = {
          title: DRIVE,
          message: cloudText('cloudWaiting'),
          confirm: cloudText('cloudOpenAgain'),
        }
        while (await askConfirm(wait)) if (asking) openWindow()
        asking = false
        reject(cancelled())
      })()
    })
  } finally {
    channel.close()
    if (asking) dialogs.confirm?.answer(undefined)
    asking = false
  }
}

let signingIn: Promise<unknown> | undefined
/** The token, after a sign-in when there is none that lasts; two saves share one window. */
export async function accessToken(): Promise<string> {
  if (!session || session.until <= Date.now()) {
    signingIn ??= askGoogle('sign-in').finally(() => (signingIn = undefined))
    await signingIn
  }
  return session!.token
}

export const pickFiles = (): Promise<string[]> => askGoogle('open')
export const pickFolder = async (): Promise<string | undefined> => (await askGoogle('folder'))[0]
