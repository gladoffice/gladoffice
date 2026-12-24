// SPDX-License-Identifier: Apache-2.0
import { isInputError } from '@gladoffice/platform/error-report'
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
  /** an error notice offers Report on GitHub, unless it refused the user's own input */
  report: boolean
  actions: NoticeAction[]
  key?: string
}

let nextId = 0
export const notices = $state<Notice[]>([])

/** Take a notice away, by its id or its key. */
export function dismiss(which: number | string): void {
  const index = notices.findIndex(({ id, key }) => id === which || key === which)
  if (index >= 0) notices.splice(index, 1)
}

/**
 * Show a message; plain status messages leave by themselves after 7 s, errors, actions and
 * a notice asked to `stay` (one the user must not miss, docs/spec/shell.md, Notices) stay.
 * A notice with a `key` is not shown while one with that key is: they offer the same thing.
 * `error` is true or what was thrown, which decides whether it offers a report.
 */
export function notify(
  message: NoticeText,
  error?: unknown,
  action?: NoticeAction | NoticeAction[],
  options: { stay?: boolean; key?: string } = {},
): void {
  if (options.key && notices.some((shown) => shown.key === options.key)) return
  const id = ++nextId
  const actions = action ? [action].flat() : []
  // a thrown `undefined` is an error too: the count of arguments tells it from none
  const failed = arguments.length > 1 && error !== false
  const report = failed && !isInputError(error)
  notices.push({ id, message, error: failed, report, actions, key: options.key })
  if (!failed && !actions.length && !options.stay) setTimeout(() => dismiss(id), 7000)
}
