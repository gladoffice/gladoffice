// SPDX-License-Identifier: Apache-2.0
// The page /open: a website sends a file here, the user agrees, and the app fetches it
// (docs/spec/open-api.md). It alone has a link to another website, so it writes text only.
import { format, htmlDir, htmlLang, type Lang } from '@gladoffice/i18n'
import { readLocalPref } from '@gladoffice/platform/local-pref'
import { resolveLanguage } from '../../language'
import { THEME_KEY } from '../../settings/stored-keys'
import { offerDownload } from './download'
import { allowedOrigin, shownName } from './names'
import {
  openChannel,
  sentAddress,
  siteName,
  type FromApp,
  type FromOpen,
  type SendFailure,
} from '../channel'
import type { en } from '../locales/en'

export type OpenStrings = Record<keyof typeof en, string>

/** whether this build opens `?url=` too (docs/spec/open-api.md, 6; config/open-page.ts) */
declare const __OPEN_DOWNLOADS__: boolean

/**
 * A click meant for the website's own page, or the second of a double click, opens nothing: this
 * long after a button is drawn, or after the page comes out from under another window.
 */
const REST_MS = 700

export interface Choice {
  label: string
  run(): void
  /** it opens something: it rests first */
  opens?: true
}

export function openPage(strings: Partial<Record<Lang, OpenStrings>>): void {
  const lang = resolveLanguage()
  const root = document.documentElement
  root.lang = htmlLang(lang)
  root.dir = htmlDir(lang)
  const theme = readLocalPref(THEME_KEY)
  if (theme === 'dark' || theme === 'light') root.dataset.theme = theme

  const say = (key: keyof OpenStrings, params: Record<string, string> = {}) =>
    format((strings[lang] ?? strings.en!)[key], params)
  const main = document.body.appendChild(document.createElement('main'))
  main.setAttribute('aria-live', 'polite')

  let resting: ReturnType<typeof setTimeout> | undefined
  function rest(): void {
    const opening = main.querySelectorAll<HTMLButtonElement>('button.primary')
    const disable = (disabled: boolean) => opening.forEach((one) => (one.disabled = disabled))
    clearTimeout(resting)
    disable(true)
    resting = setTimeout(disable, REST_MS, false)
  }
  window.addEventListener('focus', rest)
  document.addEventListener('visibilitychange', rest)

  function show(title: string, text = '', choices: Choice[] = []): void {
    const heading = document.createElement('h1')
    heading.textContent = title
    const more = document.createElement('p')
    more.textContent = text
    const row = document.createElement('div')
    for (const { label, run, opens } of choices) {
      const button = document.createElement('button')
      button.textContent = label
      button.onclick = run
      if (opens) button.className = 'primary'
      row.append(button)
    }
    main.replaceChildren(heading, more, row)
    rest()
  }

  /** Opens the app in a tab of its own, which asks for the file; `save` takes its saves back. */
  function hand(file: File, site?: string, save?: (id: string, file: File) => void) {
    const nonce = crypto.randomUUID()
    const channel = new BroadcastChannel(openChannel(nonce))
    const tell = (message: FromOpen) => channel.postMessage(message)
    channel.onmessage = ({ data }: MessageEvent<FromApp>) => {
      if (data.type === 'want') tell({ type: 'file', file, ...(site ? { site } : {}) })
      else if (save) {
        // Open again gives the file as it was saved last
        file = data.file
        save(data.id, file)
      }
    }
    void navigator.locks.request(openChannel(nonce), () => new Promise(() => {}))
    const openApp = () => void window.open(`./${sentAddress(nonce)}`, '_blank', 'noopener')
    openApp()
    return { tell, openApp }
  }

  const idle = () =>
    show(say('openIdle'), '', [{ label: say('openHome'), run: () => location.assign('./') }])

  function fromSite(opener: Window, origin: string): void {
    const site = siteName(origin)
    const post = (message: object) => opener.postMessage(message, origin)
    let asked = false
    let answered = (_id: string, _failure?: SendFailure) => {}

    function ask(file: File): void {
      const { name } = file
      const cancel = () => {
        post({ type: 'cancelled' })
        show(say('openDone'))
        window.close()
      }
      const open = () => {
        const { tell, openApp } = hand(file, origin, (id, saved) => {
          if (opener.closed) return answered(id, 'closed')
          post({ type: 'save', id, name, file: saved })
        })
        answered = (id, failure) => tell({ type: 'answer', id, ...(failure ? { failure } : {}) })
        show(say('openKeep'), say('openKeepMore', { name, site }), [
          { label: say('openAgain'), run: openApp, opens: true },
        ])
      }
      show(say('openAsk', { name, site }), say('openAskMore', { site }), [
        { label: say('openOpen'), run: open, opens: true },
        { label: say('openCancel'), run: cancel },
      ])
    }

    window.addEventListener('message', (event) => {
      if (event.source !== opener || event.origin !== origin) return
      const { type, name, file, id } = (event.data ?? {}) as Record<string, unknown>
      const content = file instanceof Blob || file instanceof ArrayBuffer ? file : undefined
      if (type === 'open' && !asked && typeof name === 'string' && content) {
        asked = true
        ask(new File([content], shownName(name)))
      } else if (typeof id !== 'string') return
      else if (type === 'saved') answered(id)
      else if (type === 'save-failed') answered(id, 'refused')
    })
    show(say('openWaiting', { site }))
    post({ type: 'ready', version: 1 })
  }

  const opener = window.opener as Window | null
  const site = allowedOrigin(new URLSearchParams(location.hash.slice(1)).get('from'))
  if (opener && site) return fromSite(opener, site)
  idle()
  if (__OPEN_DOWNLOADS__) offerDownload({ say, show, hand, idle })
}
