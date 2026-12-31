// SPDX-License-Identifier: Apache-2.0
// What the CLI's verify-site uses of the tool.
export interface ManifestEntry {
  hash: string
  path: string
}
export interface ManifestReport {
  target: string
  folders: string[]
  notChecked: string[]
  checked: number
  skipped: number
  problems: {
    kind: 'differs' | 'missing' | 'extra' | 'error' | 'headers' | 'reports'
    path: string
    detail?: string
  }[]
}
export const MANIFEST_NAME: string
export const SITES: Readonly<Record<string, string>>
export const SECTIONS: Readonly<Record<string, string>>
export function parseManifest(text: string): ManifestEntry[]
export function checkManifest(
  entries: ManifestEntry[],
  target: string,
  options?: { folders?: string[]; sample?: number },
): Promise<ManifestReport>
export function reportLines(report: ManifestReport): string[]
