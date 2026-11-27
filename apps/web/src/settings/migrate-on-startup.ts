// SPDX-License-Identifier: Apache-2.0
import { migrateStoredKeys } from './stored-keys'

// This runs before the shell's modules read their preferences at import time.
try {
  migrateStoredKeys(globalThis.localStorage)
} catch {
  // The localStorage property itself can throw.
}
