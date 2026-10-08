// SPDX-License-Identifier: Apache-2.0
export interface NoticeAction {
  label: string
  run(): void
}
export interface Notice {
  id: number
  message: string
  error: boolean
  action?: NoticeAction
}

let nextId = 0
export const notices = $state<Notice[]>([])

export function dismiss(id: number): void {
  const index = notices.findIndex((notice) => notice.id === id)
  if (index >= 0) notices.splice(index, 1)
}

/** Show a message; plain status messages leave by themselves, errors and actions stay. */
export function notify(message: string, error = false, action?: NoticeAction): void {
  const id = ++nextId
  notices.push({ id, message, error, action })
  if (!error && !action) setTimeout(() => dismiss(id), 7000)
}
