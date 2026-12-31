// SPDX-License-Identifier: Apache-2.0
// The app's side of a file another website sent (docs/spec/open-api.md, 3).
import { PlatformError, platform, siteHandle, type SiteSend } from '@gladoffice/platform'
import { t } from '../i18n/runtime.svelte'
import { messageForError } from '../lib/error-message'
import { notify } from '../lib/notices.svelte'
import { acceptDroppedFiles, openFile } from '../lib/workspace/open'
import { refreshRecent } from '../lib/workspace/recent'
import { openChannel, siteName, type FromApp, type FromOpen, type SendFailure } from './channel'
import { openText } from './strings.svelte'

/** /open answers at once, or is not there */
const FILE_MS = 10_000
/** a website may upload the file somewhere before it says that it has it */
const SAVE_MS = 120_000

/** Says `message` to /open and waits for the answer that `take` accepts. */
function ask<T>(
  nonce: string,
  message: FromApp,
  ms: number,
  take: (answer: FromOpen) => T | undefined,
): Promise<T | undefined> {
  const channel = new BroadcastChannel(openChannel(nonce))
  return new Promise<T | undefined>((resolve) => {
    const timer = setTimeout(resolve, ms, undefined)
    channel.onmessage = ({ data }: MessageEvent<FromOpen>) => {
      const taken = take(data)
      if (taken === undefined) return
      clearTimeout(timer)
      resolve(taken)
    }
    channel.postMessage(message)
  }).finally(() => channel.close())
}

export async function openSent(nonce: string): Promise<void> {
  const sent = await ask(nonce, { type: 'want' }, FILE_MS, (answer) =>
    answer.type === 'file' ? answer : undefined,
  )
  if (!sent) return notify(() => openText('sentGone'), { input: true })
  const { file, site } = sent
  if (!site) return acceptDroppedFiles([file])
  const { name } = file
  try {
    const [opened] = await platform.files.openHandles([siteHandle({ site, nonce, name }, file)])
    const tab = await openFile(opened!)
    // a template opens as a new document, which has no way back
    if (tab?.file?.id === opened!.id)
      notify(() => openText('sentSavesBack', { name, site: siteName(site) }))
  } catch (error) {
    notify(() => t('openFailed', { error: messageForError(error) }), error)
  }
  await refreshRecent()
}

const failed = (failure: SendFailure, site: string) =>
  // `cloud`: the notice offers Try again and Save As, as for any file kept elsewhere
  Object.assign(
    new PlatformError(`${site}: ${failure}`, 'io-error', 'Save file', {
      params: { detail: openText(`send_${failure}`, { site: siteName(site) }), cloud: 'site' },
    }),
    { input: true },
  )

export const sendToSite: SiteSend = async ({ site, nonce, name }, bytes) => {
  const { held = [] } = await navigator.locks.query()
  if (!held.some((lock) => lock.name === openChannel(nonce))) throw failed('closed', site)
  const id = crypto.randomUUID()
  const answer = await ask(
    nonce,
    { type: 'save', id, file: new File([bytes], name) },
    SAVE_MS,
    (said) => (said.type === 'answer' && said.id === id ? said : undefined),
  )
  if (!answer) throw failed('silent', site)
  if (answer.failure) throw failed(answer.failure, site)
}
