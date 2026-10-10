// SPDX-License-Identifier: Apache-2.0
export function lowMemoryEnabled(value: string | undefined): boolean
export function buildSettings(env?: Record<string, string | undefined>): {
  lowMemory: boolean
  heap: string
}
