// SPDX-License-Identifier: Apache-2.0
// Types for pictures.mjs (plain JavaScript, run by Node and bundled by the tools).

export function stylePictureFile(row: { id: string; site?: number }): string
export function stylePicturesByStyle(
  rows: readonly { id: string; style: string; theme: string; status?: string; site?: number }[],
): Map<string, { theme: string; name: string }[]>
