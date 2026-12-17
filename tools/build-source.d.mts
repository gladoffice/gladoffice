// SPDX-License-Identifier: Apache-2.0
export interface BuildSource {
  commit: string | null
  clean: boolean
}
export declare function headCommit(root: string): string | null
export declare function buildSource(root: string): BuildSource
export declare function writeSourceRecord(dir: string, source: BuildSource): void
