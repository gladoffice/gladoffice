// SPDX-License-Identifier: Apache-2.0
// The file is edited in another window (docs/spec/shell.md, Same file in several windows):
// Docs shows it in Read mode, its view in which the document is not editable, and leaves Read
// mode again on Edit here, unless the user had chosen Read mode themselves.

interface ReadModeOwner {
  readonly readMode: boolean
  readonly setReadMode: (value: boolean) => void
}

/** `set` follows the shell (`EditorHandle.setReadOnly`); `ready` hands over the editor. */
export function lockReadMode() {
  let owner: ReadModeOwner | undefined
  let locked = false
  let entered = false
  const apply = () => {
    if (!owner) return
    if (locked && !owner.readMode) {
      entered = true
      owner.setReadMode(true)
    } else if (!locked && entered) {
      entered = false
      if (owner.readMode) owner.setReadMode(false)
    }
  }
  return {
    ready(value: ReadModeOwner) {
      owner = value
      apply()
    },
    set(value: boolean) {
      locked = value
      apply()
    },
  }
}
