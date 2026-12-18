// SPDX-License-Identifier: Apache-2.0
// The AI configuration of this page, keys included, held in this module only: never on a
// window global (docs/spec/ai.md, Keys stay in the shell). Only the top page (the shell)
// fills it; an editor frame asks the shell instead (settings.ts). Not a package export.
import type { AiConfiguration } from './types'
import type { UnlockKey } from './key-seal'

export type AgentAccessChangeReason = 'configuration' | 'hydration'
/** The provider vault's key-free state; the generation moves on every provider change. */
export interface AgentAccess {
  generation: number
  available: boolean
}
export type AccessListener = (access: AgentAccess, reason: AgentAccessChangeReason) => void

export const session: {
  /** undefined until read from storage; null when there is none or it was forgotten */
  configuration: AiConfiguration | null | undefined
  revision: number
  listeners: Set<() => void>
  accessListeners: Set<AccessListener>
  /** told when a key is forgotten here or in another window (the key form empties) */
  revokedListeners: Set<() => void>
  /**
   * The key derived from the passphrase of a sealed key, non-extractable, for this page only
   * (docs/spec/ai.md, Encrypt the API key with a passphrase)
   */
  unlock: UnlockKey | null
} = {
  configuration: undefined,
  revision: 0,
  listeners: new Set(),
  accessListeners: new Set(),
  revokedListeners: new Set(),
  unlock: null,
}
