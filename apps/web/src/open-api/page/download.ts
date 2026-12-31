// SPDX-License-Identifier: Apache-2.0
// /open?url=…: a file at an address, downloaded once the user agreed (docs/spec/open-api.md, 6).
// Only a build with the switch has it.
import { siteName } from '../channel'
import { allowedOrigin, shownName } from './names'
import type { Choice, OpenStrings } from './page'

interface Page {
  say(key: keyof OpenStrings, params?: Record<string, string>): string
  show(title: string, text?: string, choices?: Choice[]): void
  hand(file: File): { openApp(): void }
  idle(): void
}

export function offerDownload({ say, show, hand, idle }: Page): void {
  const asked = new URLSearchParams(location.search).get('url')
  if (!allowedOrigin(asked)) return
  const address = new URL(asked!)
  if (address.username || address.password) return
  const site = siteName(address.origin)
  const last = address.pathname.split('/').pop()!
  let name: string
  try {
    name = shownName(decodeURIComponent(last))
  } catch {
    name = shownName(last)
  }
  const download = async () => {
    show(say('openLoading', { name, site }))
    try {
      // a redirect would lead to a host the user was not shown
      const answer = await fetch(address, {
        mode: 'cors',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        cache: 'no-store',
      })
      if (!answer.ok) throw new Error(String(answer.status))
      const file = new File([await answer.blob()], name)
      // the click is long over, and a browser opens a tab only for a click
      const open = () => {
        const { openApp } = hand(file)
        show(say('openKeepHere', { name }), '', [
          { label: say('openAgain'), run: openApp, opens: true },
        ])
      }
      show(say('openReady', { name }), '', [{ label: say('openOpen'), run: open, opens: true }])
    } catch {
      show(say('openFailed', { name, site }), '', [
        { label: say('openTryAgain'), run: () => void download() },
      ])
    }
  }
  show(say('openDownloadAsk', { name, site }), say('openDownloadMore', { site }), [
    { label: say('openDownload'), run: () => void download(), opens: true },
    { label: say('openCancel'), run: idle },
  ])
}
