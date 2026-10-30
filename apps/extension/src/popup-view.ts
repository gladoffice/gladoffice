// SPDX-License-Identifier: Apache-2.0
// What the popup shows for a status: plain data, so it is tested without a DOM.
import type { Status } from './browser'

interface PopupView {
  /** Message key of the status line. */
  status: string
  /** The browser's error text, shown as it is. */
  detail?: string
  /**
   * Show how to install (`install`) or update (`update`) the connector: the download,
   * the setup command and Try again; `false` hides it.
   */
  install: false | 'install' | 'update'
  /** Show Try again without the install steps. */
  retry: boolean
  pages: { title: string; isDefault: boolean }[]
}

const STATUS_KEYS = {
  idle: 'statusIdle',
  installed: 'statusInstalled',
  connecting: 'statusConnecting',
  connected: 'statusConnected',
  missing: 'statusMissing',
  forbidden: 'statusForbidden',
  outdated: 'statusOutdated',
  failed: 'statusFailed',
} as const

export function popupView(status: Status): PopupView {
  const install =
    status.host === 'missing'
      ? 'install'
      : status.host === 'forbidden' || status.host === 'outdated'
        ? 'update'
        : false
  return {
    status: STATUS_KEYS[status.host],
    ...(status.host === 'failed' && status.detail ? { detail: status.detail } : {}),
    install,
    retry: status.host === 'failed',
    pages: status.pages.map((page) => ({ title: page.title, isDefault: page.focused })),
  }
}
