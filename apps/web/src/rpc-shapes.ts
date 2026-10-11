// SPDX-License-Identifier: Apache-2.0
// Exact-shape checks shared by the tab channel's message families (agent-*-rpc.ts).

export const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
/** A non-empty identifier of at most 256 characters. */
export const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256
/** Every own key is allowed; unknown fields reject the message. */
export const keys = (value: Record<string, unknown>, allowed: readonly string[]) =>
  Object.keys(value).every((key) => allowed.includes(key))
export const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max
