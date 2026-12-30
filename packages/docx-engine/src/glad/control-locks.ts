// SPDX-License-Identifier: Apache-2.0
// The locks (w:lock) of the content controls around a block, for the editor
// (docs/spec/docs-word-fidelity.md, 16.1).
import { sdtMeta } from '../parse-sdt'
import type { Block } from '../types'

export interface ControlLock {
  /** tells the control apart in its document */
  key: string
  name: string
  lock: string
  /** a group: the controls in it can be filled in, though its own content is locked */
  group: boolean
}

/** the lock of the control whose properties `xml` holds; `place` names one without an id */
export function controlLock(xml: string, place?: string): ControlLock {
  const { alias, tag, lock, id } = sdtMeta(xml)
  return { key: id || place || xml, name: alias || tag, lock, group: /<w:group\b/.test(xml) }
}

/** the controls, when one of them is locked */
export type Locks = { locks?: ControlLock[] }
export const lockedAmong = (around: ControlLock[]): Locks =>
  around.some(({ lock }) => lock && lock !== 'unlocked') ? { locks: around } : {}

/** the controls around a body block, outermost first, when one of them is locked */
export function blockLocks({ originalXml, sdtShells }: Block): Locks {
  const shells = sdtShells?.map((s) => controlLock(s.openXml, `${s.openBlock}:${s.openOffset}`))
  // a control around one whole table or kept block is in the block's own bytes alone
  const open = /^<w:sdt>[^]*?<w:sdtContent/.exec(originalXml ?? '')?.[0]
  return lockedAmong(shells ?? (open ? [controlLock(open)] : []))
}
