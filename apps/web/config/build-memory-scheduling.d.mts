// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'
export function boundAsyncHook<Arguments extends unknown[], Result>(
  hook: (this: unknown, ...args: Arguments) => Result | Promise<Result>,
  limit?: number,
): (this: unknown, ...args: Arguments) => Promise<Awaited<Result>>
export function memoryScheduling(options?: {
  limit?: number
  report?: (event: string, details: Record<string, unknown>) => void
}): Plugin
