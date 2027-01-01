// SPDX-License-Identifier: Apache-2.0
// Types for picture-sources.mjs (plain JavaScript, run by Node and bundled by the shell).

export interface PictureSource {
  field: 'image' | 'background' | 'fill'
  holder: { src: string; texture?: unknown }
  page: number
  element?: { id?: string; type: string; role?: string; deco?: string }
}

export function forEachPictureSource(
  template: { pages?: unknown[] },
  fn: (source: PictureSource) => void,
): void

export function describePictures(
  template: { pages?: unknown[] },
  altOf: (name: string, key: string) => string | undefined,
): { key: string; name: string }[]

export function assetName(src: unknown): string | undefined
