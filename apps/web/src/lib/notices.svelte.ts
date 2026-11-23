// SPDX-License-Identifier: Apache-2.0
/**
 * Notice text. A function is read while the notice is shown, so a notice that stays
 * (an error, an offer) follows a language switch; a string is shown as it is (an
 * editor's already translated note).
 */
type NoticeText = string | (() => string)
export const noticeText = (text: NoticeText): string => (typeof text === 'function' ? text() : text)

/** A notice action runs something, or is a link to another site (opened in a new tab). */
type NoticeAction = { label: NoticeText; run(): void } | { label: NoticeText; href: string }
interface Notice {
  id: number
  message: NoticeText
  error: boolean
  actions: NoticeAction[]
  key?: string
}

let nextId = 0
export const notices = $state<Notice[]>([])

export function dismiss(id: number): void {
  const index = notices.findIndex((notice) => notice.id === id)
  if (index >= 0) notices.splice(index, 1)
}

/**
 * Show a message; plain status messages leave by themselves after 7 s, errors, actions and
 * a notice asked to `stay` (one the user must not miss, docs/spec/shell.md, Notices) stay.
 * A notice with a `key` is not shown while one with that key is: they offer the same thing.
 */
export function notify(
  message: NoticeText,
  error = false,
  action?: NoticeAction | NoticeAction[],
  options: { stay?: boolean; key?: string } = {},
): void {
  if (options.key && notices.some((shown) => shown.key === options.key)) return
  const id = ++nextId
  const actions = action ? [action].flat() : []
  notices.push({ id, message, error, actions, key: options.key })
  if (!error && !actions.length && !options.stay) setTimeout(() => dismiss(id), 7000)
}
