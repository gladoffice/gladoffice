// SPDX-License-Identifier: Apache-2.0
export function soundUses(templates: Iterable<object>): Map<string, number>
export function usageText(uses: Map<string, number>): string
export function usagePaths(repo: string): { svg: string; sounds: string }
export function writeLibraryUsage(
  templates: object[],
  repo: string,
): { svg: number; sounds: number }
