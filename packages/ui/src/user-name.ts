// SPDX-License-Identifier: Apache-2.0
/**
 * The one name the app puts on what you author (docs/spec/shell.md, Settings › Comments): the PDF
 * editor's annotations and the Design and Slides comments. Set in Settings and in the
 * Comments panel; read by every editor's frame from this origin's localStorage.
 */
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'

export const USER_NAME_KEY = 'gladoffice-name'
/** the names each editor kept before: the comment author's first, as the stores keep no time */
const OLD_KEYS = ['gladoffice-comment-author', 'otp.author']

/** The name; on its first read it moves over from an old key (and is stored under the new one). */
export function readUserName(): string {
  const name = readLocalPref(USER_NAME_KEY)
  if (name !== null) return name
  for (const key of OLD_KEYS) {
    const old = readLocalPref(key)?.trim()
    if (!old) continue
    writeLocalPref(USER_NAME_KEY, old)
    return old
  }
  return ''
}

/** Stores the name (trimmed); with blocked storage it lasts for this page. */
export const writeUserName = (name: string): void => writeLocalPref(USER_NAME_KEY, name.trim())

/** Calls `listener` with the new name when another document of this origin changes it. */
export function onUserNameChange(listener: (name: string) => void): () => void {
  const changed = (event: StorageEvent) => {
    if (event.key === USER_NAME_KEY || event.key === null) listener(readUserName())
  }
  addEventListener('storage', changed)
  return () => removeEventListener('storage', changed)
}
