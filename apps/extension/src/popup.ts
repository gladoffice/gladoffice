// SPDX-License-Identifier: Apache-2.0
// The popup: whether the native host is installed and running, which GladOffice tabs are
// connected and, when the connector is missing, refuses the extension or is outdated, how
// to install or update it.
import { CONNECTOR_URL, POPUP_PORT, SETUP_COMMAND, type RetryRequest, type Status } from './browser'
import { popupView } from './popup-view'

const t = (key: string) => chrome.i18n.getMessage(key) || key
const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E

document.documentElement.lang = chrome.i18n.getUILanguage()
document.documentElement.dir = chrome.i18n.getMessage('@@bidi_dir') || 'ltr'
for (const element of document.querySelectorAll<HTMLElement>('[data-i18n]'))
  element.textContent = t(element.dataset.i18n!)
$('command').textContent = SETUP_COMMAND
$<HTMLAnchorElement>('download').href = CONNECTOR_URL

const port = chrome.runtime.connect({ name: POPUP_PORT })
port.onMessage.addListener((value) => render(value as Status))

$('copy').addEventListener('click', () => {
  void navigator.clipboard.writeText(SETUP_COMMAND).then(() => {
    $('copy').textContent = t('copied')
    setTimeout(() => ($('copy').textContent = t('copy')), 1500)
  })
})
for (const id of ['retry', 'retry-install'])
  $(id).addEventListener('click', () => port.postMessage({ retry: true } satisfies RetryRequest))

function render(status: Status) {
  const view = popupView(status)
  document.body.dataset.host = status.host
  $('status').textContent = t(view.status)
  $('detail').textContent = view.detail ?? ''
  $('detail').hidden = !view.detail
  $('install').hidden = !view.install
  if (view.install) {
    $('install-heading').textContent = t(
      view.install === 'update' ? 'updateHeading' : 'installHeading',
    )
    $('install-hint').textContent = t(view.install === 'update' ? 'updateHint' : 'installHint')
  }
  $('retry').hidden = !view.retry
  const list = $('pages')
  list.replaceChildren(
    ...view.pages.map((page) => {
      const item = document.createElement('li')
      const title = document.createElement('span')
      title.className = 'title'
      title.textContent = page.title || t('untitled')
      item.append(title)
      if (page.isDefault) {
        const badge = document.createElement('span')
        badge.className = 'badge'
        badge.textContent = t('defaultPage')
        item.append(badge)
      }
      return item
    }),
  )
  list.hidden = view.pages.length === 0
  $('no-pages').hidden = view.pages.length > 0
}
