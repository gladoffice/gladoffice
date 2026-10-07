// SPDX-License-Identifier: Apache-2.0
export interface WebNoticeOptions {
  root?: string
  graph: { modules: Record<string, string[]> } | string
  output?: string
  dist?: string
}
export function generateWebNotices(options: WebNoticeOptions): {
  output: string
  npmPackages: number
  rustCrates: number
  components: number
}
export function graphModules(graph: { modules: Record<string, string[]> }): string[]
