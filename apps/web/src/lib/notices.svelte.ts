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
}

let nextId = 0
export const notices = $state<Notice[]>([])

export function dismiss(id: number): void {
  const index = notices.findIndex((notice) => notice.id === id)
  if (index >= 0) notices.splice(index, 1)
}

/** Show a message; plain status messages leave by themselves, errors and actions stay. */
export function notify(
  message: NoticeText,
  error = false,
  action?: NoticeAction | NoticeAction[],
): void {
  const id = ++nextId
  const actions = action ? [action].flat() : []
  notices.push({ id, message, error, actions })
  if (!error && !actions.length) setTimeout(() => dismiss(id), 7000)
}
