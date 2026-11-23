// SPDX-License-Identifier: Apache-2.0
export function assetUses(
  templates: Iterable<{ pages?: { elements?: unknown[] }[] }>,
): Map<string, number>
export function run(argv: string[]): { code: number; text: string }
